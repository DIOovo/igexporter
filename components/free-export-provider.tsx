"use client";

import { createContext, useContext, useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { trackFreeExportExperiment } from "@/lib/free-export-analytics";

const FreeExportContext = createContext(false);
export const useFreeExportEnabled = () => useContext(FreeExportContext);

export function FreeExportProvider({ enabled, children }: {
  enabled: boolean; children: React.ReactNode;
}) {
  const router = useRouter();
  const pathname = usePathname();
  useEffect(() => {
    if (pathname === "/pricing") trackFreeExportExperiment("pricing_view", enabled);
  }, [pathname, enabled]);
  useEffect(() => {
    // Refresh the server-rendered copy, metadata and JSON-LD together. No upstream calls.
    let disposed = false;
    let pending = false;
    const refresh = async () => {
      if (document.visibilityState !== "visible" || pending) return;
      pending = true;
      try {
        const response = await fetch("/api/site-features", { cache: "no-store", signal: AbortSignal.timeout(5_000) });
        const payload: unknown = await response.json();
        const next = response.ok && typeof payload === "object" && payload !== null
          && "freeExportEnabled" in payload && payload.freeExportEnabled === true;
        if (!disposed && next !== enabled) router.refresh();
      } catch {
        if (!disposed && enabled) router.refresh();
      } finally { pending = false; }
    };
    const timer = window.setInterval(refresh, 30_000);
    document.addEventListener("visibilitychange", refresh);
    return () => {
      disposed = true;
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refresh);
    };
  }, [router, enabled]);
  return <FreeExportContext.Provider value={enabled}>{children}</FreeExportContext.Provider>;
}
