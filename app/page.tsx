import { Suspense } from "react";
import { redirect } from "next/navigation";
import Link from "next/link";
import { ButtonLink, Logo } from "@/components/ui";
import { currentUser } from "@/lib/page-auth";

async function SignedInRedirect() {
  if (await currentUser()) redirect("/home");
  return null;
}

const tones = [
  ["#2b2b2b", "#8a8a8a"],
  ["#555", "#c9c9c9"],
  ["#1c1c1c", "#6d6d6d"],
  ["#3d3d3d", "#b4b4b4"],
];

function DemoStrip() {
  return (
    <div aria-hidden className="relative mx-auto w-[220px] rotate-[3deg] rounded-md bg-film px-7 pb-5 pt-4 shadow-[0_30px_60px_-20px_rgba(0,0,0,0.45)]">
      <div className="sprockets absolute inset-y-3 left-1.5 w-3.5" />
      <div className="sprockets absolute inset-y-3 right-1.5 w-3.5" />
      <div className="mb-2 flex justify-between font-mono text-[9px] tracking-[0.2em] text-paper/70">
        <span>YOU</span>
        <span>THEM</span>
      </div>
      <div className="grid gap-y-1.5">
        {tones.map(([a, b], i) => (
          // One frame per row: both people in the same shot.
          <div
            key={i}
            className="aspect-[2/1] rounded-[2px]"
            style={{ background: `radial-gradient(circle at 22% 38%, ${b}, transparent 45%), radial-gradient(circle at 76% 42%, ${b}, transparent 45%), ${a}` }}
          />
        ))}
      </div>
      <p className="mt-3 text-center font-mono text-[9px] tracking-[0.25em] text-paper/70">YOU + THEM</p>
    </div>
  );
}

export default function Landing() {
  return (
    <div className="mx-auto flex w-full max-w-5xl flex-1 flex-col px-5">
      <Suspense>
        <SignedInRedirect />
      </Suspense>
      <header className="flex h-16 items-center justify-between">
        <Logo />
        <Link href="/login" className="rounded-full px-4 py-2 text-sm font-semibold hover:bg-paper-deep">
          Log in
        </Link>
      </header>
      <section className="grid flex-1 items-center gap-12 py-10 md:grid-cols-[1.2fr_1fr]">
        <div>
          <p className="font-mono text-xs uppercase tracking-[0.25em] text-muted">A photo booth for two</p>
          <h1 className="mt-4 font-display text-[clamp(2.75rem,9vw,5.5rem)] font-extrabold leading-[0.92] tracking-[-0.03em]">
            Two places.
            <br />
            One booth.
          </h1>
          <p className="mt-6 max-w-md text-lg leading-relaxed text-ink-soft">
            You take two to six poses. Later, they take theirs, with yours as a faint guide. Together prints you in one frame, in black and
            white, and keeps every strip just for the two of you.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <ButtonLink href="/signup">Start your booth</ButtonLink>
            <ButtonLink href="/login" variant="secondary">
              I have an account
            </ButtonLink>
          </div>
          <ol className="mt-12 grid max-w-lg grid-cols-3 gap-4 border-t border-line pt-6 font-mono text-[11px] uppercase leading-relaxed tracking-[0.12em] text-muted">
            <li>
              <span className="block font-display text-2xl font-extrabold text-ink">01</span>Pair with a code
            </li>
            <li>
              <span className="block font-display text-2xl font-extrabold text-ink">02</span>Shoot your poses
            </li>
            <li>
              <span className="block font-display text-2xl font-extrabold text-ink">03</span>Keep the strip
            </li>
          </ol>
        </div>
        <DemoStrip />
      </section>
      <footer className="py-6 font-mono text-[11px] uppercase tracking-[0.2em] text-muted">Private by design · only you two can see your photos</footer>
    </div>
  );
}
