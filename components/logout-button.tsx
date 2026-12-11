"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { authClient } from "@/lib/client";

export function LogoutButton() {
  const router = useRouter();
  const [busy, setBusy] = useState(false);
  return (
    <button
      type="button"
      disabled={busy}
      onClick={async () => {
        setBusy(true);
        await authClient.signOut().catch(() => null);
        router.replace("/");
        router.refresh();
      }}
      className="rounded-full px-3 py-2 text-muted hover:bg-paper-deep hover:text-ink"
    >
      {busy ? "…" : "Log out"}
    </button>
  );
}
