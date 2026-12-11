"use client";

import { btn, Logo } from "@/components/ui";

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center px-5 py-20 text-center">
      <Logo />
      <h1 className="mt-8 font-display text-4xl font-extrabold">That didn&apos;t develop.</h1>
      <p className="mt-2 text-ink-soft">Something went wrong loading this page. Your photos are safe.</p>
      <button type="button" onClick={reset} className={`${btn.primary} mt-6`}>
        Try again
      </button>
    </div>
  );
}
