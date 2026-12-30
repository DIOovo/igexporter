import { ListNumbers } from "@phosphor-icons/react/dist/ssr";
import Link from "next/link";

import exportMotion from "@/components/export-motion.module.css";

export function SiteLogo() {
  return (
    <Link
      href="/"
      aria-label="IG Exporter home"
      className="focus-ring inline-flex shrink-0 items-center gap-2.5 rounded-lg"
    >
      <span className={exportMotion.siteLogo}>
        <ListNumbers aria-hidden size={20} weight="bold" />
      </span>
      <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.025em] text-[var(--text)] sm:text-base">
        IG Exporter
      </span>
    </Link>
  );
}
