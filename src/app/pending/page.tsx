import { APP_NAME } from "@/lib/brand";

export default function PendingAccessPage() {
  return (
    <div className="mx-auto max-w-md space-y-4 py-10 text-center">
      <h1 className="text-xl font-semibold text-white">Ask for access</h1>
      <p className="text-sm text-zinc-400">
        You signed in, but this Google account isn&apos;t on the {APP_NAME} allow list yet. Ask
        Mitch to add your email.
      </p>
      <a href="/api/auth/logout" className="text-sm text-zinc-300 underline underline-offset-2">
        Use a different account
      </a>
    </div>
  );
}
