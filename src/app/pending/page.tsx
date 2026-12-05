"use client";

import { useEffect, useState, type FormEvent } from "react";
import { AppWordmark } from "@/components/AppWordmark";
import { PageLoading } from "@/components/LoadingArrows";

type RequestStatus = "pending" | "approved" | "denied";

interface OwnRequest {
  email: string;
  name: string;
  status: RequestStatus;
}

export default function PendingAccessPage() {
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [request, setRequest] = useState<OwnRequest | null>(null);
  const [alreadyAllowed, setAlreadyAllowed] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    void (async () => {
      const meRes = await fetch("/api/auth/me");
      const me = await meRes.json();
      if (me.signedIn && me.allowed) {
        window.location.replace("/");
        return;
      }
      if (!me.signedIn) {
        window.location.replace("/signin");
        return;
      }
      setEmail(me.email ?? "");
      setName(typeof me.name === "string" ? me.name : "");
      const res = await fetch("/api/access/request");
      const data = await res.json();
      if (res.ok) {
        setRequest(data.request ?? null);
        setAlreadyAllowed(Boolean(data.alreadyAllowed));
        if (data.request?.name) setName(data.request.name);
      }
      setLoading(false);
    })();
  }, []);

  const submit = async (event: FormEvent) => {
    event.preventDefault();
    setError(null);
    setSaving(true);
    try {
      const res = await fetch("/api/access/request", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ name }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error || "Could not send that request.");
        return;
      }
      setRequest(data.request);
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center px-4">
      <div className="mx-auto max-w-md w-full space-y-5 py-10 text-center">
        <AppWordmark className="text-4xl sm:text-5xl" />
        <PageLoading loading={loading} label="Checking your access" className="py-8" size="sm">
        {loading ? null : alreadyAllowed ? (
          <p className="text-sm text-zinc-300">You already have access.</p>
        ) : request?.status === "pending" ? (
          <>
            <h1 className="text-xl font-semibold text-white">Request sent</h1>
            <p className="text-sm text-zinc-400">
              {request.name}, your Google account {email} is waiting on an admin to approve it.
            </p>
          </>
        ) : request?.status === "denied" ? (
          <>
            <h1 className="text-xl font-semibold text-white">Request declined</h1>
            <p className="text-sm text-zinc-400">
              An admin declined access for {email}. You can send another request with your name.
            </p>
            <RequestNameForm
              name={name}
              setName={setName}
              error={error}
              saving={saving}
              onSubmit={submit}
              label="Request again"
            />
          </>
        ) : (
          <>
            <h1 className="text-xl font-semibold text-white">Request access</h1>
            <p className="text-sm text-zinc-400">
              You signed in as {email}. Enter the name an admin should see on the request list.
            </p>
            <RequestNameForm
              name={name}
              setName={setName}
              error={error}
              saving={saving}
              onSubmit={submit}
              label="Send request"
            />
          </>
        )}
        </PageLoading>
        <a href="/api/auth/logout" className="inline-block text-sm text-zinc-400 underline underline-offset-2">
          Use a different account
        </a>
      </div>
    </div>
  );
}

function RequestNameForm(props: {
  name: string;
  setName: (value: string) => void;
  error: string | null;
  saving: boolean;
  onSubmit: (event: FormEvent) => void;
  label: string;
}) {
  return (
    <form onSubmit={props.onSubmit} className="space-y-3 text-left">
      <label className="block text-[11px] font-mono uppercase tracking-wider text-zinc-500">
        Your name
        <input
          type="text"
          required
          maxLength={80}
          value={props.name}
          onChange={(event) => props.setName(event.target.value)}
          className="mt-1 w-full rounded-lg border border-zinc-700 bg-black px-3 py-2.5 text-sm text-white focus:border-white focus:outline-none"
        />
      </label>
      {props.error ? <p className="text-sm text-rose-300">{props.error}</p> : null}
      <button
        type="submit"
        disabled={props.saving || !props.name.trim()}
        className="w-full rounded-md bg-white px-5 py-2.5 text-sm font-semibold text-black hover:bg-zinc-200 disabled:opacity-40"
      >
        {props.label}
      </button>
    </form>
  );
}
