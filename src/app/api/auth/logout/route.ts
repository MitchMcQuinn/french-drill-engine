import { clearSessionCookieHeader, publicOrigin } from "@/lib/google-session";

export const dynamic = "force-dynamic";

export async function POST(request: Request) {
  const origin = publicOrigin(request);
  return new Response(null, {
    status: 302,
    headers: {
      Location: `${origin}/signin`,
      "Set-Cookie": clearSessionCookieHeader(),
      "Cache-Control": "private, no-store",
    },
  });
}

export async function GET(request: Request) {
  return POST(request);
}
