import { ListNumbers } from "@phosphor-icons/react/dist/ssr";
import Image from "next/image";
import Link from "next/link";

import exportMotion from "@/components/export-motion.module.css";

interface SiteLogoProps {
  className?: string;
  variant?: "wordmark" | "mark" | "export-home";
}

export function SiteLogo({ className = "", variant = "wordmark" }: SiteLogoProps) {
  const showWordmark = variant !== "mark";

  return (
    <Link
      href="/"
      aria-label="IG Exporter home"
      className={`focus-ring inline-flex shrink-0 items-center gap-2.5 rounded-lg ${className}`}
    >
      {variant === "export-home" ? (
        <span className={exportMotion.homeLogo}>
          <ListNumbers aria-hidden size={20} weight="bold" />
        </span>
      ) : (
        <Image
          src="/logo-mark.svg"
          alt=""
          aria-hidden="true"
          width={40}
          height={40}
          priority
          className="size-8 sm:size-9"
        />
      )}
      {showWordmark && (
        <span className="whitespace-nowrap text-[15px] font-semibold tracking-[-0.025em] text-[var(--text)] sm:text-base">
          IG Exporter
        </span>
      )}
    </Link>
  );
}
