export const ENCORE_SESSION_COOKIE = "encore_session";

export function isGoogleAuthConfigured(): boolean {
  return Boolean(
    process.env.GOOGLE_CLIENT_ID?.trim() &&
      process.env.GOOGLE_CLIENT_SECRET?.trim() &&
      process.env.SESSION_SECRET?.trim()
  );
}

/** Pages and endpoints that unsigned visitors may hit when Google sign-in is on. */
export function isAuthPublicPath(pathname: string): boolean {
  return (
    pathname === "/signin" ||
    pathname === "/pending" ||
    pathname === "/api/health" ||
    pathname.startsWith("/api/auth/") ||
    pathname.startsWith("/_next/") ||
    pathname.startsWith("/icons/") ||
    pathname === "/manifest.webmanifest" ||
    pathname === "/sw.js" ||
    pathname === "/favicon.ico"
  );
}

/** HTML pages redirect to /signin. API routes keep their JSON 401/403. */
export function shouldRedirectUnsignedToSignIn(pathname: string): boolean {
  if (!isGoogleAuthConfigured()) return false;
  if (isAuthPublicPath(pathname)) return false;
  if (pathname.startsWith("/api/")) return false;
  return true;
}
