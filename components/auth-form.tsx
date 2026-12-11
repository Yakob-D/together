"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/client";
import { btn, Notice } from "./ui";

function friendly(err: { status?: number; message?: string; code?: string } | null, mode: "login" | "signup"): string {
  if (!err) return "Something went wrong. Please try again.";
  if (err.status === 403)
    return "This address isn't allowed to log in. Open Together from its main address (the APP_URL setting), or add this one to TRUSTED_ORIGINS.";
  if (err.status === 429) return "Too many tries. Please wait a minute and try again.";
  if (err.code === "USER_ALREADY_EXISTS" || err.code === "USER_ALREADY_EXISTS_USE_ANOTHER_EMAIL")
    return "There's already an account with that email. Try logging in.";
  if (err.code === "PASSWORD_TOO_SHORT") return "Use at least 8 characters for your password.";
  if (err.code === "INVALID_EMAIL") return "That email doesn't look right.";
  if (mode === "login" && (err.status === 401 || err.code === "INVALID_EMAIL_OR_PASSWORD")) return "That email and password don't match.";
  return err.message || "Something went wrong. Please try again.";
}

const input =
  "mt-1.5 block h-12 w-full rounded-2xl border-2 border-line bg-white/70 px-4 text-base outline-none transition placeholder:text-muted/60 focus:border-ink";

export function AuthForm({ mode }: { mode: "login" | "signup" }) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const fd = new FormData(e.currentTarget);
    const email = String(fd.get("email") || "").trim();
    const password = String(fd.get("password") || "");
    const name = String(fd.get("name") || "").trim();
    setError(null);
    if (mode === "signup" && password.length < 8) {
      setError("Use at least 8 characters for your password.");
      return;
    }
    setBusy(true);
    const res =
      mode === "signup"
        ? await authClient.signUp.email({ email, password, name })
        : await authClient.signIn.email({ email, password });
    if (res.error) {
      setBusy(false);
      setError(friendly(res.error, mode));
      return;
    }
    router.replace("/home");
    router.refresh();
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4" noValidate={false}>
      {mode === "signup" && (
        <label className="block text-sm font-semibold">
          Your first name
          <input name="name" required maxLength={40} autoComplete="given-name" placeholder="Alex" className={input} />
        </label>
      )}
      <label className="block text-sm font-semibold">
        Email
        <input name="email" type="email" required autoComplete="email" placeholder="you@example.com" className={input} />
      </label>
      <label className="block text-sm font-semibold">
        Password
        <input
          name="password"
          type="password"
          required
          minLength={mode === "signup" ? 8 : undefined}
          autoComplete={mode === "signup" ? "new-password" : "current-password"}
          placeholder={mode === "signup" ? "At least 8 characters" : "Your password"}
          className={input}
        />
      </label>
      {error && <Notice tone="error">{error}</Notice>}
      <button type="submit" disabled={busy} className={`${btn.primary} w-full`}>
        {busy ? (mode === "signup" ? "Creating your account…" : "Logging in…") : mode === "signup" ? "Create account" : "Log in"}
      </button>
      <p className="pt-2 text-center text-sm text-muted">
        {mode === "signup" ? (
          <>
            Already have an account?{" "}
            <Link href="/login" className="font-semibold text-ink underline underline-offset-4">
              Log in
            </Link>
          </>
        ) : (
          <>
            New here?{" "}
            <Link href="/signup" className="font-semibold text-ink underline underline-offset-4">
              Create an account
            </Link>
          </>
        )}
      </p>
    </form>
  );
}
