import type { Metadata } from "next";
import { Suspense } from "react";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/app-header";
import { Booth } from "@/components/booth";
import { PageLoading } from "@/components/ui";
import { requireUser } from "@/lib/page-auth";
import { getPairState } from "@/lib/pairs";
import { getOpenStrip } from "@/lib/strips";

export const metadata: Metadata = { title: "New strip" };

async function StartBooth() {
  const user = await requireUser();
  const pair = await getPairState(user.id);
  if (pair.status !== "paired") redirect("/home");
  const open = await getOpenStrip(user.id);
  if (open) redirect(open.myTurn ? `/booth/${open.id}` : "/home");
  return <Booth mode="start" partnerName={pair.partner.name} />;
}

export default function StartBoothPage() {
  return (
    <AppShell>
      <Suspense fallback={<PageLoading label="Setting up the booth" />}>
        <StartBooth />
      </Suspense>
    </AppShell>
  );
}
