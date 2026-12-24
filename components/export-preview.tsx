"use client";
import { FileCsv, UserCircle } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import exportMotion from "@/components/export-motion.module.css";
import styles from "@/components/export-preview.module.css";
import type { InstagramFollower } from "@/types/instagram";
import { trackPreviewViewed } from "@/lib/export-funnel";

const columns = [
  "Username",
  "Full Name",
  "Followers Count",
  "Profile URL",
  "Avatar URL",
  "Verified",
  "Instagram User ID",
  "Private Account",
] as const;

const numberFormatter = new Intl.NumberFormat("en-US");

function booleanLabel(value: boolean | undefined) {
  if (value === undefined) return "—";
  return <span className={styles.flag} data-positive={value}>{value ? "Yes" : "No"}</span>;
}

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

  return (
    <div ref={container} className={`${exportMotion.preview} mt-5 min-w-0`}>
      <div className="overflow-clip rounded-3xl border border-[var(--line)]">
        <h3 id="export-preview-heading" className={`${styles.toolbar} flex scroll-mt-24 items-center gap-2.5 px-3.5 py-3 font-semibold sm:px-4`}>
          <span className={styles.windowControls} aria-hidden><i /><i /><i /></span>
          <span className={styles.fileLabel}>
            <FileCsv aria-hidden size={15} />
            Export Preview
          </span>
        </h3>
        <table
          role="table"
          aria-labelledby="export-preview-heading"
          className={`${styles.table} w-full table-fixed border-separate border-spacing-0 text-left text-sm`}
        >
          <thead role="rowgroup" className="text-xs font-semibold">
            <tr role="row">
              {columns.map((label) => <th key={label} role="columnheader" scope="col">{label}</th>)}
            </tr>
          </thead>
          <tbody role="rowgroup">
            {rows.map((row) => {
              const cells = [
                <span key="name" className="font-medium">{row.username}</span>,
                row.fullName ?? "—",
                row.followersCount === undefined ? "—" : numberFormatter.format(row.followersCount),
                row.profileUrl ?? "—",
                row.avatarUrl?.startsWith("https://") ? (
                  <a
                    key="avatar"
                    href={row.avatarUrl}
                    target="_blank"
                    rel="noreferrer"
                    aria-label={`${row.username} avatar URL`}
                    title={row.avatarUrl}
                    className="focus-ring inline-flex rounded-full"
                  >
                    <PreviewAvatar avatarUrl={row.avatarUrl} />
                  </a>
                ) : row.avatarUrl ?? "—",
                booleanLabel(row.verified),
                row.instagramUserId ?? "—",
                booleanLabel(row.isPrivate),
              ];

              return (
                <tr key={row.username} role="row">
                  {columns.map((label, index) => (
                    <td key={label} role="cell">
                      <span className={styles.mobileLabel} aria-hidden>{label}</span>
                      {cells[index]}
                    </td>
                  ))}
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </div>
  );
}
