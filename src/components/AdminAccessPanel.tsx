"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Download } from "lucide-react";
import { PageLoading } from "@/components/LoadingArrows";
import type { AppRole } from "@/lib/access";
import { BOOTSTRAP_SUPER_ADMIN_EMAIL } from "@/lib/access";
import { configDataExportFilename } from "@/lib/config-data-export";

interface AccessUser {
  email: string;
  name: string;
  role: AppRole;
  levelId: string | null;
  levelName: string | null;
  createdAt: string;
}

interface AccessRequest {
  email: string;
  name: string;
  status: "pending" | "approved" | "denied";
  createdAt: string;
}

interface LevelOption {
  id: string;
  name: string;
}

export function AdminAccessPanel() {
  const [users, setUsers] = useState<AccessUser[]>([]);
  const [requests, setRequests] = useState<AccessRequest[]>([]);
  const [levels, setLevels] = useState<LevelOption[]>([]);
  const [role, setRole] = useState<AppRole>("user");
  const [email, setEmail] = useState("");
  const [nextRole, setNextRole] = useState<AppRole>("user");
  const [nextLevelId, setNextLevelId] = useState<string>("");
  const [approveLevelId, setApproveLevelId] = useState<string>("");
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [exporting, setExporting] = useState(false);
  const [exportStatus, setExportStatus] = useState<string | null>(null);

  const load = useCallback(async () => {
    const res = await fetch("/api/access");
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not load the allow list.");
      setLoading(false);
      return;
    }
    setUsers(data.users ?? []);
    setRequests(data.requests ?? []);
    setLevels(data.levels ?? []);
    setLoading(false);
  }, []);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((res) => res.json())
      .then((me: { role?: AppRole }) => {
        if (me.role) setRole(me.role);
      });
    void load();
  }, [load]);

  const addUser = async (event: React.FormEvent) => {
    event.preventDefault();
    setError(null);
    const res = await fetch("/api/access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email,
        role: nextRole,
        levelId: nextLevelId || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not add that email.");
      return;
    }
    setEmail("");
    await load();
  };

  const changeRole = async (target: AccessUser, next: AppRole) => {
    setError(null);
    const res = await fetch("/api/access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: target.email,
        role: next,
        name: target.name,
        levelId: target.levelId,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not update that account.");
      return;
    }
    await load();
  };

  const changeLevel = async (target: AccessUser, levelId: string) => {
    setError(null);
    const res = await fetch("/api/access", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: target.email,
        role: target.role,
        name: target.name,
        levelId: levelId || null,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not update that level.");
      return;
    }
    await load();
  };

  const removeUser = async (target: AccessUser) => {
    setError(null);
    const res = await fetch("/api/access", {
      method: "DELETE",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ email: target.email }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not remove that account.");
      return;
    }
    await load();
  };

  const reviewRequest = async (target: AccessRequest, action: "approve" | "deny") => {
    setError(null);
    const res = await fetch("/api/access/review", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        email: target.email,
        action,
        levelId: action === "approve" ? approveLevelId || null : undefined,
      }),
    });
    const data = await res.json();
    if (!res.ok) {
      setError(data.error || "Could not update that request.");
      return;
    }
    await load();
  };

  const exportConfigData = async () => {
    setError(null);
    setExportStatus(null);
    setExporting(true);
    try {
      const res = await fetch("/api/config/export");
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { error?: string };
        setError(data.error || "Could not export catalog data.");
        return;
      }
      const blob = await res.blob();
      const disposition = res.headers.get("Content-Disposition") ?? "";
      const match = /filename="([^"]+)"/.exec(disposition);
      const filename = match?.[1] ?? configDataExportFilename();
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = filename;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setExportStatus(`Downloaded ${filename}`);
    } catch {
      setError("Could not export catalog data.");
    } finally {
      setExporting(false);
    }
  };

  const roleOptions: AppRole[] =
    role === "super_admin" ? ["user", "admin", "super_admin"] : ["user", "admin"];
  const openRequests = requests.filter((item) => item.status === "pending");

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-xl sm:text-2xl font-semibold text-white">Access</h1>
        <p className="text-sm text-zinc-400 mt-0.5">
          Only emails on this list can practice. Assign a Level to preset Grammar/Lexicon and hide
          those menus; leave Level empty so they can customize.
        </p>
      </div>

      {role === "super_admin" ? (
        <div className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 space-y-3">
          <div>
            <h2 className="text-sm font-semibold text-white">Config data export</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              Download saved drills, gate rerolls, and combination bans as JSON.
            </p>
          </div>
          <button
            type="button"
            disabled={exporting}
            onClick={() => void exportConfigData()}
            className="inline-flex items-center gap-2 rounded-md bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-zinc-200 disabled:opacity-50"
          >
            <Download className="h-4 w-4" aria-hidden />
            {exporting ? "Exporting…" : "Export JSON"}
          </button>
          {exportStatus ? <p className="text-xs text-emerald-400">{exportStatus}</p> : null}
        </div>
      ) : null}

      <form
        onSubmit={addUser}
        className="rounded-xl border border-zinc-800 bg-zinc-950 p-4 flex flex-col sm:flex-row gap-2"
      >
        <input
          type="email"
          required
          value={email}
          onChange={(event) => setEmail(event.target.value)}
          placeholder="classmate@gmail.com"
          className="flex-1 rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white placeholder:text-zinc-600 focus:border-white focus:outline-none"
        />
        <select
          value={nextRole}
          onChange={(event) => setNextRole(event.target.value as AppRole)}
          className="rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
        >
          {roleOptions.map((option) => (
            <option key={option} value={option}>
              {option.replace("_", " ")}
            </option>
          ))}
        </select>
        <select
          value={nextLevelId}
          onChange={(event) => setNextLevelId(event.target.value)}
          className="rounded-lg border border-zinc-700 bg-black px-3 py-2 text-sm text-white"
        >
          <option value="">No level (customizable)</option>
          {levels.map((level) => (
            <option key={level.id} value={level.id}>
              {level.name}
            </option>
          ))}
        </select>
        <button
          type="submit"
          className="rounded-md bg-white px-4 py-2 text-sm font-semibold text-black hover:bg-zinc-200"
        >
          Add
        </button>
      </form>

      {error ? <p className="text-sm text-rose-300">{error}</p> : null}

      <div className="rounded-xl border border-zinc-800 overflow-hidden">
        <div className="px-4 py-3 border-b border-zinc-800 flex flex-wrap items-end justify-between gap-2">
          <div>
            <h2 className="text-sm font-semibold text-white">Requests</h2>
            <p className="text-xs text-zinc-500 mt-0.5">
              People who signed in with Google and asked to be added.
            </p>
          </div>
          {openRequests.length > 0 ? (
            <label className="text-xs text-zinc-400 flex items-center gap-2">
              Approve with level
              <select
                value={approveLevelId}
                onChange={(event) => setApproveLevelId(event.target.value)}
                className="rounded-md border border-zinc-700 bg-black px-2 py-1 text-xs text-white"
              >
                <option value="">None</option>
                {levels.map((level) => (
                  <option key={level.id} value={level.id}>
                    {level.name}
                  </option>
                ))}
              </select>
            </label>
          ) : null}
        </div>
        <PageLoading loading={loading} label="Loading requests" className="py-8" size="sm">
          {openRequests.length === 0 ? (
            <p className="p-4 text-sm text-zinc-500">No pending requests.</p>
          ) : (
            <ul className="divide-y divide-zinc-800">
              {openRequests.map((item) => (
                <li key={item.email} className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm">
                  <div className="min-w-0 flex-1">
                    <div className="text-white truncate">{item.name}</div>
                    <div className="text-[11px] text-zinc-500 truncate">{item.email}</div>
                  </div>
                  <button
                    type="button"
                    onClick={() => void reviewRequest(item, "approve")}
                    className="rounded-md bg-white px-3 py-1 text-xs font-semibold text-black hover:bg-zinc-200"
                  >
                    Approve
                  </button>
                  <button
                    type="button"
                    onClick={() => void reviewRequest(item, "deny")}
                    className="text-xs text-zinc-400 hover:text-white"
                  >
                    Deny
                  </button>
                </li>
              ))}
            </ul>
          )}
        </PageLoading>
      </div>

      <div className="rounded-xl border border-zinc-800 overflow-hidden">
        <PageLoading loading={loading} label="Loading allow list" className="py-8" size="sm">
          <ul className="divide-y divide-zinc-800">
            {users.map((user) => {
              const locked = user.email === BOOTSTRAP_SUPER_ADMIN_EMAIL;
              return (
                <li
                  key={user.email}
                  className="flex flex-wrap items-center gap-2 px-4 py-3 text-sm"
                >
                  <div className="min-w-0 flex-1">
                    <div className="text-white truncate">{user.email}</div>
                    <div className="text-[11px] uppercase tracking-wider text-zinc-500">
                      {user.role.replace("_", " ")}
                      {locked ? " · bootstrap" : ""}
                      {user.levelName ? ` · ${user.levelName}` : " · customizable"}
                    </div>
                  </div>
                  <select
                    value={user.role}
                    disabled={locked}
                    onChange={(event) => changeRole(user, event.target.value as AppRole)}
                    className="rounded-md border border-zinc-700 bg-black px-2 py-1 text-xs text-white disabled:opacity-40"
                  >
                    {roleOptions.map((option) => (
                      <option key={option} value={option}>
                        {option.replace("_", " ")}
                      </option>
                    ))}
                  </select>
                  <select
                    value={user.levelId ?? ""}
                    disabled={locked}
                    onChange={(event) => void changeLevel(user, event.target.value)}
                    className="rounded-md border border-zinc-700 bg-black px-2 py-1 text-xs text-white disabled:opacity-40 max-w-[10rem]"
                  >
                    <option value="">No level</option>
                    {levels.map((level) => (
                      <option key={level.id} value={level.id}>
                        {level.name}
                      </option>
                    ))}
                  </select>
                  <button
                    type="button"
                    disabled={locked}
                    onClick={() => void removeUser(user)}
                    className="text-xs text-zinc-400 hover:text-white disabled:opacity-40"
                  >
                    Remove
                  </button>
                </li>
              );
            })}
          </ul>
        </PageLoading>
      </div>
    </div>
  );
}
