import type { Metadata } from "next";
import { Suspense } from "react";
import Link from "next/link";
import { AppShell } from "@/components/app-header";
import { AutoRefresh } from "@/components/auto-refresh";
import { InviteWaiting, PairSetup } from "@/components/pair-setup";
import { MiniStrip, PoseThumbs } from "@/components/mini-strip";
import { poseWord } from "@/lib/poses";
import { ButtonLink, Card, Eyebrow, PageLoading, formatDay } from "@/components/ui";
import { requireUser } from "@/lib/page-auth";
import { getPairState } from "@/lib/pairs";
import { getOpenStrip, listMemories } from "@/lib/strips";

export const metadata: Metadata = { title: "Booth" };

async function Home() {
  const user = await requireUser();
  const pair = await getPairState(user.id);
  if (pair.status === "none") return <PairSetup />;
  if (pair.status === "waiting")
    return (
      <>
        <AutoRefresh everyMs={4000} />
        <InviteWaiting code={pair.code} hoursLeft={pair.hoursLeft} />
      </>
    );

  const partner = pair.partner.name;
  const open = await getOpenStrip(user.id);
  const memories = await listMemories(user.id);

  return (
    <div className="space-y-8">
      <div>
        <Eyebrow>Your booth</Eyebrow>
        <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight sm:text-5xl">
          {pair.me.name} <span className="text-muted">&amp;</span> {partner}
        </h1>
      </div>

      {!open && (
        <div className="relative overflow-hidden rounded-3xl bg-film p-6 text-paper shadow-[0_24px_50px_-24px_rgba(0,0,0,0.6)]">
          <div className="sprockets absolute inset-y-4 right-2 w-3.5 opacity-60" />
          <p className="font-mono text-[11px] font-medium uppercase tracking-[0.2em] text-paper/60">Ready when you are</p>
          <h2 className="mt-2 max-w-xs font-display text-3xl font-extrabold leading-tight">Start a strip for {partner}.</h2>
          <p className="mt-2 max-w-sm text-paper/70">Pick two to six poses and strike them. {partner} takes theirs whenever they&apos;re ready, and the strip comes together.</p>
          <ButtonLink href="/booth" className="mt-6 !bg-paper !text-ink hover:!bg-white">
            Step into the booth
          </ButtonLink>
        </div>
      )}

      {open && open.startedByMe && (
        <Card>
          <AutoRefresh everyMs={10000} />
          <Eyebrow>Waiting on {partner}</Eyebrow>
          <h2 className="mt-2 font-display text-2xl font-extrabold">Your {poseWord(open.poses)} are in.</h2>
          <p className="mb-4 mt-1 text-ink-soft">
            {partner} hasn&apos;t taken their half yet. When they do, the strip lands in Memories.
          </p>
          <PoseThumbs ids={open.left.photoIds} label={`Your ${poseWord(open.poses)} poses`} />
          <Link href={`/strips/${open.id}`} className="mt-4 inline-block text-sm font-semibold underline underline-offset-4">
            View or delete this session
          </Link>
        </Card>
      )}

      {open && open.myTurn && (
        <Card className="border-2 border-ink">
          <Eyebrow>Your turn · started {formatDay(open.createdAt)}</Eyebrow>
          <h2 className="mt-2 font-display text-2xl font-extrabold">
            {partner} left you {poseWord(open.poses)} poses.
          </h2>
          <p className="mb-4 mt-1 text-ink-soft">Match them, mirror them, or do your own thing.</p>
          <PoseThumbs ids={open.left.photoIds} label={`${partner}'s ${poseWord(open.poses)} poses`} />
          <ButtonLink href={`/booth/${open.id}`} className="mt-5 w-full sm:w-auto">
            Take your {poseWord(open.poses)}
          </ButtonLink>
        </Card>
      )}

      <section>
        <div className="mb-3 flex items-end justify-between">
          <h2 className="font-display text-2xl font-extrabold">Recent strips</h2>
          {memories.length > 0 && (
            <Link href="/memories" className="text-sm font-semibold underline underline-offset-4">
              All {memories.length}
            </Link>
          )}
        </div>
        {memories.length === 0 ? (
          <div className="rounded-3xl border-2 border-dashed border-line p-8 text-center text-ink-soft">
            No strips yet. Your first one will show up here.
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-3 sm:gap-5">
            {memories.slice(0, 3).map((s) => (
              <Link key={s.id} href={`/strips/${s.id}`} className="group block">
                <MiniStrip strip={s} className="transition group-hover:-rotate-1" />
                <p className="mt-2 font-mono text-[10px] uppercase tracking-[0.15em] text-muted">{formatDay(s.completedAt!)}</p>
              </Link>
            ))}
          </div>
        )}
      </section>
    </div>
  );
}

export default function HomePage() {
  return (
    <AppShell>
      <Suspense fallback={<PageLoading label="Opening your booth" />}>
        <Home />
      </Suspense>
    </AppShell>
  );
}
