"use client";
import Link from "next/link";
import { exportFunnel } from "@/lib/export-funnel";
import { paidPlans, PUBLIC_PAID_PLAN_KEYS } from "@/lib/pricing";

export function ExportUpgrade({ rowsNeeded }: { rowsNeeded?: number }) {
  const pack = rowsNeeded && rowsNeeded > 0
    ? PUBLIC_PAID_PLAN_KEYS.map((key) => paidPlans[key])
      .find((plan) => plan.billing === "one_time" && plan.rows >= rowsNeeded)
    : undefined;

  return (
    <div className="mt-4 text-sm leading-6 text-[var(--muted)]">
      <p className="font-semibold text-[var(--text)]">Need more Export Credits?</p>
      <p>{pack
        ? `The ${pack.name} adds up to ${pack.rows.toLocaleString("en-US")} rows for ${pack.priceLabel} as a one-time purchase.`
        : "Get more Export Credits for your next export."}</p>
      <Link
        href={pack ? `/pricing#export-pack-${pack.key}` : "/pricing#export-pricing"}
        onClick={() => exportFunnel("export_upgrade_click")}
        className="focus-ring mt-2 inline-flex min-h-11 items-center rounded-xl border border-[var(--line)] px-4 py-2 font-semibold"
      >
        {pack ? `View ${pack.name}` : "View Plans"}
      </Link>
    </div>
  );
}
