import { NextResponse } from "next/server";
import { getAnalyticsSummary } from "@/db/repository";

export async function GET() {
  try {
    const summary = getAnalyticsSummary();
    return NextResponse.json(summary);
  } catch (err) {
    const message = err instanceof Error ? err.message : "Failed to load analytics.";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
