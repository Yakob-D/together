import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/app-header";
import { StripDetail } from "@/components/strip-detail";
import { Eyebrow, PageLoading, formatDay } from "@/components/ui";
import { AutoRefresh } from "@/components/auto-refresh";
import { requireUser } from "@/lib/page-auth";
import { getStrip } from "@/lib/strips";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Strip" };

async function Strip({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ fresh?: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  const { fresh } = await searchParams;
  let strip;
  try {
    strip = await getStrip(user.id, id);
  } catch (e) {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  }
  const complete = strip.status === "complete";
  return (
    <div className="space-y-6">
      {!complete && strip.startedByMe && <AutoRefresh everyMs={10000} />}
      <div>
        <Link href={complete ? "/memories" : "/home"} className="text-sm font-semibold text-muted hover:text-ink">
          ← {complete ? "Memories" : "Booth"}
        </Link>
        <Eyebrow>{complete ? formatDay(strip.completedAt!) : `Started ${formatDay(strip.createdAt)}`}</Eyebrow>
        <h1 className="mt-2 font-display text-4xl font-extrabold tracking-tight">
          {complete ? (fresh ? "It's a strip!" : "Your strip") : strip.startedByMe ? "Sent. Now we wait." : "Half a strip"}
        </h1>
      </div>
      <StripDetail key={`${strip.id}-${strip.status}`} strip={strip} />
    </div>
  );
}

export default function StripPage(props: PageProps<"/strips/[id]">) {
  return (
    <AppShell>
      <Suspense fallback={<PageLoading label="Developing" />}>
        <Strip params={props.params} searchParams={props.searchParams as Promise<{ fresh?: string }>} />
      </Suspense>
    </AppShell>
  );
}
