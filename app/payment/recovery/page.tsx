import { CheckCircle, WarningCircle } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

import { SiteLogo } from "@/components/site-logo";

export default async function PaymentRecoveryPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const success = params.status === "complete";

  return (
    <main className="mx-auto flex min-h-[100dvh] max-w-5xl flex-col px-4 py-6 sm:px-6 lg:px-8">
      <header className="flex h-14 items-center"><SiteLogo /></header>
      <section className="my-auto max-w-2xl py-16">
        {success ? (
          <>
            <CheckCircle aria-hidden size={44} weight="duotone" className="text-[var(--accent)]" />
            <h1 className="mt-7 text-4xl font-semibold tracking-tight sm:text-5xl">Recovery check complete</h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-[var(--muted)]">
              If this verified email is linked to a purchase, billing access is now available on this browser.
            </p>
            <Link
              href="/"
              className="focus-ring mt-8 inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
            >
              Continue to IG Follower Exporter
            </Link>
          </>
        ) : (
          <>
            <WarningCircle aria-hidden size={44} weight="duotone" className="text-[var(--muted)]" />
            <h1 className="mt-7 text-4xl font-semibold tracking-tight sm:text-5xl">Unable to complete verification</h1>
            <p className="mt-5 max-w-xl text-lg leading-8 text-[var(--muted)]">
              This recovery link may be invalid or expired. Request a new link and try again.
            </p>
            <div className="mt-8 flex flex-wrap items-center gap-3">
              <Link
                href="/#pricing"
                className="focus-ring inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
              >
                Request another link
              </Link>
              <Link
                href="/"
                className="focus-ring inline-flex items-center justify-center whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface)] px-6 py-3 font-semibold text-[var(--text)] transition hover:border-[var(--accent)] active:scale-[0.98]"
              >
                Return home
              </Link>
            </div>
          </>
        )}
      </section>
    </main>
  );
}
