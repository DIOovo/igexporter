"use client";
import { FileCsv, UserCircle } from "@phosphor-icons/react";
import { useEffect, useRef, useState } from "react";
import exportMotion from "@/components/export-motion.module.css";
import styles from "@/components/export-preview.module.css";
import type { InstagramFollower } from "@/types/instagram";
import { trackPreviewViewed } from "@/lib/export-funnel";
import { FOLLOWER_VIEWER_PAGE_SIZE } from "@/lib/export-jobs/constants";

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

interface RowPage {
  offset: number;
  rows: InstagramFollower[];
  totalRows: number;
  nextOffset: number | null;
}

export function ExportPreview({ downloadUrl, browse = false }: { downloadUrl: string; browse?: boolean }) {
  const [offset, setOffset] = useState(0);
  const [loadedPage, setLoadedPage] = useState<RowPage>();
  const [errorOffset, setErrorOffset] = useState<number>();
  const [attempt, setAttempt] = useState(0);
  const container = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const controller = new AbortController();
    const previewUrl = downloadUrl.replace(/\/download$/, "/preview");
    const url = browse ? `${previewUrl}?offset=${offset}` : previewUrl;

    void (async () => {
      try {
        const response = await fetch(url, { cache: "no-store", signal: controller.signal });
        if (!response.ok) throw new Error("Follower rows unavailable");
        const data = await response.json();
        if (controller.signal.aborted) return;
        if (!Array.isArray(data.rows)) throw new Error("Invalid follower rows");
        setLoadedPage({
          offset,
          rows: data.rows.slice(0, browse ? FOLLOWER_VIEWER_PAGE_SIZE : 10),
          totalRows: Number.isSafeInteger(data.totalRows) ? data.totalRows : data.rows.length,
          nextOffset: Number.isSafeInteger(data.nextOffset) && data.nextOffset > offset ? data.nextOffset : null,
        });
        setErrorOffset(undefined);
      } catch {
        if (!controller.signal.aborted) setErrorOffset(offset);
      }
    })();
    return () => controller.abort();
  }, [attempt, browse, downloadUrl, offset]);

  const hasRows = Boolean(loadedPage?.rows.length);

  useEffect(() => {
    if (!hasRows || !container.current) return;
    const observer = new IntersectionObserver((entries) => {
      if (entries.some((entry) => entry.isIntersecting)) {
        trackPreviewViewed(downloadUrl);
      }
    });
    observer.observe(container.current);
    return () => observer.disconnect();
  }, [downloadUrl, hasRows]);

  if (!browse && !hasRows) return null;

  const loading = loadedPage?.offset !== offset && errorOffset !== offset;
  const nextOffset = loadedPage?.nextOffset ?? null;
  const pageButton = "focus-ring rounded-lg border border-[var(--line)] px-3 py-1.5 font-medium disabled:opacity-50";

  function goTo(next: number) {
    setErrorOffset(undefined);
    if (next === offset) setAttempt((value) => value + 1);
    else setOffset(next);
  }

  return (
    <div ref={container} className={`${exportMotion.preview} mt-5 min-w-0`}>
      <div className="overflow-clip rounded-3xl border border-[var(--line)]">
        <h3 id="export-preview-heading" className={`${styles.toolbar} flex scroll-mt-24 items-center gap-2.5 px-3.5 py-3 font-semibold sm:px-4`}>
          <span className={styles.windowControls} aria-hidden><i /><i /><i /></span>
          <span className={styles.fileLabel}>
            <FileCsv aria-hidden size={15} />
            {browse ? "Instagram Follower List" : "Export Preview"}
          </span>
        </h3>
        {browse && (
          <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-sm">
            <div aria-live="polite" className="text-[var(--muted)]">
              {loading ? "Loading follower rows…" : errorOffset === offset ? (
                <>
                  Follower rows could not be loaded.{" "}
                  <button type="button" className="font-semibold underline" onClick={() => goTo(offset)}>Try again</button>
                </>
              ) : loadedPage?.rows.length ? (
                `${numberFormatter.format(loadedPage.offset + 1)}–${numberFormatter.format(loadedPage.offset + loadedPage.rows.length)} of ${numberFormatter.format(loadedPage.totalRows)} available rows`
              ) : "No follower rows on this page."}
            </div>
            {loadedPage && (
              <nav aria-label="Follower list pagination" className="flex gap-2">
                <button type="button" disabled={loading || loadedPage.offset === 0} className={pageButton}
                  onClick={() => goTo(Math.max(0, loadedPage.offset - FOLLOWER_VIEWER_PAGE_SIZE))}>Previous</button>
                <button type="button" disabled={loading || nextOffset === null} className={pageButton}
                  onClick={() => { if (nextOffset !== null) goTo(nextOffset); }}>Next</button>
              </nav>
            )}
          </div>
        )}
        {hasRows && loadedPage && (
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
            {loadedPage.rows.map((row) => {
              const canOpenProfile = browse && row.profileUrl === `https://www.instagram.com/${encodeURIComponent(row.username)}/`;
              const cells = [
                <span key="name" className="font-medium">{row.username}</span>,
                row.fullName ?? "—",
                row.followersCount === undefined ? "—" : numberFormatter.format(row.followersCount),
                canOpenProfile ? (
                  <a key="profile" href={row.profileUrl} target="_blank" rel="noreferrer" className="focus-ring rounded-sm text-[var(--accent-strong)] underline underline-offset-2">
                    {row.profileUrl}
                  </a>
                ) : row.profileUrl ?? "—",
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
        )}
      </div>
    </div>
  );
}
