import { GoogleGenAI, type Schema } from "@google/genai";
import type { z } from "zod";

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

const DEFAULT_GEMINI_MODEL = "gemini-3.5-flash-lite";
const FALLBACK_GEMINI_MODELS = [
  "gemini-3.5-flash-lite",
  "gemini-3.1-flash-lite",
  "gemini-3.8-flash",
  "gemini-3.7-flash",
];
const PER_MODEL_TIMEOUT_MS = 12_000;

export function getGeminiModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || DEFAULT_GEMINI_MODEL;
}

let cachedClient: GoogleGenAI | null = null;

function getClient(): GoogleGenAI {
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({
      apiKey: process.env.GEMINI_API_KEY!,
    });
  }
  return cachedClient;
}

function isRetryableModelError(err: unknown): boolean {
  if (!err || typeof err !== "object") return false;
  const status = (err as { status?: number }).status;
  if (status === 404 || status === 429 || status === 500 || status === 503 || status === 504) {
    return true;
  }
  const message = err instanceof Error ? err.message : String(err);
  return (
    message.includes("503") ||
    message.includes("404") ||
    message.includes("429") ||
    message.includes("UNAVAILABLE") ||
    message.includes("NOT_FOUND") ||
    message.includes("timed out")
  );
}

function withTimeout<T>(promise: Promise<T>, ms: number, model: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(
      () => reject(new Error(`Gemini model ${model} timed out after ${ms}ms`)),
      ms
    );
    promise.then(
      (value) => {
        clearTimeout(timer);
        resolve(value);
      },
      (err) => {
        clearTimeout(timer);
        reject(err);
      }
    );
  });
}

export async function generateStructuredJson<TSchema extends z.ZodTypeAny>(params: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  zodSchema: TSchema;
  temperature?: number;
}): Promise<z.infer<TSchema>> {
  const ai = getClient();
  const primary = getGeminiModelName();
  const candidates = Array.from(new Set([primary, ...FALLBACK_GEMINI_MODELS]));

  let lastError: unknown = null;

  for (const model of candidates) {
    try {
      const response = await withTimeout(
        ai.models.generateContent({
          model,
          contents: params.prompt,
          config: {
            systemInstruction: params.systemInstruction,
            responseMimeType: "application/json",
            responseSchema: params.responseSchema,
            temperature: params.temperature ?? 0.3,
          },
        }),
        PER_MODEL_TIMEOUT_MS,
        model
      );

      const text = response.text;
      if (!text) {
        throw new Error(`Gemini (${model}) returned an empty response.`);
      }

      const parsed = JSON.parse(text);
      return params.zodSchema.parse(parsed);
    } catch (err) {
      lastError = err;
      if (!isRetryableModelError(err)) {
        throw err;
      }
      console.warn(`[Gemini] Model ${model} unavailable, trying next candidate...`);
    }
  }

  throw lastError ?? new Error("All Gemini candidate models failed.");
}
