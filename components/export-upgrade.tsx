"use client";
import Link from "next/link";
import { exportFunnel } from "@/lib/export-funnel";

export function ExportUpgrade() {
  return <div className="mt-4 text-sm leading-6 text-[var(--muted)]">
    <p className="font-semibold text-[var(--text)]">Need more Export Credits?</p>
    <p>Continue exporting Instagram followers with a paid plan.</p>
    <Link href="/pricing#export-pricing" onClick={() => exportFunnel("export_upgrade_click")} className="focus-ring mt-2 inline-flex rounded-xl border border-[var(--line)] px-4 py-2 font-semibold">View Plans</Link>
  </div>;
}
