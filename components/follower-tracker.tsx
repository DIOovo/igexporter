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
import { track } from "@vercel/analytics";
import { FormEvent, useRef, useState } from "react";

import {
  CHANGE_WINDOWS,
  computeChange,
} from "@/lib/follower-tracker/changes";
import type {
  FollowerSnapshotDto,
  FollowerTrackerState,
} from "@/lib/follower-tracker/types";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";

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
  properties?: Record<string, string | number | boolean | null>,
) {
  try {
    track(name, properties);
  } catch {
    // Analytics must never interrupt tracking or exports.
  }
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

async function readTrackerError(response: Response): Promise<{
  message: string;
  upgradeRequired: boolean;
}> {
  try {
    const payload = await response.json() as { error?: { code?: unknown; message?: unknown } };
    const code = typeof payload.error?.code === "string" ? payload.error.code : undefined;
    const message = typeof payload.error?.message === "string"
      ? payload.error.message
      : "The request could not be completed. Please try again.";
    return { message, upgradeRequired: code === "UPGRADE_REQUIRED" };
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

export function FollowerTracker() {
  const [input, setInput] = useState("");
  const [phase, setPhase] = useState<Phase>("idle");
  const [result, setResult] = useState<FollowerTrackerState | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [upgradeRequired, setUpgradeRequired] = useState(false);
  const inFlightRef = useRef(false);

  function resetResult() {
    setResult(null);
    setErrorMessage(null);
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

    try {
      const response = await fetch("/api/follower-tracker", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle }),
      });

      if (!response.ok) {
        const error = await readTrackerError(response);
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
      if (payload.snapshotCreated) {
        trackTrackerEvent("follower_tracker_snapshot_created", {
          plan: planLabel(payload.isPro),
          snapshot_count: payload.snapshots.length,
        });
      }
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Profile lookup failed.");
      setResult(null);
      setPhase("error");
    } finally {
      inFlightRef.current = false;
    }
  }

  function handleExportCsv() {
    if (!result) return;
    trackTrackerEvent("follower_tracker_csv_export", {
      plan: planLabel(result.isPro),
      snapshot_count: result.snapshots.length,
    });
    window.location.assign(`/api/follower-tracker/export?handle=${encodeURIComponent(result.handle)}`);
  }

  function handleUpgradeClick() {
    trackTrackerEvent("follower_tracker_upgrade_click", { plan: "free" });
    document.getElementById("pricing")?.scrollIntoView({ behavior: "smooth" });
  }

  const busy = phase === "loading";
  const profile = result?.profile;
  const firstSnapshot = result?.firstSnapshot ?? false;

  return (
    <div className="mt-7 w-full max-w-2xl">
      <form onSubmit={handleSubmit} className="space-y-3" noValidate>
        <label htmlFor="follower-tracker-handle" className="block text-sm font-semibold text-[var(--text)]">
          Instagram username
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="relative">
            <InstagramLogo aria-hidden size={20} weight="regular" className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input
              id="follower-tracker-handle"
              name="handle"
              value={input}
              onChange={(event) => handleInputChange(event.target.value)}
              placeholder="username or Instagram URL"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="tracker-help tracker-error"
              className="focus-ring h-13 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] pl-12 pr-4 text-base text-[var(--text)] shadow-[0_8px_28px_var(--shadow)] placeholder:text-[var(--muted)]"
              disabled={busy}
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="focus-ring inline-flex h-13 items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--accent)] px-6 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:text-[#101512]"
          >
            <MagnifyingGlass aria-hidden size={19} weight="bold" />
            {busy ? "Tracking" : "Track Followers"}
          </button>
        </div>
        <p id="tracker-help" className="text-sm leading-6 text-[var(--muted)]">
          No login needed · No password · Nothing to install
        </p>
        {errorMessage && (
          <div
            id="tracker-error"
            role="alert"
            className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
          >
            <WarningCircle aria-hidden size={18} weight="fill" className="mt-0.5 shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}
      </form>

      {upgradeRequired && (
        <div className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
          <h2 className="text-xl font-semibold tracking-tight">Track more than one account</h2>
          <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
            The Free plan tracks one public account. Upgrade to Pro to track multiple accounts and export snapshot history to CSV.
          </p>
          <button
            type="button"
            onClick={handleUpgradeClick}
            className="focus-ring mt-5 inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
          >
            Upgrade to Pro — $29/month
            <ArrowRight aria-hidden size={18} weight="bold" />
          </button>
        </div>
      )}

      {result && profile && (
        <div className="mt-8 space-y-6">
          <div className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-6 sm:p-7">
            <div className="flex items-center gap-4">
              {profile.avatarUrl
                ? <img src={profile.avatarUrl} alt="" aria-hidden="true" className="size-14 shrink-0 rounded-full border border-[var(--line)] object-cover" />
                : <UserCircle aria-hidden size={56} weight="duotone" className="shrink-0 text-[var(--muted)]" />}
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
                  className="focus-ring inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-full border border-[var(--line)] bg-[var(--surface)] px-4 py-2 text-sm font-semibold transition hover:border-[var(--accent)] active:scale-[0.98]"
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
              <div className="mt-5 flex flex-wrap items-center justify-between gap-3 rounded-xl bg-[var(--accent-soft)] px-4 py-3">
                <p className="text-sm font-medium text-[var(--accent-strong)] dark:text-[var(--accent)]">
                  CSV snapshot export is a Pro feature.
                </p>
                <button
                  type="button"
                  onClick={handleUpgradeClick}
                  className="focus-ring inline-flex items-center gap-1.5 rounded-full bg-[var(--accent)] px-4 py-2 text-sm font-semibold text-white transition hover:bg-[var(--accent-strong)] dark:text-[#101512]"
                >
                  Upgrade to Pro
                  <ArrowRight aria-hidden size={16} weight="bold" />
                </button>
              </div>
            )}
          </section>

          {result.isPro && (
            <button
              type="button"
              onClick={resetResult}
              className="focus-ring inline-flex items-center gap-2 rounded-full border border-[var(--line)] bg-[var(--surface)] px-5 py-2.5 text-sm font-semibold transition hover:border-[var(--accent)] active:scale-[0.98]"
            >
              Track another account
            </button>
          )}
        </div>
      )}

      {busy && (
        <div className="mt-6 flex items-center justify-center gap-2 text-sm text-[var(--muted)]">
          <SpinnerGap aria-hidden size={18} weight="bold" className="animate-spin" />
          Checking the profile and recording a snapshot…
        </div>
      )}
    </div>
  );
}
