"use client";
import { CheckCircle, UserCircle } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import styles from "@/components/export-preview.module.css";
import type { InstagramFollower } from "@/types/instagram";
import { trackPreviewViewed } from "@/lib/export-funnel";

function PreviewAvatar({ avatarUrl }: { avatarUrl?: string }) {
  const [failedUrl, setFailedUrl] = useState<string>();

  if (!avatarUrl?.startsWith("https://") || avatarUrl === failedUrl) {
    return <UserCircle aria-hidden size={24} weight="duotone" className="shrink-0 text-[var(--muted)]" />;
  }

  return (
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={avatarUrl}
      alt=""
      width={24}
      height={24}
      loading="lazy"
      referrerPolicy="no-referrer"
      className="size-6 shrink-0 rounded-full object-cover"
      onError={() => setFailedUrl(avatarUrl)}
    />
  );
}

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

  const hasFollowersCount = rows.some((row) => row.followersCount !== undefined);
  const hasProfileUrl = rows.some((row) => row.profileUrl);

  return (
    <div ref={container} className="mt-5 min-w-0">
      <h3 id="export-preview-heading" className="font-semibold">Export Preview</h3>
      <div className="mt-2.5 overflow-clip rounded-xl border border-[var(--line)]">
        <table
          role="table"
          aria-labelledby="export-preview-heading"
          className={`${styles.table} w-full table-fixed border-separate border-spacing-0 text-left text-sm`}
          data-has-followers-count={hasFollowersCount}
        >
          <thead role="rowgroup" className="text-xs font-semibold">
            <tr role="row" className="bg-[var(--surface-strong)]">
              <th role="columnheader" scope="col">Username</th>
              <th role="columnheader" scope="col">Full Name</th>
              {hasFollowersCount && <th role="columnheader" scope="col" className={styles.followers}>Followers Count</th>}
              {hasProfileUrl && <th role="columnheader" scope="col" className={styles.url}>Profile URL</th>}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((row, index) => (
              <tr key={index} role="row" className="even:bg-[var(--background)]">
                <td role="cell" className="font-medium">
                  <div className="flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                    <PreviewAvatar avatarUrl={row.avatarUrl} />
                    <span className="min-w-0">
                      {row.username}
                      {row.verified === true && (
                        <CheckCircle role="img" aria-label="Verified" size={15} weight="fill" className="ml-1 inline-block align-text-bottom text-[var(--accent)]" />
                      )}
                    </span>
                  </div>
                </td>
                <td role="cell">{row.fullName ?? ""}</td>
                {hasFollowersCount && <td role="cell" className="tabular-nums">{row.followersCount ?? ""}</td>}
                {hasProfileUrl && <td role="cell" className={`${styles.url} text-[var(--muted)]`}>{row.profileUrl ?? ""}</td>}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}
