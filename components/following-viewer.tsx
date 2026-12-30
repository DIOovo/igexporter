"use client";

import { useFreeExportEnabled } from "@/components/free-export-provider";

import { ArrowRight, CheckCircle, DownloadSimple, SpinnerGap, WarningCircle } from "@phosphor-icons/react";
import { trackPvuv, refreshAnalyticsIdentity } from "@/lib/pvuv/client";
import Image from "next/image";
import Link from "next/link";
import { FormEvent, useEffect, useRef, useState } from "react";

import exportMotion from "@/components/export-motion.module.css";
import { PricingCheckoutButton } from "@/components/pricing-checkout-button";
import { FollowingListComparison } from "@/components/following-list-comparison";
import { InstagramExampleAccounts } from "@/components/instagram-example-accounts";
import { LiveDataUnavailableNotice } from "@/components/live-data-unavailable-notice";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { isLiveDataUnavailable } from "@/lib/client/live-data-unavailable";
import { formatCredits, rowsToExportCredits } from "@/lib/credits";
import type { FollowingViewerPublicResult } from "@/lib/following-viewer/types";
import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { isProPlan } from "@/lib/pricing";
import { TURNSTILE_FOLLOWING_VIEWER_ACTION } from "@/lib/security/turnstile-shared";

const verificationCopy = {
  verified: "Verification complete. You can check the public profile.",
  expired: "Verification expired. Complete the refreshed challenge.",
  error: "Verification could not load. Refresh the page and try again.",
  ready: "Complete the verification to check this public profile.",
  loading: "Loading bot protection...",
} as const;

function event(name: string, properties?: Record<string, string | number | boolean>) {
  if (name !== "following_viewer_csv_download") trackPvuv(name, properties);
}

function errorMessage(code?: string) {
  if (code === "PRIVATE_ACCOUNT") return "This following list isn't publicly available. Following Viewer only supports public Instagram accounts.";
  if (code === "ALLOWANCE_EXHAUSTED") return "No Export Credits remain. Choose a plan to continue.";
  if (code === "BOT_VERIFICATION_REQUIRED" || code === "BOT_VERIFICATION_FAILED") return "Complete a new verification and try again.";
  if (code === "ACCOUNT_NOT_FOUND" || code === "INVALID_USERNAME") return "Enter a valid public Instagram username.";
  if (code === "EXPORT_JOB_BUSY") return "Today’s list is being updated. Wait a moment and try again.";
  return "The list is temporarily unavailable. Please try again.";
}

export function FollowingViewer() {
  const [input, setInput] = useState("");
  const [handle, setHandle] = useState("");
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [token, setToken] = useState<string | null>(null);
  const [result, setResult] = useState<FollowingViewerPublicResult | null>(null);
  const [rows, setRows] = useState<FollowingViewerPublicResult["rows"]>([]);
  const [phase, setPhase] = useState<"idle" | "checking" | "ready" | "loading" | "shown" | "error">("idle");
  const [message, setMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const inFlight = useRef(false);

  useEffect(() => {
    fetch("/api/turnstile/config", { cache: "no-store" })
      .then(async (response) => {
        const payload = await response.json() as { siteKey?: unknown };
        if (!response.ok || typeof payload.siteKey !== "string") throw new Error();
        setSiteKey(payload.siteKey);
      })
      .catch(() => setMessage("Verification is not configured yet."));
  }, []);

  function changeInput(value: string) {
    setInput(value);
    setHandle("");
    setResult(null);
    setRows([]);
    setToken(null);
    setPhase("idle");
    setMessage(null);
    setErrorCode(null);
  }

  async function checkProfile(submitEvent: FormEvent) {
    submitEvent.preventDefault();
    if (inFlight.current || !token) return;
    let normalized: string;
    try { normalized = normalizeInstagramHandle(input); } catch { setMessage("Enter a valid Instagram username."); return; }
    inFlight.current = true;
    setPhase("checking");
    setMessage(null);
    setErrorCode(null);
    event("following_viewer_profile_check");
    try {
      const response = await fetch("/api/instagram/following-viewer/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle: normalized, turnstileToken: token }),
      });
      const payload = await response.json() as FollowingViewerPublicResult & { error?: { code?: string } };
      if (!response.ok) throw new Error(payload.error?.code ?? "FAILED");
      setInput(normalized);
      setHandle(normalized);
      setResult(payload);
      setRows([]);
      setPhase("ready");
      setToken(null);
      if (payload.cacheHit) event("following_viewer_cache_hit");
    } catch (error) {
      const code = error instanceof Error ? error.message : undefined;
      setErrorCode(code ?? null);
      setMessage(errorMessage(code));
      setPhase("error");
    } finally { inFlight.current = false; }
  }

  async function startList() {
    if (inFlight.current || !handle) return;
    inFlight.current = true;
    setPhase("loading");
    setMessage(null);
    setErrorCode(null);
    event("following_viewer_start");
    try {
      const response = await fetch("/api/instagram/following-viewer/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle }),
      });
      const payload = await response.json() as FollowingViewerPublicResult & { error?: { code?: string } };
      if (!response.ok) throw new Error(payload.error?.code ?? "FAILED");
      setResult(payload);
      setRows(payload.rows);
      setPhase("shown");
      refreshAnalyticsIdentity();
      event("following_viewer_success", { rows: payload.rowsUnlocked });
      event("following_viewer_rows_unlocked", { row_count: Math.max(0, payload.rowsUnlocked - (result?.rowsUnlocked ?? 0)) });
      if (payload.providerComplete) event("following_viewer_full_completion", { rows: payload.rowsUnlocked });
    } catch (error) {
      const code = error instanceof Error ? error.message : undefined;
      setErrorCode(code ?? null);
      setMessage(errorMessage(code));
      setPhase("error");
      event("following_viewer_error");
    } finally { inFlight.current = false; }
  }

  async function loadMore() {
    if (!result || inFlight.current) return;
    if (result.nextOffset === null) return startList();
    inFlight.current = true;
    setPhase("loading");
    setMessage(null);
    setErrorCode(null);
    try {
      const response = await fetch(`/api/instagram/following-viewer?handle=${encodeURIComponent(handle)}&offset=${result.nextOffset}&limit=50`, { cache: "no-store" });
      const payload = await response.json() as FollowingViewerPublicResult & { error?: { code?: string } };
      if (!response.ok) throw new Error(payload.error?.code ?? "FAILED");
      setRows((current) => [...current, ...payload.rows]);
      setResult(payload);
      setPhase("shown");
    } catch (error) {
      const code = error instanceof Error ? error.message : undefined;
      setErrorCode(code ?? null);
      setMessage(errorMessage(code));
      setPhase("error");
    } finally { inFlight.current = false; }
  }

  return (
    <div className={`${exportMotion.toolCard} w-full min-w-0 border border-[var(--line)] bg-[var(--surface)] p-4 text-left sm:p-6`}>
      <form onSubmit={checkProfile}>
        <label htmlFor="following-handle" className="text-sm font-semibold">Instagram username</label>
        <div className="mt-2 flex flex-col gap-3 sm:flex-row">
          <div className="flex min-h-14 min-w-0 flex-1 items-center rounded-2xl border border-[var(--input-line)] bg-[var(--input-surface)] px-4 focus-within:border-[var(--accent)]">
            <span aria-hidden className="text-[var(--input-muted)]">@</span>
            <input id="following-handle" value={input} onChange={(e) => changeInput(e.target.value)} placeholder="Enter an Instagram username" autoComplete="off" className="min-w-0 flex-1 scroll-mt-28 bg-transparent px-2 py-3 text-base outline-none placeholder:text-[var(--placeholder)]" />
          </div>
          <button type="submit" disabled={!token || phase === "checking"} className="focus-ring inline-flex min-h-14 items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] px-6 font-semibold text-white transition hover:bg-[var(--accent-strong)] disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#101512]">
            {phase === "checking" ? <SpinnerGap aria-hidden className="animate-spin" /> : <ArrowRight aria-hidden />}
            View Following
          </button>
        </div>
        <div className="mt-3">
          <InstagramExampleAccounts onPick={changeInput} disabled={phase === "checking" || phase === "loading"} />
        </div>
        <div className="mt-4">
          {siteKey ? <TurnstileWidget siteKey={siteKey} action={TURNSTILE_FOLLOWING_VIEWER_ACTION} copy={verificationCopy} onTokenChange={setToken} /> : <p className="text-sm text-[var(--muted)]">Preparing verification...</p>}
        </div>
      </form>
      <p className="mt-4 text-center text-xs font-medium text-[var(--muted)]">No login needed · No password · Nothing to install</p>

      {message && isLiveDataUnavailable(errorCode)
        ? <LiveDataUnavailableNotice />
        : message
          ? <p role="alert" className="mt-4 flex gap-2 rounded-xl bg-[var(--danger-soft)] p-3 text-sm text-[var(--danger)]"><WarningCircle aria-hidden className="mt-0.5 shrink-0" />{message}</p>
          : null}

      {result && (
        <div className="mt-6 border-t border-[var(--line)] pt-6">
          <div className="flex items-center gap-3">
            {result.profile.avatarUrl && <Image unoptimized src={result.profile.avatarUrl} alt="" width={48} height={48} className="h-12 w-12 rounded-full object-cover" />}
            <div className="min-w-0"><p className="truncate font-semibold">@{result.profile.username}</p><p className="text-sm text-[var(--muted)]">Following <span className="font-semibold text-[var(--text)]">{result.profile.followingCount.toLocaleString()}</span></p><p className="text-sm text-[var(--muted)]">Available allowance · {formatCredits(rowsToExportCredits(result.rowsUnlocked + result.remainingRows))} Export Credits ({(result.rowsUnlocked + result.remainingRows).toLocaleString()} rows)</p></div>
          </div>
          {phase === "ready" && <button type="button" onClick={startList} className="focus-ring mt-5 inline-flex w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-6 py-3 font-semibold text-white dark:text-[#101512]"><CheckCircle aria-hidden />View Following List</button>}
        </div>
      )}

      {rows.length > 0 && (
        <div className="mt-6">
          <div className="flex flex-wrap items-end justify-between gap-3"><div><h2 className="text-lg font-semibold">Instagram Following List</h2><p className="text-sm text-[var(--muted)]">Showing {result?.rowsUnlocked.toLocaleString()} of {result?.profile.followingCount.toLocaleString()} · Updated today</p></div>{result?.csvAvailable && <a href={`/api/instagram/following-viewer/csv?handle=${encodeURIComponent(handle)}`} onClick={() => event("following_viewer_csv_download", { rows: result.rowsUnlocked })} className="focus-ring inline-flex items-center gap-2 rounded-lg border border-[var(--line)] px-4 py-2 text-sm font-semibold"><DownloadSimple aria-hidden />Download CSV</a>}</div>
          <div className="mt-4 overflow-hidden rounded-xl border border-[var(--line)]">
            <ul className="divide-y divide-[var(--line)]">
              {rows.map((row) => <li key={row.username} className="flex items-center justify-between gap-4 px-4 py-3"><div className="min-w-0"><p className="truncate font-medium">@{row.username}</p>{row.fullName && <p className="truncate text-sm text-[var(--muted)]">{row.fullName}</p>}</div><a href={row.profileUrl} target="_blank" rel="noreferrer" className="focus-ring shrink-0 text-sm font-semibold text-[var(--accent)]">Open profile</a></li>)}
            </ul>
          </div>
          {result?.canLoadMore && <button type="button" onClick={loadMore} disabled={phase === "loading"} className="focus-ring mt-4 inline-flex w-full items-center justify-center gap-2 rounded-xl border border-[var(--line)] px-5 py-3 font-semibold disabled:opacity-50">{phase === "loading" && <SpinnerGap aria-hidden className="animate-spin" />}Load more</button>}
          {!result?.csvAvailable && <div className="mt-5 rounded-xl border border-[var(--line)] bg-[var(--surface-strong)] p-4"><p className="font-semibold">View more with Pro</p><p className="mt-1 text-sm text-[var(--muted)]">Pro includes 2,500 Export Credits per month (25,000 rows) and repeat views.</p><div className="mt-4" onClickCapture={() => event("following_viewer_upgrade_click", { plan: "pro_49" })}><PricingCheckoutButton plan="pro_49" label="Upgrade to Pro — $49/month" emphasized /></div></div>}
        </div>
      )}
      {result && phase === "shown" && rows.length === 0 && <div className="mt-6 rounded-xl border border-[var(--line)] p-4 text-sm text-[var(--muted)]">No following rows are available with your current Export Credits.</div>}
      <p className="mt-5 text-center text-xs leading-5 text-[var(--muted)]">Public profiles only. No Instagram login required.</p>
      <FollowingListComparison visibleUsernames={rows.map(({ username }) => username)} />
    </div>
  );
}

export function FollowingViewerFinalCta() {
  const freeExportEnabled = useFreeExportEnabled();
  const [pro, setPro] = useState(false);
  useEffect(() => {
    fetch("/api/billing/status", { cache: "no-store" })
      .then((response) => response.ok ? response.json() : null)
      .then((payload: { plan?: unknown } | null) => setPro(isProPlan(payload?.plan)))
      .catch(() => undefined);
  }, []);
  return <div><div className="flex flex-col justify-center gap-3 sm:flex-row">{pro ? <><a href="#following-viewer-tool" className="focus-ring inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--accent)] px-6 font-semibold text-white dark:text-[#101512]">View another public account</a><a href="#following-viewer-tool" className="focus-ring inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl border border-[var(--line)] bg-[var(--surface)] px-6 font-semibold">Download CSV</a></> : <><Link href="/pricing#export-pricing" onClick={() => event("following_viewer_upgrade_click", { plan: "pro_49" })} className="focus-ring inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl bg-[var(--accent)] px-6 font-semibold text-white dark:text-[#101512]">Upgrade to Pro — $49/month</Link><a href={freeExportEnabled ? "#following-viewer-tool" : "/pricing#export-pricing"} className="focus-ring inline-flex h-12 items-center justify-center whitespace-nowrap rounded-xl border border-[var(--line)] bg-[var(--surface)] px-6 font-semibold">{freeExportEnabled ? "Try it free" : "View Pricing"}</a></>}</div></div>;
}

export function FollowingViewerUpgradeButton() {
  return <div onClickCapture={() => event("following_viewer_upgrade_click", { plan: "pro_49" })}><PricingCheckoutButton plan="pro_49" label="Upgrade to Pro — $49/month" emphasized /></div>;
}
