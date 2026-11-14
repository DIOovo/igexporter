"use client";
import Script from "next/script";
import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { pvuvCall, trackPvuv } from "@/lib/pvuv/client";
export function PvuvAnalytics({ release }: { release?: string }) {
  const path = usePathname();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    if (!ready) return;
    let active = true, sequence = 0;
    async function refresh() {
      const n = ++sequence;
      try { const r = await fetch("/api/analytics/identity", { method: "POST", cache: "no-store" }); if (!r.ok) return; const d = await r.json(); if (active && n === sequence && d.userId) pvuvCall("identify", d.userId); } catch {}
    }
    void refresh(); window.addEventListener("igexporter:billing-changed", refresh);
    return () => { active = false; sequence++; window.removeEventListener("igexporter:billing-changed", refresh); };
  }, [ready, path]);
  useEffect(() => { if (path === "/following-viewer") trackPvuv("following_viewer_view"); if (path === "/follower-tracker") trackPvuv("tracker_view"); if (path === "/unfollower-tracker") trackPvuv("unfollower_view"); }, [path]);
  return <Script src="https://www.pvuv.ai/f.js" data-site="u5rUJwf8" data-api="https://in.pvuv.ai" data-release={release} data-exclude="/admin/*,/preview/*" data-downloads="off" strategy="afterInteractive" onReady={() => setReady(true)} />;
}
