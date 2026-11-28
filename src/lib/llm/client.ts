import { GoogleGenAI, type Schema } from "@google/genai";
import type { z } from "zod";

export function isGeminiConfigured(): boolean {
  return Boolean(process.env.GEMINI_API_KEY && process.env.GEMINI_API_KEY.trim().length > 0);
}

export function getGeminiModelName(): string {
  return process.env.GEMINI_MODEL?.trim() || "gemini-3.8-flash";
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

export async function generateStructuredJson<TSchema extends z.ZodTypeAny>(params: {
  systemInstruction: string;
  prompt: string;
  responseSchema: Schema;
  zodSchema: TSchema;
  temperature?: number;
}): Promise<z.infer<TSchema>> {
  const ai = getClient();
  const model = getGeminiModelName();

  const response = await ai.models.generateContent({
    model,
    contents: params.prompt,
    config: {
      systemInstruction: params.systemInstruction,
      responseMimeType: "application/json",
      responseSchema: params.responseSchema,
      temperature: params.temperature ?? 0.3,
    },
  });

  const text = response.text;
  if (!text) {
    throw new Error("Gemini returned an empty response.");
  }

  const parsed = JSON.parse(text);
  return params.zodSchema.parse(parsed);
}
