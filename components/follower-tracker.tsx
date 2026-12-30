"use client";

import {
  ArrowRight,
  ChartLineUp,
  DownloadSimple,
  InstagramLogo,
  MagnifyingGlass,
  SpinnerGap,
  TrendDown,
  TrendUp,
  UserCircle,
  WarningCircle,
} from "@phosphor-icons/react";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import exportMotion from "@/components/export-motion.module.css";
import { LiveDataUnavailableNotice } from "@/components/live-data-unavailable-notice";
import { isLiveDataUnavailable } from "@/lib/client/live-data-unavailable";
import {
  CHANGE_WINDOWS,
  computeChange,
} from "@/lib/follower-tracker/changes";
import type {
  FollowerSnapshotDto,
  FollowerTrackerHistory,
  FollowerTrackerState,
  TrackedAccountSummaryDto,
} from "@/lib/follower-tracker/types";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import { trackingPlans } from "@/lib/pricing";
import { trackPvuv } from "@/lib/pvuv/client";

type Phase = "idle" | "loading" | "ready" | "error";

const numberFormatter = new Intl.NumberFormat("en-US");
const dateFormatter = new Intl.DateTimeFormat("en-US", {
  month: "short",
  day: "numeric",
  year: "numeric",
});

type TrackerEvent = "follower_tracker_search" | "follower_tracker_snapshot_created"
  | "follower_tracker_csv_export" | "follower_tracker_upgrade_click";

function trackTrackerEvent(
  name: TrackerEvent,
  properties?: Record<string, string | number | boolean>,
) {
  trackPvuv(name, properties);
}

function planLabel(isPro: boolean): "pro" | "free" {
  return isPro ? "pro" : "free";
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFollowerTrackerState(value: unknown): value is FollowerTrackerState {
  if (!isRecord(value)) return false;
  if (typeof value.handle !== "string") return false;
  if (typeof value.isPro !== "boolean") return false;
  if (!isRecord(value.profile) || typeof value.profile.username !== "string") return false;
  if (!Array.isArray(value.snapshots)) return false;
  return true;
}

function isFollowerTrackerHistory(value: unknown): value is FollowerTrackerHistory {
  if (!isRecord(value)) return false;
  return typeof value.handle === "string"
    && typeof value.isPro === "boolean"
    && value.found === true
    && (typeof value.displayName === "string" || value.displayName === null)
    && (typeof value.avatarUrl === "string" || value.avatarUrl === null)
    && typeof value.snapshotCount === "number"
    && Array.isArray(value.snapshots);
}

function isTrackedAccountsResponse(value: unknown): value is { accounts: TrackedAccountSummaryDto[] } {
  if (!isRecord(value) || !Array.isArray(value.accounts)) return false;
  return value.accounts.every((account) => isRecord(account)
    && typeof account.handle === "string"
    && (typeof account.displayName === "string" || account.displayName === null)
    && (typeof account.avatarUrl === "string" || account.avatarUrl === null)
    && typeof account.trackedAt === "string"
    && (typeof account.latestFollowers === "number" || account.latestFollowers === null)
    && (typeof account.lastCheckedAt === "string" || account.lastCheckedAt === null)
    && typeof account.snapshotCount === "number");
}

async function readTrackerError(response: Response): Promise<{
  code?: string;
  message: string;
  upgradeRequired: boolean;
}> {
  try {
    const payload = await response.json() as { error?: { code?: unknown; message?: unknown } };
    const code = typeof payload.error?.code === "string" ? payload.error.code : undefined;
    const message = typeof payload.error?.message === "string"
      ? payload.error.message
      : "The request could not be completed. Please try again.";
    return { code, message, upgradeRequired: code === "UPGRADE_REQUIRED" };
  } catch {
    return { message: "The request could not be completed. Please try again.", upgradeRequired: false };
  }
}

function formatCount(value: number | null): string {
  return value === null ? "—" : numberFormatter.format(value);
}

function formatSigned(value: number): string {
  if (value > 0) return `+${numberFormatter.format(value)}`;
  if (value < 0) return `\u2212${numberFormatter.format(Math.abs(value))}`;
  return "0";
}

function changeValue(snapshots: FollowerSnapshotDto[], durationMs: number): number | null {
  return computeChange(snapshots, durationMs);
}

function ProfileAvatar({
  avatarUrl,
  size = "large",
}: {
  avatarUrl: string | null | undefined;
  size?: "small" | "large";
}) {
  const [failed, setFailed] = useState(false);
  const imageClass = size === "small" ? "size-10" : "size-14";
  const iconSize = size === "small" ? 40 : 56;

  if (!avatarUrl || failed) {
    return (
      <UserCircle
        aria-hidden
        size={iconSize}
        weight="duotone"
        className="shrink-0 text-[var(--muted)]"
      />
    );
  }

  return (
    // Remote Instagram/CDN URLs are intentionally rendered as-is and are not persisted locally.
    // eslint-disable-next-line @next/next/no-img-element
    <img
      src={avatarUrl}
      alt=""
      aria-hidden="true"
      referrerPolicy="no-referrer"
      onError={() => setFailed(true)}
      className={`${imageClass} shrink-0 rounded-full border border-[var(--line)] object-cover`}
    />
  );
}

function GrowthChart({ snapshots }: { snapshots: FollowerSnapshotDto[] }) {
  if (snapshots.length < 2) {
    return (
      <div className="grid min-h-[220px] place-items-center rounded-xl border border-[var(--line)] bg-[var(--surface)] px-6 py-10 text-center text-sm text-[var(--muted)]">
        Record at least two snapshots to see follower growth.
      </div>
    );
  }

  const width = 640;
  const height = 240;
  const paddingX = 16;
  const paddingY = 24;
  const values = snapshots.map((snapshot) => snapshot.followers);
  const min = Math.min(...values);
  const max = Math.max(...values);
  const range = max - min || 1;
  const innerWidth = width - paddingX * 2;
  const innerHeight = height - paddingY * 2;

  const points = snapshots.map((snapshot, index) => {
    const x = paddingX + (index / (snapshots.length - 1)) * innerWidth;
    const y = paddingY + innerHeight - ((snapshot.followers - min) / range) * innerHeight;
    return { x, y, snapshot };
  });

  const polyline = points.map((point) => `${point.x},${point.y}`).join(" ");
  const area = `${paddingX},${height - paddingY} ${polyline} ${points[points.length - 1].x},${height - paddingY}`;

  return (
    <div>
      <svg
        viewBox={`0 0 ${width} ${height}`}
        role="img"
        aria-label="Follower growth chart"
        className="h-auto w-full rounded-xl border border-[var(--line)] bg-[var(--surface)]"
      >
        <polygon points={area} fill="var(--accent-soft)" opacity={0.5} />
        <polyline
          points={polyline}
          fill="none"
          stroke="var(--accent)"
          strokeWidth={3}
          strokeLinecap="round"
          strokeLinejoin="round"
        />
        {points.map((point) => (
          <circle
            key={point.snapshot.createdAt}
            cx={point.x}
            cy={point.y}
            r={4}
            fill="var(--accent)"
          />
        ))}
        <text x={paddingX} y={paddingY - 8} fontSize={14} fill="var(--muted)">
          {numberFormatter.format(max)}
        </text>
        <text x={paddingX} y={height - 6} fontSize={14} fill="var(--muted)">
          {numberFormatter.format(min)}
        </text>
      </svg>
      <div className="mt-2 flex justify-between text-xs text-[var(--muted)]">
        <span>{dateFormatter.format(new Date(points[0].snapshot.createdAt))}</span>
        <span>{dateFormatter.format(new Date(points[points.length - 1].snapshot.createdAt))}</span>
      </div>
    </div>
  );
}

export function FollowerTracker({ bundleEnabled = false }: { bundleEnabled?: boolean } = {}) {
  const [input, setInput] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<FollowerTrackerState | FollowerTrackerHistory | null>(null);
  const [trackedAccounts, setTrackedAccounts] = useState<TrackedAccountSummaryDto[]>([]);
  const [historyLoadingHandle, setHistoryLoadingHandle] = useState<string | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [errorCode, setErrorCode] = useState<string | null>(null);
  const [upgradeRequired, setUpgradeRequired] = useState(false);
  const inFlightRef = useRef(false);

  const fetchTrackedAccounts = useCallback(async (): Promise<TrackedAccountSummaryDto[] | null> => {
    try {
      const response = await fetch("/api/follower-tracker/accounts", { cache: "no-store" });
      if (!response.ok) return null;
      const payload: unknown = await response.json();
      return isTrackedAccountsResponse(payload) ? payload.accounts : null;
    } catch {
      // The list is supplementary and must not block the tracking workflow.
      return null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;
    void fetchTrackedAccounts().then((accounts) => {
      if (!cancelled && accounts) setTrackedAccounts(accounts);
    });
    return () => {
      cancelled = true;
    };
  }, [fetchTrackedAccounts]);

  function resetResult() {
    setResult(null);
    setErrorMessage(null);
    setErrorCode(null);
    setUpgradeRequired(false);
    setPhase("idle");
  }

  function handleInputChange(value: string) {
    setInput(value);
    if (phase !== "idle" || result || errorMessage) {
      resetResult();
    }
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current) return;
    setErrorMessage(null);
    setErrorCode(null);
    setUpgradeRequired(false);
    trackTrackerEvent("follower_tracker_search");

    let handle: string;
    try {
      handle = normalizeInstagramHandle(input);
    } catch (error) {
      const message = error instanceof InvalidInstagramHandleError
        ? error.message
        : "Enter a valid Instagram username.";
      setErrorMessage(message);
      setPhase("error");
      return;
    }

    setInput(handle);
    setPhase("loading");
    inFlightRef.current = true;
    let requestErrorCode: string | undefined;

    try {
      const response = await fetch("/api/follower-tracker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle }),
      });

      if (!response.ok) {
        const error = await readTrackerError(response);
        requestErrorCode = error.code;
        setErrorCode(error.code ?? null);
        setUpgradeRequired(error.upgradeRequired);
        if (!error.upgradeRequired) trackTrackerEvent("follower_tracker_search", { success: false });
        throw new Error(error.message);
      }

      const payload: unknown = await response.json();
      if (!isFollowerTrackerState(payload)) {
        throw new Error("The tracker response was invalid. Please try again.");
      }
      setResult(payload);
      setPhase("ready");
      void fetchTrackedAccounts().then((accounts) => {
        if (accounts) setTrackedAccounts(accounts);
      });
      if (payload.snapshotCreated) {
        trackTrackerEvent("follower_tracker_snapshot_created", {
          plan: planLabel(payload.isPro),
          snapshot_count: payload.snapshots.length,
        });
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Profile lookup failed.");
      if (!isLiveDataUnavailable(requestErrorCode)) setResult(null);
      setPhase("error");
    } finally {
      inFlightRef.current = false;
    }
  }

  async function handleViewHistory(handle: string) {
    if (inFlightRef.current) return;
    inFlightRef.current = true;
    setHistoryLoadingHandle(handle);
    setErrorMessage(null);
    setErrorCode(null);
    setUpgradeRequired(false);

    try {
      const response = await fetch(
        `/api/follower-tracker?handle=${encodeURIComponent(handle)}`,
        { method: "GET", cache: "no-store" },
      );
      if (!response.ok) {
        const error = await readTrackerError(response);
        throw new Error(error.message);
      }
      const payload: unknown = await response.json();
      if (!isFollowerTrackerHistory(payload)) {
        throw new Error("The saved history response was invalid. Please try again.");
      }
      setInput(handle);
      setResult(payload);
      setPhase("ready");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Saved history could not be loaded.");
      setPhase("error");
    } finally {
      setHistoryLoadingHandle(null);
      inFlightRef.current = false;
    }
  }

  function handleExportCsv() {
    if (!result) return;
    trackTrackerEvent("follower_tracker_csv_export", {
      plan: planLabel(result.isPro),
      snapshot_count: result.snapshots.length,
    });
    // This endpoint returns a CSV attachment and requires a browser navigation.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination
    window.location.assign(`/api/follower-tracker/export?handle=${encodeURIComponent(result.handle)}`);
  }

  function handleUpgradeClick() {
    trackTrackerEvent("follower_tracker_upgrade_click", { plan: "free" });
    document.getElementById("tracking-pricing")?.scrollIntoView({ behavior: "smooth" });
  }

  const busy = phase === "loading" || historyLoadingHandle !== null;
  const liveProfile = result && "profile" in result ? result.profile : null;
  const savedProfile = result && !("profile" in result) ? result : null;
  const latestSnapshot = result?.snapshots.at(-1) ?? null;
  const profile = result ? {
    username: liveProfile?.username ?? result.handle,
    displayName: liveProfile?.displayName ?? savedProfile?.displayName ?? undefined,
    avatarUrl: liveProfile?.avatarUrl ?? savedProfile?.avatarUrl ?? undefined,
    followersCount: liveProfile?.followersCount ?? latestSnapshot?.followers ?? null,
    followingCount: liveProfile?.followingCount ?? latestSnapshot?.following ?? null,
    postsCount: liveProfile?.postsCount ?? latestSnapshot?.posts ?? null,
  } : null;
  const firstSnapshot = result && "firstSnapshot" in result ? result.firstSnapshot : false;

  return (
    <div className="w-full min-w-0 max-w-2xl">
      <form onSubmit={handleSubmit} className={`${exportMotion.toolCard} space-y-3 border border-[var(--line)] bg-[var(--surface)] p-4 text-left sm:p-6`} noValidate>
        <label htmlFor="follower-tracker-handle" className="block text-sm font-semibold text-[var(--text)]">
          Instagram username
        </label>
        <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
          <div className="relative">
            <InstagramLogo aria-hidden size={20} weight="regular" className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--input-muted)]" />
            <input
              id="follower-tracker-handle"
              name="handle"
              value={input}
              onChange={(event) => handleInputChange(event.target.value)}
              placeholder="username or Instagram URL"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="tracker-help tracker-error"
              className="focus-ring h-14 w-full scroll-mt-28 rounded-2xl border border-[var(--input-line)] bg-[var(--input-surface)] pl-12 pr-4 text-base text-[var(--text)] placeholder:text-[var(--placeholder)]"
              disabled={busy}
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="focus-ring inline-flex h-14 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-[var(--accent)] px-6 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:text-[#101512]"
          >
            <MagnifyingGlass aria-hidden size={19} weight="bold" />
            {busy ? "Tracking" : "Track Followers"}
          </button>
        </div>
        <p id="tracker-help" className="text-sm leading-6 text-[var(--muted)]">
          No login needed · No password · Nothing to install
        </p>
        {errorMessage && isLiveDataUnavailable(errorCode) ? (
          <LiveDataUnavailableNotice id="tracker-error" savedHistoryAvailable />
        ) : errorMessage ? (
          <div
            id="tracker-error"
            role="alert"
            className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
          >
            <WarningCircle aria-hidden size={18} weight="fill" className="mt-0.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        ) : null}
      </form>

      {trackedAccounts.length > 0 && (
        <section aria-labelledby="tracked-accounts-heading" className="mt-6">
          <h2 id="tracked-accounts-heading" className="text-lg font-semibold tracking-tight">
            Tracked Accounts
          </h2>
          <div className="mt-3 divide-y divide-[var(--line)] overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)]">
            {trackedAccounts.map((account) => (
              <div key={account.handle} className="flex flex-col gap-3 p-4 sm:flex-row sm:items-center sm:justify-between sm:px-5">
                <div className="flex min-w-0 items-center gap-3">
                  <ProfileAvatar key={account.avatarUrl ?? "fallback"} avatarUrl={account.avatarUrl} size="small" />
                  <div className="min-w-0">
                    <p className="truncate font-semibold text-[var(--text)]">@{account.handle}</p>
                    {account.displayName ? (
                      <p className="truncate text-sm text-[var(--muted)]">{account.displayName}</p>
                    ) : null}
                    <p className="mt-1 text-sm text-[var(--muted)]">
                      {account.latestFollowers === null
                        ? "No snapshots yet"
                        : `${numberFormatter.format(account.latestFollowers)} followers`}
                      {account.lastCheckedAt
                        ? ` · Last checked ${dateFormatter.format(new Date(account.lastCheckedAt))}`
                        : ""}
                    </p>
                  </div>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void handleViewHistory(account.handle)}
                  className="focus-ring self-start text-sm font-semibold text-[var(--accent-strong)] underline-offset-4 transition hover:underline disabled:cursor-not-allowed disabled:opacity-60 dark:text-[var(--accent)] sm:self-auto"
                >
                  {historyLoadingHandle === account.handle ? "Loading history" : "View history"}
                </button>
              </div>
            ))}
          </div>
        </section>
      )}

      {upgradeRequired && (
        <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
          <h2 className="text-xl font-semibold tracking-tight">Track more than one account</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            The Free plan tracks one public account. Upgrade to a paid Tracking plan to track multiple accounts and export snapshot history to CSV.
          </p>
          <button
            type="button"
            onClick={handleUpgradeClick}
            className="focus-ring mt-5 inline-flex h-12 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[var(--accent)] px-6 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
          >
            {bundleEnabled ? "View Pro Membership" : <>View Tracking plans — from {trackingPlans.tracking_weekly.priceLabel}</>}
            <ArrowRight aria-hidden size={18} weight="bold" />
          </button>
        </div>
      )}

      {result && profile && (
        <div className="mt-8 space-y-6">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
            <div className="flex items-center gap-4">
              <ProfileAvatar key={profile.avatarUrl ?? "fallback"} avatarUrl={profile.avatarUrl} />
              <div className="min-w-0">
                <p className="truncate font-semibold text-[var(--text)]">@{profile.username}</p>
                {profile.displayName && (
                  <p className="truncate text-sm text-[var(--muted)]">{profile.displayName}</p>
                )}
              </div>
            </div>

            <div className="mt-6 grid grid-cols-3 gap-3">
              <div className="rounded-xl bg-[var(--surface-strong)] p-4 text-center">
                <p className="text-xs font-medium text-[var(--muted)]">Followers</p>
                <p className="mt-1 text-xl font-semibold tracking-tight">{formatCount(profile.followersCount)}</p>
              </div>
              <div className="rounded-xl bg-[var(--surface-strong)] p-4 text-center">
                <p className="text-xs font-medium text-[var(--muted)]">Following</p>
                <p className="mt-1 text-xl font-semibold tracking-tight">{formatCount(profile.followingCount ?? null)}</p>
              </div>
              <div className="rounded-xl bg-[var(--surface-strong)] p-4 text-center">
                <p className="text-xs font-medium text-[var(--muted)]">Posts</p>
                <p className="mt-1 text-xl font-semibold tracking-tight">{formatCount(profile.postsCount ?? null)}</p>
              </div>
            </div>

            {firstSnapshot && (
              <p className="mt-5 flex items-center gap-2 rounded-xl bg-[var(--accent-soft)] px-4 py-3 text-sm font-medium text-[var(--accent-strong)] dark:text-[var(--accent)]">
                <ChartLineUp aria-hidden size={18} weight="duotone" />
                First snapshot recorded
              </p>
            )}

            <div className="mt-5 grid gap-3 sm:grid-cols-3">
              {CHANGE_WINDOWS.map((window) => {
                const delta = changeValue(result.snapshots, window.durationMs);
                return (
                  <div key={window.key} className="rounded-xl border border-[var(--line)] bg-[var(--surface)] p-4">
                    <p className="text-xs font-medium text-[var(--muted)]">{window.label}</p>
                    {delta === null ? (
                      <p className="mt-1 text-sm text-[var(--muted)]">Not enough history yet</p>
                    ) : (
                      <p className={`mt-1 flex items-center gap-1.5 text-lg font-semibold tracking-tight ${
                        delta > 0 ? "text-[var(--accent)]" : delta < 0 ? "text-[var(--danger)]" : "text-[var(--text)]"
                      }`}>
                        {delta > 0
                          ? <TrendUp aria-hidden size={18} weight="bold" />
                          : delta < 0
                            ? <TrendDown aria-hidden size={18} weight="bold" />
                            : null}
                        {formatSigned(delta)}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          </div>

          <section aria-labelledby="growth-heading">
            <h2 id="growth-heading" className="text-2xl font-semibold tracking-tight">Follower Growth</h2>
            <div className="mt-4">
              <GrowthChart snapshots={result.snapshots} />
            </div>
          </section>

          <section aria-labelledby="history-heading" className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <h2 id="history-heading" className="text-2xl font-semibold tracking-tight">History</h2>
              {result.isPro && (
                <button
                  type="button"
                  onClick={handleExportCsv}
                  className="focus-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-lg border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold transition hover:border-[var(--accent)] active:scale-[0.98]"
                >
                  <DownloadSimple aria-hidden size={16} weight="bold" />
                  Export CSV
                </button>
              )}
            </div>
            {result.snapshots.length === 0 ? (
              <p className="mt-4 text-sm text-[var(--muted)]">No snapshots yet.</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full text-left text-sm">
                  <thead>
                    <tr className="border-b border-[var(--line)] text-[var(--muted)]">
                      <th scope="col" className="py-2 pr-4 font-medium">Date</th>
                      <th scope="col" className="py-2 pr-4 font-medium">Followers</th>
                      <th scope="col" className="py-2 font-medium">Change</th>
                    </tr>
                  </thead>
                  <tbody>
                    {[...result.snapshots].reverse().map((snapshot, index, reversed) => {
                      const next = reversed[index + 1];
                      const change = next ? snapshot.followers - next.followers : null;
                      return (
                        <tr key={snapshot.createdAt} className="border-b border-[var(--line)] last:border-b-0">
                          <td className="py-2.5 pr-4 text-[var(--text)]">{dateFormatter.format(new Date(snapshot.createdAt))}</td>
                          <td className="py-2.5 pr-4 text-[var(--text)]">{numberFormatter.format(snapshot.followers)}</td>
                          <td className={`py-2.5 ${change === null
                            ? "text-[var(--muted)]"
                            : change > 0
                              ? "text-[var(--accent)]"
                              : change < 0
                                ? "text-[var(--danger)]"
                                : "text-[var(--muted)]"}`}>
                            {change === null ? "—" : formatSigned(change)}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )}
            {!result.isPro && (
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-[var(--line)] bg-[var(--surface-strong)] px-4 py-3">
                <p className="text-sm font-medium text-[var(--accent-strong)] dark:text-[var(--accent)]">
                  CSV snapshot export requires a paid Tracking plan.
                </p>
                <button
                  type="button"
                  onClick={handleUpgradeClick}
                  className="focus-ring inline-flex items-center gap-1.5 rounded-lg bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] dark:text-[#101512]"
                >
                  View Tracking plans
                  <ArrowRight aria-hidden size={16} weight="bold" />
                </button>
              </div>
            )}
          </section>

          {result.isPro && (
            <button
              type="button"
              onClick={resetResult}
              className="focus-ring inline-flex items-center gap-2 rounded-lg border border-[var(--line)] bg-[var(--surface)] px-5 py-2.5 text-sm font-semibold transition hover:border-[var(--accent)] active:scale-[0.98]"
            >
              Track another account
            </button>
          )}
        </div>
      )}

      {busy && (
        <div className="mt-6 flex items-center justify-center gap-2 text-sm text-[var(--muted)]">
          <SpinnerGap aria-hidden size={18} weight="bold" className="animate-spin" />
          {historyLoadingHandle
            ? `Loading @${historyLoadingHandle} history…`
            : "Checking the profile and recording a snapshot…"}
        </div>
      )}
    </div>
  );
}
