import { ButtonLink, Logo } from "@/components/ui";

export default function NotFound() {
  return (
    <div className="mx-auto flex max-w-md flex-1 flex-col items-center justify-center px-5 py-20 text-center">
      <Logo />
      <h1 className="mt-8 font-display text-4xl font-extrabold">Nothing here.</h1>
      <p className="mt-2 text-ink-soft">This page doesn&apos;t exist, or it belongs to someone else.</p>
      <ButtonLink href="/home" className="mt-6">
        Back to your booth
      </ButtonLink>
    </div>
  );
}
