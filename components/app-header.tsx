import Link from "next/link";
import { Logo } from "./ui";
import { LogoutButton } from "./logout-button";

export function AppHeader() {
  return (
    <header className="sticky top-0 z-20 border-b border-line/70 bg-paper/85 backdrop-blur">
      <nav className="mx-auto flex h-16 max-w-3xl items-center justify-between px-5">
        <Link href="/home" aria-label="Together home">
          <Logo />
        </Link>
        <div className="flex items-center gap-0.5 text-sm font-semibold sm:gap-1">
          <Link href="/home" className="rounded-full px-2.5 py-2 hover:bg-paper-deep sm:px-3">
            Booth
          </Link>
          <Link href="/memories" className="rounded-full px-2.5 py-2 hover:bg-paper-deep sm:px-3">
            Memories
          </Link>
          <LogoutButton />
        </div>
      </nav>
    </header>
  );
}

export function AppShell({ children }: { children: React.ReactNode }) {
  return (
    <>
      <AppHeader />
      <main className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-5 pb-16 pt-6">{children}</main>
    </>
  );
}
