import { CheckCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

import { SiteLogo } from "@/components/site-logo";

export default function PaymentRecoveryPage() {
  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-5xl flex-col px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex h-14 items-center"><SiteLogo /></header>
      <section className="my-auto max-w-2xl py-16">
        <CheckCircle aria-hidden size={44} weight="duotone" className="text-[var(--accent)]" />
        <h1 className="mt-7 text-4xl font-semibold tracking-tight sm:text-5xl">Verification complete</h1>
        <p className="mt-5 max-w-xl text-lg leading-8 text-[var(--muted)]">
          Your billing status has been refreshed. You can return to the export tool and continue without creating an account.
        </p>
        <Link href="/" className="focus-ring mt-8 inline-flex items-center justify-center rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-white">
          Return to the export tool
        </Link>
      </section>
    </main>
  );
}
