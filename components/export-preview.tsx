"use client";
import { useEffect, useRef, useState } from "react";
import type { InstagramFollower } from "@/types/instagram";
import { trackPreviewViewed } from "@/lib/export-funnel";

export function ExportPreview({ downloadUrl }: { downloadUrl: string }) {
  const [rows, setRows] = useState<InstagramFollower[]>([]);
  const container = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const controller = new AbortController();
    void fetch(downloadUrl.replace(/\/download$/, "/preview"), { cache: "no-store", signal: controller.signal })
      .then(async (response) => { if (!response.ok) return; const data = await response.json(); if (!controller.signal.aborted && Array.isArray(data.rows)) setRows(data.rows.slice(0, 10)); })
      .catch(() => {});
    return () => controller.abort();
  }, [downloadUrl]);
  useEffect(() => {
    if (!rows.length || !container.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        trackPreviewViewed(downloadUrl);
      }
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [rows, downloadUrl]);
  if (!rows.length) return null;
  return <div ref={container} className="mt-6"><h3 className="font-semibold">Export Preview</h3>
    <div className="mt-3 overflow-x-auto"><table className="w-full min-w-[32rem] text-left text-sm">
      <thead><tr>{["Username", "Full Name", ...(rows.some((row) => row.followersCount !== undefined) ? ["Followers Count"] : []), ...(rows.some((row) => row.profileUrl) ? ["Profile URL"] : [])].map((label) => <th key={label} className="p-2">{label}</th>)}</tr></thead>
      <tbody>{rows.map((row, index) => <tr key={index} className="border-t border-[var(--line)]"><td className="p-2">{row.username}</td><td className="p-2">{row.fullName ?? ""}</td>{rows.some((item) => item.followersCount !== undefined) && <td className="p-2">{row.followersCount ?? ""}</td>}{rows.some((item) => item.profileUrl) && <td className="p-2">{row.profileUrl ?? ""}</td>}</tr>)}</tbody>
    </table></div></div>;
}
