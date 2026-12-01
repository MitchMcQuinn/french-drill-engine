import { NextResponse } from "next/server";

export const dynamic = "force-dynamic";

/** Fly health checks have no identity header. Do not touch the database here. */
export async function GET() {
  return NextResponse.json(
    { status: "ok" },
    { headers: { "Cache-Control": "no-store" } }
  );
}
