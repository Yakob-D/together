import { Suspense } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { currentUser } from "@/lib/page-auth";
import { AuthForm } from "./auth-form";
import { Logo } from "./ui";

async function SignedInRedirect() {
  if (await currentUser()) redirect("/home");
  return null;
}

export function AuthPage({ mode }: { mode: "login" | "signup" }) {
  return (
    <div className="mx-auto flex w-full max-w-md flex-1 flex-col px-5">
      <Suspense>
        <SignedInRedirect />
      </Suspense>
      <header className="flex h-16 items-center">
        <Link href="/">
          <Logo />
        </Link>
      </header>
      <div className="flex flex-1 flex-col justify-center pb-16">
        <h1 className="font-display text-4xl font-extrabold tracking-tight">{mode === "signup" ? "Make your booth." : "Welcome back."}</h1>
        <p className="mb-8 mt-2 text-ink-soft">
          {mode === "signup" ? "One account each. You'll link up with your person next." : "Your strips are waiting."}
        </p>
        <AuthForm mode={mode} />
      </div>
    </div>
  );
}
