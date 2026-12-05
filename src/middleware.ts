import { NextResponse, type NextRequest } from "next/server";
import { ENCORE_SESSION_COOKIE, shouldRedirectUnsignedToSignIn } from "@/lib/auth-gate";

export function middleware(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (!shouldRedirectUnsignedToSignIn(pathname)) {
    return NextResponse.next();
  }

  if (request.cookies.get(ENCORE_SESSION_COOKIE)?.value) {
    return NextResponse.next();
  }

  const signIn = request.nextUrl.clone();
  signIn.pathname = "/signin";
  signIn.search = "";
  return NextResponse.redirect(signIn);
}

export const config = {
  matcher: ["/((?!_next/static|_next/image).*)"],
};
