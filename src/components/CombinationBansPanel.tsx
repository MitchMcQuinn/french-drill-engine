"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import { Loader2, Pencil, Plus, Trash2 } from "lucide-react";
import { PageLoading } from "@/components/LoadingArrows";
import type { CombinationBanKind, CombinationBanRecord, NodeRecord } from "@/lib/types";

type SystemBan = {
  id: string;
  kind: CombinationBanKind;
  clause_code: string | null;
  tense_code: string | null;
  frame_code: string | null;
  verb: string;
  noun: string;
  label: string;
  notes: string;
  source: "system";
};

type ManualBan = CombinationBanRecord & {
  label: string;
  source: "manual";
};

const CLAUSE_CODES = [
  "declarative",
  "negative",
  "interrogative",
  "imperative",
  "emphatic",
  "impersonal",
  "passive",
  "coordinated",
  "subordinated",
] as const;

const TENSE_CODES = [
  "passe_compose",
  "plus_que_parfait",
  "infinitif_passe",
  "indicatif_present",
  "imparfait",
  "imperatif_present",
  "futur_proche",
] as const;

const FRAME_CODES = [
  "",
  "labile_intransitive",
  "labile_transitive",
  "reflexive_preposition",
  "standard_transitive",
  "standard_intransitive",
  "core_etre",
  "core_avoir",
  "core_aux_etre",
  "core_aux_avoir",
] as const;

const selectClass =
  "w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white";
const inputClass =
  "w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-white";
const btnPrimary =
  "inline-flex items-center gap-2 rounded-md bg-white px-3 py-2 text-sm font-medium text-black hover:bg-zinc-200 disabled:opacity-50";
const btnGhost =
  "inline-flex items-center gap-1.5 rounded-md border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-900 disabled:opacity-50";

export function CombinationBansPanel() {
  const [allowed, setAllowed] = useState<boolean | null>(null);
  const [system, setSystem] = useState<SystemBan[]>([]);
  const [manual, setManual] = useState<ManualBan[]>([]);
  const [verbs, setVerbs] = useState<NodeRecord[]>([]);
  const [nouns, setNouns] = useState<NodeRecord[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const [kind, setKind] = useState<CombinationBanKind>("clause_tense");
  const [clauseCode, setClauseCode] = useState<string>("passive");
  const [tenseCode, setTenseCode] = useState<string>("futur_proche");
  const [verbId, setVerbId] = useState("");
  const [nounId, setNounId] = useState("");
  const [frameCode, setFrameCode] = useState("");
  const [notes, setNotes] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);

  const load = useCallback(async () => {
    const [bansRes, verbRes, nounRes] = await Promise.all([
      fetch("/api/bans"),
      fetch("/api/nodes?category=verb"),
      fetch("/api/nodes?category=noun"),
    ]);
    const bansData = await bansRes.json();
    if (!bansRes.ok) {
      setError(bansData.error || "Could not load bans.");
      return;
    }
    setSystem(bansData.system ?? []);
    setManual(bansData.manual ?? []);
    setError(null);

    if (verbRes.ok) {
      const data = await verbRes.json();
      setVerbs((data.nodes as NodeRecord[]) ?? []);
    }
    if (nounRes.ok) {
      const data = await nounRes.json();
      setNouns((data.nodes as NodeRecord[]) ?? []);
    }
  }, []);

  useEffect(() => {
    void fetch("/api/auth/me")
      .then((res) => res.json())
      .then((me: { role?: string }) => {
        if (me.role === "super_admin") {
          setAllowed(true);
          void load();
          return;
        }
        window.location.replace("/");
      })
      .catch(() => window.location.replace("/"));
  }, [load]);

  const editing = useMemo(
    () => manual.find((ban) => ban.id === editingId) ?? null,
    [manual, editingId]
  );

  useEffect(() => {
    if (!editing) return;
    setKind(editing.kind);
    setClauseCode(editing.clause_code ?? "passive");
    setTenseCode(editing.tense_code ?? "futur_proche");
    setVerbId(editing.verb_node_id ?? "");
    setNounId(editing.noun_node_id ?? "");
    setFrameCode(editing.frame_code ?? "");
    setNotes(editing.notes ?? "");
  }, [editing]);

  const resetForm = () => {
    setEditingId(null);
    setKind("clause_tense");
    setClauseCode("passive");
    setTenseCode("futur_proche");
    setVerbId("");
    setNounId("");
    setFrameCode("");
    setNotes("");
  };

  const buildPayload = (includeKind: boolean) => {
    const verbLemma = verbs.find((v) => v.node_id === verbId)?.lemma ?? "";
    const nounLemma = nouns.find((n) => n.node_id === nounId)?.lemma ?? "";
    if (kind === "clause_tense") {
      return includeKind
        ? { kind, clause_code: clauseCode, tense_code: tenseCode, notes }
        : { clause_code: clauseCode, tense_code: tenseCode, notes };
    }
    if (kind === "clause_verb") {
      return includeKind
        ? {
            kind,
            clause_code: clauseCode,
            verb_node_id: verbId,
            verb: verbLemma,
            notes,
          }
        : {
            clause_code: clauseCode,
            verb_node_id: verbId,
            verb: verbLemma,
            notes,
          };
    }
    return includeKind
      ? {
          kind,
          verb_node_id: verbId,
          verb: verbLemma,
          noun_node_id: nounId,
          noun: nounLemma,
          frame_code: frameCode || null,
          notes,
        }
      : {
          verb_node_id: verbId,
          verb: verbLemma,
          noun_node_id: nounId,
          noun: nounLemma,
          frame_code: frameCode || null,
          notes,
        };
  };

  const save = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (editingId) {
        const res = await fetch("/api/bans", {
          method: "PATCH",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ id: editingId, ...buildPayload(false) }),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Update failed");
      } else {
        const res = await fetch("/api/bans", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify(buildPayload(true)),
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error || "Create failed");
      }
      resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Save failed");
    } finally {
      setBusy(false);
    }
  };

  const toggleActive = async (ban: ManualBan) => {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bans", {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ban.id, active: !ban.active }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not update ban");
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Update failed");
    } finally {
      setBusy(false);
    }
  };

  const remove = async (ban: ManualBan) => {
    if (!window.confirm(`Delete ban “${ban.label}”?`)) return;
    setBusy(true);
    setError(null);
    try {
      const res = await fetch("/api/bans", {
        method: "DELETE",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ id: ban.id }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Could not delete ban");
      if (editingId === ban.id) resetForm();
      await load();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Delete failed");
    } finally {
      setBusy(false);
    }
  };

  const grammarManual = manual.filter((b) => b.kind === "clause_tense");
  const grammarLexiconManual = manual.filter((b) => b.kind === "clause_verb");
  const lexiconManual = manual.filter((b) => b.kind === "verb_noun_frame");
  const grammarSystem = system.filter((b) => b.kind === "clause_tense");
  const grammarLexiconSystem = system.filter((b) => b.kind === "clause_verb");

  return (
    <PageLoading loading={allowed !== true} label="Checking access">
    <div className="mx-auto max-w-5xl px-4 py-8 sm:px-6 space-y-8">
      <header className="space-y-2">
        <h1 className="text-2xl font-semibold tracking-tight">Combination bans</h1>
        <p className="max-w-2xl text-sm text-zinc-400">
          Super-admin review of grammar (clause × tense), grammar × lexicon
          (clause × verb), and lexicon (verb × noun × frame) bans. Built-in
          system bans are read-only; manual bans are editable and applied on
          every roll.
        </p>
      </header>

      {error ? (
        <p className="rounded-md border border-red-900/60 bg-red-950/40 px-3 py-2 text-sm text-red-200">
          {error}
        </p>
      ) : null}

      <form
        onSubmit={save}
        className="space-y-4 rounded-xl border border-zinc-800 bg-zinc-950/60 p-4"
      >
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="text-sm font-medium text-zinc-200">
            {editingId ? "Edit manual ban" : "Create manual ban"}
          </h2>
          {editingId ? (
            <button type="button" className={btnGhost} onClick={resetForm} disabled={busy}>
              Cancel edit
            </button>
          ) : null}
        </div>

        <div className="grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 text-xs text-zinc-400">
            Kind
            <select
              className={selectClass}
              value={kind}
              disabled={Boolean(editingId) || busy}
              onChange={(e) => setKind(e.target.value as CombinationBanKind)}
            >
              <option value="clause_tense">Grammar — clause × tense</option>
              <option value="clause_verb">Grammar × lexicon — clause × verb</option>
              <option value="verb_noun_frame">Lexicon — verb × noun × frame</option>
            </select>
          </label>
          <label className="space-y-1 text-xs text-zinc-400">
            Notes
            <input
              className={inputClass}
              value={notes}
              disabled={busy}
              onChange={(e) => setNotes(e.target.value)}
              placeholder="Why this combination is banned"
            />
          </label>
        </div>

        {kind === "clause_tense" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-zinc-400">
              Clause
              <select
                className={selectClass}
                value={clauseCode}
                disabled={busy}
                onChange={(e) => setClauseCode(e.target.value)}
              >
                {CLAUSE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-zinc-400">
              Tense / mood
              <select
                className={selectClass}
                value={tenseCode}
                disabled={busy}
                onChange={(e) => setTenseCode(e.target.value)}
              >
                {TENSE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        {kind === "clause_verb" ? (
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1 text-xs text-zinc-400">
              Clause
              <select
                className={selectClass}
                value={clauseCode}
                disabled={busy}
                onChange={(e) => setClauseCode(e.target.value)}
              >
                {CLAUSE_CODES.map((code) => (
                  <option key={code} value={code}>
                    {code}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-zinc-400">
              Verb
              <select
                className={selectClass}
                value={verbId}
                required
                disabled={busy}
                onChange={(e) => setVerbId(e.target.value)}
              >
                <option value="">Select verb…</option>
                {verbs.map((v) => (
                  <option key={v.node_id} value={v.node_id}>
                    {v.lemma}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        {kind === "verb_noun_frame" ? (
          <div className="grid gap-3 sm:grid-cols-3">
            <label className="space-y-1 text-xs text-zinc-400">
              Verb
              <select
                className={selectClass}
                value={verbId}
                required
                disabled={busy}
                onChange={(e) => setVerbId(e.target.value)}
              >
                <option value="">Select verb…</option>
                {verbs.map((v) => (
                  <option key={v.node_id} value={v.node_id}>
                    {v.lemma}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-zinc-400">
              Noun
              <select
                className={selectClass}
                value={nounId}
                required
                disabled={busy}
                onChange={(e) => setNounId(e.target.value)}
              >
                <option value="">Select noun…</option>
                {nouns.map((n) => (
                  <option key={n.node_id} value={n.node_id}>
                    {n.lemma}
                  </option>
                ))}
              </select>
            </label>
            <label className="space-y-1 text-xs text-zinc-400">
              Frame (optional)
              <select
                className={selectClass}
                value={frameCode}
                disabled={busy}
                onChange={(e) => setFrameCode(e.target.value)}
              >
                {FRAME_CODES.map((code) => (
                  <option key={code || "any"} value={code}>
                    {code || "any frame"}
                  </option>
                ))}
              </select>
            </label>
          </div>
        ) : null}

        <button type="submit" className={btnPrimary} disabled={busy}>
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Plus className="h-4 w-4" />}
          {editingId ? "Save changes" : "Add ban"}
        </button>
      </form>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-zinc-200">Grammar bans</h2>
        <BanTable
          title="System (read-only)"
          empty="No system grammar bans."
          rows={grammarSystem.map((ban) => ({
            id: ban.id,
            label: ban.label,
            notes: ban.notes,
            active: true,
            meta: "built-in",
          }))}
        />
        <BanTable
          title="Manual"
          empty="No manual grammar bans yet."
          rows={grammarManual.map((ban) => ({
            id: ban.id,
            label: ban.label,
            notes: ban.notes,
            active: ban.active,
            meta: ban.active ? "active" : "inactive",
            onEdit: () => setEditingId(ban.id),
            onToggle: () => void toggleActive(ban),
            onDelete: () => void remove(ban),
          }))}
          busy={busy}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-zinc-200">Grammar × lexicon bans</h2>
        <BanTable
          title="System (read-only)"
          empty="No system grammar × lexicon bans."
          rows={grammarLexiconSystem.map((ban) => ({
            id: ban.id,
            label: ban.label,
            notes: ban.notes,
            active: true,
            meta: "built-in",
          }))}
        />
        <BanTable
          title="Manual clause × verb"
          empty="No manual grammar × lexicon bans yet."
          rows={grammarLexiconManual.map((ban) => ({
            id: ban.id,
            label: ban.label,
            notes: ban.notes,
            active: ban.active,
            meta: ban.active ? "active" : "inactive",
            onEdit: () => setEditingId(ban.id),
            onToggle: () => void toggleActive(ban),
            onDelete: () => void remove(ban),
          }))}
          busy={busy}
        />
      </section>

      <section className="space-y-3">
        <h2 className="text-sm font-medium text-zinc-200">Lexicon bans</h2>
        <BanTable
          title="Manual verb × noun"
          empty="No manual lexicon bans yet."
          rows={lexiconManual.map((ban) => ({
            id: ban.id,
            label: ban.label,
            notes: ban.notes,
            active: ban.active,
            meta: ban.active ? "active" : "inactive",
            onEdit: () => setEditingId(ban.id),
            onToggle: () => void toggleActive(ban),
            onDelete: () => void remove(ban),
          }))}
          busy={busy}
        />
      </section>
    </div>
    </PageLoading>
  );
}

type BanRow = {
  id: string;
  label: string;
  notes: string;
  active: boolean;
  meta: string;
  onEdit?: () => void;
  onToggle?: () => void;
  onDelete?: () => void;
};

function BanTable({
  title,
  empty,
  rows,
  busy,
}: {
  title: string;
  empty: string;
  rows: BanRow[];
  busy?: boolean;
}) {
  return (
    <div className="overflow-hidden rounded-xl border border-zinc-800">
      <div className="border-b border-zinc-800 bg-zinc-950/80 px-3 py-2 text-[11px] font-mono uppercase tracking-wider text-zinc-500">
        {title}
      </div>
      {rows.length === 0 ? (
        <p className="px-3 py-4 text-sm text-zinc-500">{empty}</p>
      ) : (
        <ul className="divide-y divide-zinc-900">
          {rows.map((row) => (
            <li
              key={row.id}
              className="flex flex-col gap-2 px-3 py-3 sm:flex-row sm:items-center sm:justify-between"
            >
              <div className="min-w-0 space-y-0.5">
                <p className="truncate text-sm text-zinc-100">{row.label}</p>
                {row.notes ? (
                  <p className="text-xs text-zinc-500">{row.notes}</p>
                ) : null}
                <p className="text-[11px] font-mono text-zinc-600">{row.meta}</p>
              </div>
              {(row.onEdit || row.onToggle || row.onDelete) && (
                <div className="flex flex-wrap gap-2">
                  {row.onEdit ? (
                    <button type="button" className={btnGhost} disabled={busy} onClick={row.onEdit}>
                      <Pencil className="h-3.5 w-3.5" />
                      Edit
                    </button>
                  ) : null}
                  {row.onToggle ? (
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={busy}
                      onClick={row.onToggle}
                    >
                      {row.active ? "Deactivate" : "Activate"}
                    </button>
                  ) : null}
                  {row.onDelete ? (
                    <button
                      type="button"
                      className={btnGhost}
                      disabled={busy}
                      onClick={row.onDelete}
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      Delete
                    </button>
                  ) : null}
                </div>
              )}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
