import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-header";
import { MiniStrip } from "@/components/mini-strip";
import { ButtonLink, Eyebrow, PageLoading, formatDay } from "@/components/ui";
import { requireUser } from "@/lib/page-auth";
import { getPairState } from "@/lib/pairs";
import { listMemories } from "@/lib/strips";

export const metadata: Metadata = { title: "Memories" };

async function Memories() {
  const user = await requireUser();
  const pair = await getPairState(user.id);
  if (pair.status !== "paired") {
    return (
      <div className="py-16 text-center">
        <h1 className="font-display text-3xl font-extrabold">No memories yet.</h1>
        <p className="mt-2 text-ink-soft">Link up with your person first, then your strips collect here.</p>
        <ButtonLink href="/home" className="mt-6">
          Link up
        </ButtonLink>
      </div>
    );
  }
  const strips = await listMemories(user.id);
  return (
    <div>
      <Eyebrow>{strips.length === 1 ? "1 strip" : `${strips.length} strips`}</Eyebrow>
      <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">Memories</h1>
      <p className="mt-2 text-ink-soft">Every strip you and {pair.partner.name} have made. Only the two of you can see these.</p>
      {strips.length === 0 ? (
        <div className="mt-10 rounded-3xl border-2 border-dashed border-line p-10 text-center">
          <p className="font-display text-2xl font-bold">The wall is empty.</p>
          <p className="mt-2 text-ink-soft">Finish your first strip and it&apos;ll live here for good.</p>
          <ButtonLink href="/home" className="mt-6">
            Go to the booth
          </ButtonLink>
        </div>
      ) : (
        <ul className="mt-8 grid grid-cols-2 gap-x-5 gap-y-10 sm:grid-cols-3">
          {strips.map((s, i) => (
            <li key={s.id}>
              <Link href={`/strips/${s.id}`} className="group block">
                <MiniStrip strip={s} className={`transition group-hover:rotate-0 ${i % 2 ? "rotate-[1.2deg]" : "-rotate-[1.2deg]"}`} />
                <p className="mt-3 font-mono text-[11px] uppercase tracking-[0.15em] text-muted">{formatDay(s.completedAt!)}</p>
                {s.note && <p className="mt-1 line-clamp-2 text-sm font-medium">{s.note}</p>}
              </Link>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export default function MemoriesPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageLoading label="Fetching your strips" />}>
        <Memories />
      </Suspense>
    </AppShell>
  );
}
