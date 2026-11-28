import { NextResponse } from "next/server";
import { getEngineConfig } from "@/db/repository";

export async function GET() {
  try {
    const config = getEngineConfig();
    return NextResponse.json({ status: "ok", mode: config.mode });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Health check failed";
    return NextResponse.json({ status: "error", message }, { status: 500 });
  }
}
