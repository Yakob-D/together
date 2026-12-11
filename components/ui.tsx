import Link from "next/link";
import type { ComponentProps, ReactNode } from "react";

export function Logo({ className = "" }: { className?: string }) {
  return (
    <span className={`inline-flex items-center gap-2 font-display text-xl font-extrabold tracking-tight ${className}`}>
      <span aria-hidden className="grid h-7 w-7 grid-cols-2 gap-[3px] rounded-[6px] bg-ink p-[4px]">
        <span className="rounded-[2px] bg-paper" />
        <span className="rounded-[2px] bg-paper/45" />
      </span>
      halfway
    </span>
  );
}

const base =
  "inline-flex items-center justify-center gap-2 rounded-full px-5 h-12 text-[15px] font-semibold transition active:scale-[0.98] disabled:opacity-50 disabled:pointer-events-none focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ink";
export const btn = {
  primary: `${base} bg-ink text-paper hover:bg-ink-soft`,
  secondary: `${base} border-2 border-ink text-ink hover:bg-ink hover:text-paper`,
  ghost: `${base} text-ink hover:bg-paper-deep`,
  danger: `${base} bg-danger text-white hover:brightness-110`,
};

export function ButtonLink({ variant = "primary", className = "", ...props }: ComponentProps<typeof Link> & { variant?: keyof typeof btn }) {
  return <Link {...props} className={`${btn[variant]} ${className}`} />;
}

export function Card({ children, className = "" }: { children: ReactNode; className?: string }) {
  return <div className={`rounded-3xl border border-line bg-paper/80 p-6 shadow-[0_1px_0_rgba(0,0,0,0.04)] backdrop-blur ${className}`}>{children}</div>;
}

export function Eyebrow({ children }: { children: ReactNode }) {
  return <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-muted">{children}</p>;
}

export function Spinner({ label = "Loading" }: { label?: string }) {
  return (
    <span role="status" className="inline-flex items-center gap-3 text-muted">
      <span className="h-5 w-5 animate-spin rounded-full border-2 border-line border-t-ink" />
      <span className="font-mono text-xs uppercase tracking-[0.18em]">{label}…</span>
    </span>
  );
}

export function PageLoading({ label }: { label?: string }) {
  return (
    <div className="flex flex-1 items-center justify-center py-24">
      <Spinner label={label} />
    </div>
  );
}

export function Notice({ tone = "info", children }: { tone?: "info" | "error"; children: ReactNode }) {
  return (
    <div
      role={tone === "error" ? "alert" : "status"}
      className={`rounded-2xl border px-4 py-3 text-sm ${tone === "error" ? "border-danger/30 bg-danger/5 text-danger" : "border-line bg-paper-deep/60 text-ink-soft"}`}
    >
      {children}
    </div>
  );
}

export function formatDay(ts: number): string {
  return new Date(ts).toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}
