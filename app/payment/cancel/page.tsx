import { XCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

import { SiteLogo } from "@/components/site-logo";

export default function PaymentCancelPage() {
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-5xl flex-col px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex h-14 items-center">
        <SiteLogo />
      </header>
      <section className="my-auto max-w-2xl py-16">
        <XCircle aria-hidden size={44} weight="duotone" className="text-[var(--muted)]" />
        <h1 className="mt-7 text-4xl font-semibold tracking-tight sm:text-5xl">Payment canceled</h1>
        <p className="mt-5 max-w-xl text-lg leading-8 text-[var(--muted)]">
          No changes were made to your export plan. You can return to the tool or choose another option whenever you are ready.
        </p>
        <Link
          href="/"
          className="focus-ring mt-8 inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
        >
          Back to IG Follower Exporter
        </Link>
      </section>
    </main>
  );
}
