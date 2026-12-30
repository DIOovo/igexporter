"use client";

import {
  ArrowClockwise,
  CheckCircle,
  DownloadSimple,
  InstagramLogo,
  SpinnerGap,
  UserMinus,
  WarningCircle,
} from "@phosphor-icons/react";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import exportMotion from "@/components/export-motion.module.css";
import { InstagramExampleAccounts } from "@/components/instagram-example-accounts";
import { LiveDataUnavailableNotice } from "@/components/live-data-unavailable-notice";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { WeeklyTrackingSettings } from "@/components/weekly-tracking-settings";
import { capacityToTrackingCredits, formatCredits } from "@/lib/credits";
import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { TURNSTILE_UNFOLLOWER_TRACKER_ACTION } from "@/lib/security/turnstile-shared";
import type { PublicUnfollowerSnapshot } from "@/lib/unfollower-tracker/types";
import type { TrackingStatus } from "@/lib/tracking/types";

type Phase = "idle" | "starting" | "running" | "ready" | "error";
const STORAGE_KEY = "igexporter:unfollower-snapshot";

function isPublicSnapshot(value: unknown): value is PublicUnfollowerSnapshot {
  if (typeof value !== "object" || value === null) return false;
  const record = value as Record<string, unknown>;
  return typeof record.id === "string" && typeof record.state === "string" && typeof record.handle === "string";
}

async function readError(response: Response): Promise<{ code: string; message: string }> {
  try {
    const payload = await response.json() as { error?: { code?: unknown; message?: unknown } };
    return {
      code: typeof payload.error?.code === "string" ? payload.error.code : "EXPORT_FAILED",
      message: typeof payload.error?.message === "string" ? payload.error.message : "The request could not be completed.",
    };
  } catch {
    return { code: "EXPORT_FAILED", message: "The request could not be completed." };
  }
}

function formatDate(value: string | null): string {
  if (!value) return "—";
  return new Intl.DateTimeFormat("en-US", { dateStyle: "medium", timeStyle: "short" }).format(new Date(value));
}

async function fetchTrackingStatus(): Promise<TrackingStatus | null> {
  try {
    const response = await fetch("/api/tracking/status", { cache: "no-store" });
    return response.ok ? await response.json() as TrackingStatus : null;
  } catch {
    return null;
  }
}

export function UnfollowerTracker({ weeklyTrackingEnabled = false }: { weeklyTrackingEnabled?: boolean } = {}) {
  const [input, setInput] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<PublicUnfollowerSnapshot | null>(null);
  const [privateHandle, setPrivateHandle] = useState<string | null>(null);
  const [error, setError] = useState<{ code: string; message: string } | null>(null);
  const [siteKey, setSiteKey] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [trackingStatus, setTrackingStatus] = useState<TrackingStatus | null>(null);
  const stoppedRef = useRef(false);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/turnstile/config", { cache: "no-store", signal: controller.signal })
      .then(async (response): Promise<unknown> => response.ok ? response.json() : null)
      .then((payload) => {
        if (
          !controller.signal.aborted
          && typeof payload === "object"
          && payload !== null
          && "siteKey" in payload
          && typeof payload.siteKey === "string"
        ) setSiteKey(payload.siteKey);
      })
      .catch(() => undefined);
    return () => controller.abort();
  }, []);

  const refreshTrackingStatus = useCallback(async () => {
    const status = await fetchTrackingStatus();
    if (status) setTrackingStatus(status);
  }, []);

  useEffect(() => {
    let active = true;
    void fetchTrackingStatus().then((status) => {
      if (active && status) setTrackingStatus(status);
    });
    return () => { active = false; };
  }, []);

  const refresh = useCallback(async (snapshotId: string): Promise<PublicUnfollowerSnapshot | null> => {
    const response = await fetch(`/api/unfollower-tracker/jobs/${encodeURIComponent(snapshotId)}`, { cache: "no-store" });
    if (!response.ok) return null;
    const payload: unknown = await response.json();
    return isPublicSnapshot(payload) ? payload : null;
  }, []);

  useEffect(() => {
    try {
      const linked = new URLSearchParams(window.location.search).get("snapshot");
      const saved = linked || window.localStorage.getItem(STORAGE_KEY);
      if (!saved) return;
      void refresh(saved).then((snapshot) => {
        if (!snapshot) {
          if (!linked) window.localStorage.removeItem(STORAGE_KEY);
          return;
        }
        setResult(snapshot);
        setInput(snapshot.handle);
        setPhase(snapshot.status === "ready" || snapshot.status === "running" ? "running" : "ready");
      }).catch(() => undefined);
    } catch { /* local storage is optional */ }
  }, [refresh]);

  const continueUntilTerminal = useCallback(async (initial: PublicUnfollowerSnapshot) => {
    let current = initial;
    setPhase("running");
    while (!stoppedRef.current && (current.status === "ready" || current.status === "running")) {
      if (!current.canContinue) {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        const server = await refresh(current.id);
        if (!server) throw new Error("EXPORT_FAILED:The snapshot status could not be refreshed.");
        current = server;
        setResult(server);
        continue;
      }
      const response = await fetch(`/api/unfollower-tracker/jobs/${encodeURIComponent(current.id)}/continue`, { method: "POST" });
      if (response.status === 409) {
        await new Promise((resolve) => setTimeout(resolve, 3_000));
        const server = await refresh(current.id);
        if (server) { current = server; setResult(server); }
        continue;
      }
      if (!response.ok) {
        const requestError = await readError(response);
        throw new Error(`${requestError.code}:${requestError.message}`);
      }
      const payload: unknown = await response.json();
      if (!isPublicSnapshot(payload)) throw new Error("EXPORT_FAILED:The snapshot response was invalid.");
      current = payload;
      setResult(payload);
      if (current.status === "ready" || current.status === "running") {
        await new Promise((resolve) => setTimeout(resolve, 1_200));
      }
    }
    setPhase("ready");
  }, [refresh]);

  useEffect(() => {
    stoppedRef.current = false;
    let timer: number | undefined;
    if (result && (result.status === "ready" || result.status === "running")) {
      timer = window.setTimeout(() => {
        void continueUntilTerminal(result).catch((cause) => {
          const text = cause instanceof Error ? cause.message : "EXPORT_FAILED:The snapshot could not be completed.";
          const separator = text.indexOf(":");
          setError({ code: separator > 0 ? text.slice(0, separator) : "EXPORT_FAILED", message: separator > 0 ? text.slice(separator + 1) : text });
          setPhase("error");
        });
      }, 0);
    }
    return () => {
      stoppedRef.current = true;
      if (timer !== undefined) window.clearTimeout(timer);
    };
  // Continue only when a restored/new snapshot id changes.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [result?.id]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!turnstileToken || phase === "starting" || phase === "running") return;
    setError(null);
    setPrivateHandle(null);
    setPhase("starting");
    const token = turnstileToken;
    setTurnstileToken(null);
    setTurnstileReset((value) => value + 1);
    try {
      const handle = normalizeInstagramHandle(input);
      const response = await fetch("/api/unfollower-tracker/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle, turnstileToken: token }),
      });
      const payload: unknown = await response.json();
      if (!response.ok) throw await readError(new Response(JSON.stringify(payload), { status: response.status }));
      if (typeof payload === "object" && payload !== null && (payload as { state?: unknown }).state === "PRIVATE") {
        setPrivateHandle(typeof (payload as { handle?: unknown }).handle === "string" ? (payload as { handle: string }).handle : handle);
        setPhase("ready");
        return;
      }
      if (!isPublicSnapshot(payload)) throw { code: "EXPORT_FAILED", message: "The snapshot response was invalid." };
      setResult(payload);
      void refreshTrackingStatus();
      try { window.localStorage.setItem(STORAGE_KEY, payload.id); } catch { /* optional */ }
      setPhase(payload.status === "ready" || payload.status === "running" ? "running" : "ready");
    } catch (cause) {
      const requestError = typeof cause === "object" && cause !== null && "code" in cause
        ? cause as { code: string; message: string }
        : { code: "EXPORT_FAILED", message: cause instanceof Error ? cause.message : "The request could not be completed." };
      setError(requestError);
      setPhase("error");
    }
  }

  const busy = phase === "starting" || phase === "running";

  async function stopTracking() {
    if (!result || busy) return;
    const response = await fetch("/api/tracking/targets/stop", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ handle: result.handle }),
    });
    if (!response.ok) {
      setError(await readError(response));
      return;
    }
    try { window.localStorage.removeItem(STORAGE_KEY); } catch { /* optional */ }
    setResult(null);
    setInput("");
    setPhase("idle");
    await refreshTrackingStatus();
  }
  return (
    <div className="w-full">
      <form onSubmit={submit} className={`${exportMotion.toolCard} border border-[var(--line)] bg-[var(--surface)] p-4 text-left sm:p-6`}>
        <label htmlFor="unfollower-handle" className="sr-only">Instagram username</label>
        <div className="flex flex-col gap-3 sm:flex-row">
          <div className="relative min-w-0 flex-1">
            <InstagramLogo aria-hidden size={21} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--input-muted)]" />
            <input id="unfollower-handle" value={input} onChange={(event) => setInput(event.target.value)} placeholder="Enter an Instagram username" className="focus-ring h-14 w-full scroll-mt-28 rounded-2xl border border-[var(--input-line)] bg-[var(--input-surface)] pl-12 pr-4 text-base placeholder:text-[var(--placeholder)]" />
          </div>
          <button disabled={busy || !turnstileToken} className="focus-ring inline-flex h-14 items-center justify-center gap-2 rounded-2xl bg-[var(--accent)] px-6 font-semibold text-white disabled:cursor-not-allowed disabled:opacity-50 dark:text-[#101512]">
            {busy ? <SpinnerGap aria-hidden className="animate-spin" /> : <UserMinus aria-hidden />}
            {busy ? "Creating snapshot…" : "Track Unfollowers"}
          </button>
        </div>
        <div className="mt-3">
          <InstagramExampleAccounts onPick={setInput} disabled={busy} />
        </div>
        <p className="mt-3 text-sm text-[var(--muted)]">Supports @username, username, and instagram.com/username</p>
        <div className="mt-5">
          {siteKey ? (
            <TurnstileWidget key={turnstileReset} siteKey={siteKey} action={TURNSTILE_UNFOLLOWER_TRACKER_ACTION} onTokenChange={setTurnstileToken} copy={{ verified: "Verification complete. You can start the follower snapshot.", ready: "Complete verification to start a live follower snapshot." }} />
          ) : <p className="text-sm text-[var(--muted)]">Preparing bot protection…</p>}
        </div>
      </form>

      {error?.code === "UPSTREAM_UNAVAILABLE" ? <div className="mt-5"><LiveDataUnavailableNotice /></div> : error?.code === "SNAPSHOT_TOO_LARGE" ? (
        <div role="alert" className="mt-5 rounded-2xl border border-amber-300/50 bg-amber-50 p-5 text-left dark:bg-amber-950/20"><p className="font-semibold">This profile is currently too large for identity-level unfollower tracking.</p><p className="mt-2 text-sm leading-6 text-[var(--muted)]">You can still use Follower Tracker to monitor follower-count changes.</p><a href="/follower-tracker" className="mt-3 inline-flex text-sm font-semibold text-[var(--accent)]">Open Follower Tracker</a></div>
      ) : error ? (
        <div role="alert" className="mt-5 flex gap-3 rounded-2xl border border-[var(--danger)]/20 bg-[var(--danger-soft)] p-5 text-left text-[var(--danger)]"><WarningCircle aria-hidden size={24} className="shrink-0" /><div><p className="font-semibold">Snapshot unavailable</p><p className="mt-1 text-sm leading-6">{error.message}</p></div></div>
      ) : null}

      {privateHandle && (
        <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-left"><p className="font-semibold">Private accounts aren&apos;t supported.</p><p className="mt-2 text-sm leading-6 text-[var(--muted)]">@{privateHandle}&apos;s follower list is not publicly available, so no follower traversal was started.</p></div>
      )}

      {trackingStatus && trackingStatus.capacityLimit > 0 && (
        <p className="mt-4 text-sm tabular-nums text-[var(--muted)]">
          Tracking Credits: {formatCredits(capacityToTrackingCredits(trackingStatus.capacityUsed))} of {formatCredits(capacityToTrackingCredits(trackingStatus.capacityLimit))} occupied ({trackingStatus.capacityUsed.toLocaleString()} of {trackingStatus.capacityLimit.toLocaleString()} monitored followers)
        </p>
      )}

      {trackingStatus?.capacityOverage && (
        <div className="mt-5 rounded-2xl border border-amber-300/50 bg-amber-50 p-5 text-left dark:bg-amber-950/20">
          <p className="font-semibold">Your tracked profiles have grown beyond your current monitoring capacity.</p>
          <p className="mt-2 text-sm text-[var(--muted)]">Upgrade your Tracking plan to add more profiles. Existing history remains available.</p>
        </div>
      )}

      {result && <SnapshotResult result={result} busy={busy} />}
      {weeklyTrackingEnabled && result?.state === "ACCESS_REQUIRED" && (
        <p className="mt-3 text-sm text-[var(--muted)]">
          Already purchased?{" "}
          <a href="#tracking-restore-access" className="focus-ring text-[var(--accent)] underline">Restore access</a>
        </p>
      )}
      {weeklyTrackingEnabled && (
        <WeeklyTrackingSettings snapshotId={
          result?.status === "complete" && result.state !== "ACCESS_REQUIRED" && trackingStatus?.capacityLimit
            ? result.id : undefined
        } />
      )}
      {result && !busy && (
        <button type="button" onClick={stopTracking} className="focus-ring mt-4 rounded-lg border border-[var(--line)] px-5 py-2.5 text-sm font-semibold text-[var(--muted)] hover:text-[var(--text)]">
          Stop tracking @{result.handle} across both tools
        </button>
      )}
    </div>
  );
}

function SnapshotResult({ result, busy }: { result: PublicUnfollowerSnapshot; busy: boolean }) {
  if (result.state === "INCOMPLETE") {
    return <div className="mt-5 rounded-2xl border border-amber-300/50 bg-amber-50 p-6 text-left dark:bg-amber-950/20"><p className="font-semibold">Follower list unavailable</p><p className="mt-2 text-sm leading-6 text-[var(--muted)]">Instagram may limit follower-list visibility for some profiles. We couldn&apos;t verify a complete follower snapshot for this check, so no unfollower list was generated.</p></div>;
  }
  if (result.state === "FAILED") {
    return <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-left"><p className="font-semibold">Follower snapshot could not be completed</p><p className="mt-2 text-sm text-[var(--muted)]">Your previous complete snapshot remains unchanged. Please try again later.</p></div>;
  }
  if (result.state === "BASELINE_CREATING" || result.state === "CHECKING" || busy) {
    return <div aria-live="polite" className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-left"><div className="flex items-center gap-3"><SpinnerGap aria-hidden className="animate-spin text-[var(--accent)]" size={24} /><p className="font-semibold">{result.state === "CHECKING" ? "Comparing a new follower snapshot…" : "Creating your first follower snapshot…"}</p></div><p className="mt-3 text-sm text-[var(--muted)]">The resumable follower-list check is still in progress.</p></div>;
  }
  if (result.state === "ACCESS_REQUIRED") {
    return <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-left"><p className="font-semibold">Complete comparison available</p><p className="mt-2 text-sm leading-6 text-[var(--muted)]">An active paid Tracking plan is required before full unfollower identities or CSV access can be shown.</p><a href="/pricing#tracking-pricing" className="mt-3 inline-flex text-sm font-semibold text-[var(--accent)]">View Tracking plans</a></div>;
  }
  if (result.state === "BASELINE_READY" || result.state === "TOO_SOON") {
    return <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 text-left"><div className="flex items-center gap-3"><CheckCircle aria-hidden weight="fill" className="text-[var(--accent)]" size={24} /><p className="font-semibold">Baseline created</p></div><p className="mt-3 text-sm leading-6 text-[var(--muted)]">This is your starting point. Unfollowers can only be detected after a later complete follower snapshot is compared with this baseline.</p>{result.nextRefreshAt && <p className="mt-3 text-xs text-[var(--muted)]">Next follower-list refresh available {formatDate(result.nextRefreshAt)}.</p>}</div>;
  }
  return (
    <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 text-left sm:p-7">
      <div className="flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div><p className="text-sm font-medium text-[var(--muted)]">@{result.handle}</p><h2 className="mt-1 text-2xl font-semibold">{result.unfollowerCount?.toLocaleString()} accounts unfollowed since your previous snapshot</h2><p className="mt-2 text-sm text-[var(--muted)]">Compared {formatDate(result.previousCapturedAt)} with {formatDate(result.capturedAt)}</p></div>{result.csvAvailable && <a href={`/api/unfollower-tracker/jobs/${encodeURIComponent(result.id)}/download`} className="focus-ring inline-flex items-center justify-center gap-2 rounded-lg border border-[var(--line)] px-5 py-3 text-sm font-semibold"><DownloadSimple aria-hidden />Download CSV</a>}</div>
      {result.unfollowers.length > 0 ? <div className="mt-6 divide-y divide-[var(--line)] border-y border-[var(--line)]">{result.unfollowers.slice(0, 100).map((row) => <div key={row.instagramUserId} className="flex items-center justify-between gap-4 py-4"><div><p className="font-semibold">@{row.username}</p>{row.fullName && <p className="text-sm text-[var(--muted)]">{row.fullName}</p>}</div><span className="text-xs font-medium text-[var(--muted)]">No longer in snapshot</span></div>)}</div> : <div className="mt-6 rounded-xl border border-[var(--line)] bg-[var(--surface-strong)] p-5"><p className="font-semibold">No identities disappeared between these complete snapshots.</p></div>}
      {result.nextRefreshAt && <p className="mt-5 flex items-center gap-2 text-xs text-[var(--muted)]"><ArrowClockwise aria-hidden />Next follower-list refresh available {formatDate(result.nextRefreshAt)}.</p>}
    </div>
  );
}
