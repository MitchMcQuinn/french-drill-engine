"use client";

import { useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { AppWordmark } from "@/components/AppWordmark";
import { InstallAppBanner } from "@/components/InstallAppBanner";
import { APP_TAGLINE } from "@/lib/brand";

function SignInBody() {
  const params = useSearchParams();
  const error = params.get("error");

  return (
    <div className="min-h-screen flex items-center justify-center px-4 pb-28">
      <div className="mx-auto max-w-md w-full space-y-6 py-10 text-center">
        <AppWordmark className="text-4xl sm:text-5xl" />
        <p className="text-sm text-zinc-400">{APP_TAGLINE}</p>
        <p className="text-sm text-zinc-300">
          Sign in with a Google account on the class allow list, or request access if you
          haven&apos;t been added yet.
        </p>
        {error ? (
          <p className="text-sm text-rose-300">Google sign-in didn&apos;t complete. Try again.</p>
        ) : null}
        <div className="flex flex-col gap-3">
          <a
            href="/api/auth/google"
            className="inline-flex items-center justify-center rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-black hover:bg-zinc-200"
          >
            Continue with Google
          </a>
          <a
            href="/api/auth/google?intent=request"
            className="inline-flex items-center justify-center rounded-md border border-zinc-700 px-5 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-900"
          >
            Request access
          </a>
        </div>
      </div>
      <InstallAppBanner />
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
