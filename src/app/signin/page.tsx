"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { APP_NAME, APP_TAGLINE } from "@/lib/brand";

function SignInBody() {
  const params = useSearchParams();
  const error = params.get("error");

  return (
    <div className="mx-auto max-w-md space-y-6 py-10 text-center">
      <h1 className="font-wordmark text-3xl text-white">{APP_NAME}</h1>
      <p className="text-sm text-zinc-400">{APP_TAGLINE}</p>
      <p className="text-sm text-zinc-300">
        Sign in with the Google account on the class allow list.
      </p>
      {error ? (
        <p className="text-sm text-rose-300">Google sign-in didn&apos;t complete. Try again.</p>
      ) : null}
      <a
        href="/api/auth/google"
        className="inline-flex items-center justify-center rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-black hover:bg-zinc-200"
      >
        Continue with Google
      </a>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense>
      <SignInBody />
    </Suspense>
  );
}
