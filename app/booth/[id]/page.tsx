import type { Metadata } from "next";
import { Suspense } from "react";
import { notFound, redirect } from "next/navigation";
import { AppShell } from "@/components/app-header";
import { Booth } from "@/components/booth";
import { PageLoading } from "@/components/ui";
import { requireUser } from "@/lib/page-auth";
import { getStrip } from "@/lib/strips";
import { AppError } from "@/lib/errors";

export const metadata: Metadata = { title: "Your turn" };

async function JoinBooth({ params }: { params: Promise<{ id: string }> }) {
  const user = await requireUser();
  const { id } = await params;
  let strip;
  try {
    strip = await getStrip(user.id, id);
  } catch (e) {
    if (e instanceof AppError && e.status === 404) notFound();
    throw e;
  }
  if (!strip.myTurn) redirect(`/strips/${strip.id}`);
  return (
    <Booth
      mode="join"
      stripId={strip.id}
      partnerName={strip.left.member.name}
      poses={strip.poses}
      ghostIds={strip.left.photoIds.filter((p): p is string => !!p)}
    />
  );
}

export default function JoinBoothPage(props: PageProps<"/booth/[id]">) {
  return (
    <AppShell>
      <Suspense fallback={<PageLoading label="Setting up the booth" />}>
        <JoinBooth params={props.params} />
      </Suspense>
    </AppShell>
  );
}
