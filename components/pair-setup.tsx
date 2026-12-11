"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { api } from "@/lib/client";
import { btn, Card, Eyebrow, Notice } from "./ui";

export function JoinForm({ compact = false }: { compact?: boolean }) {
  const router = useRouter();
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  return (
    <form
      onSubmit={async (e) => {
        e.preventDefault();
        setError(null);
        setBusy(true);
        try {
          await api("/api/pair/join", { method: "POST", json: { code } });
          router.refresh();
        } catch (err) {
          setError((err as Error).message);
          setBusy(false);
        }
      }}
      className="space-y-3"
    >
      <label className="block text-sm font-semibold">
        {compact ? "Or enter their code" : "Their invite code"}
        <input
          value={code}
          onChange={(e) => setCode(e.target.value.toUpperCase())}
          required
          maxLength={12}
          autoCapitalize="characters"
          autoComplete="off"
          spellCheck={false}
          placeholder="ABCD-EFGH"
          className="mt-1.5 block h-14 w-full rounded-2xl border-2 border-line bg-white/70 px-4 text-center font-mono text-xl tracking-[0.3em] outline-none focus:border-ink"
        />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" disabled={busy || code.replace(/[^A-Za-z0-9]/g, "").length < 8} className={`${compact ? btn.secondary : btn.primary} w-full`}>
        {busy ? "Linking…" : "Link up"}
      </button>
    </form>
  );
}

export function PairSetup() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="space-y-5">
      <div>
        <Eyebrow>Step 1 of 1</Eyebrow>
        <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight">Find your person.</h1>
        <p className="mt-2 text-ink-soft">Together is for exactly two. One of you makes a code, the other types it in.</p>
      </div>
      <Card>
        <h2 className="font-display text-xl font-bold">Invite them</h2>
        <p className="mb-4 mt-1 text-sm text-ink-soft">Get a code to send by text or chat. It works for 48 hours.</p>
        {error && (
          <div className="mb-3">
            <Notice tone="error">{error}</Notice>
          </div>
        )}
        <button
          type="button"
          disabled={busy}
          className={`${btn.primary} w-full`}
          onClick={async () => {
            setBusy(true);
            setError(null);
            try {
              await api("/api/pair", { method: "POST" });
              router.refresh();
            } catch (e) {
              setError((e as Error).message);
              setBusy(false);
            }
          }}
        >
          {busy ? "Making a code…" : "Make an invite code"}
        </button>
      </Card>
      <div className="flex items-center gap-3 font-mono text-[11px] uppercase tracking-[0.2em] text-muted">
        <span className="h-px flex-1 bg-line" /> or <span className="h-px flex-1 bg-line" />
      </div>
      <Card>
        <h2 className="mb-3 font-display text-xl font-bold">They sent you a code?</h2>
        <JoinForm />
      </Card>
    </div>
  );
}

export function InviteWaiting({ code, hoursLeft }: { code: string; hoursLeft: number }) {
  const router = useRouter();
  const [copied, setCopied] = useState(false);
  const pretty = `${code.slice(0, 4)}-${code.slice(4)}`;
  const hours = Math.max(1, hoursLeft);
  return (
    <div className="space-y-5">
      <div>
        <Eyebrow>Waiting for your person</Eyebrow>
        <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight">Send them this code.</h1>
        <p className="mt-2 text-ink-soft">They sign up, choose “They sent you a code?”, and type it in. This page updates when they join.</p>
      </div>
      <Card className="text-center">
        <p className="select-all font-mono text-4xl font-semibold tracking-[0.18em] sm:text-5xl" aria-label={`Invite code ${pretty.split("").join(" ")}`}>
          {pretty}
        </p>
        <p className="mt-2 font-mono text-[11px] uppercase tracking-[0.2em] text-muted">Valid for about {hours} more hours</p>
        <div className="mt-5 flex flex-col gap-2 sm:flex-row sm:justify-center">
          <button
            type="button"
            className={btn.primary}
            onClick={async () => {
              const text = `Join me on Together, our photo booth for two. My code: ${pretty}`;
              if (navigator.share) {
                await navigator.share({ text }).catch(() => null);
              } else {
                await navigator.clipboard?.writeText(pretty).catch(() => null);
                setCopied(true);
                setTimeout(() => setCopied(false), 2000);
              }
            }}
          >
            {copied ? "Copied!" : "Share code"}
          </button>
          <button
            type="button"
            className={btn.ghost}
            onClick={async () => {
              await api("/api/pair", { method: "DELETE" }).catch(() => null);
              router.refresh();
            }}
          >
            Cancel invite
          </button>
        </div>
        <p className="mt-5 inline-flex items-center gap-2 text-sm text-muted">
          <span className="h-2 w-2 animate-pulse rounded-full bg-ink" /> Your partner hasn&apos;t joined yet
        </p>
      </Card>
      <Card>
        <JoinForm compact />
      </Card>
    </div>
  );
}
