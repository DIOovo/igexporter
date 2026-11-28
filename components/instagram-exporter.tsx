"use client";
import { ExportPreview } from "@/components/export-preview";
import { refreshAnalyticsIdentity } from "@/lib/pvuv/client";
import { exportFunnel } from "@/lib/export-funnel";

import { useFreeExportEnabled } from "@/components/free-export-provider";

import {
  CheckCircle,
  DownloadSimple,
  Export,
  InstagramLogo,
  LockSimple,
  MagnifyingGlass,
  SpinnerGap,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { track } from "@vercel/analytics";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { ExportCredits } from "@/components/export-credits";
import { LiveDataUnavailableNotice } from "@/components/live-data-unavailable-notice";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { isLiveDataUnavailable } from "@/lib/client/live-data-unavailable";
import { isProfileResponse, loadLastProfile, saveLastProfile } from "@/lib/client/profile-cache";
import { formatCredits, rowsToExportCredits } from "@/lib/credits";
import { toExportView } from "@/lib/export-jobs/view";
import { useExportController } from "@/lib/export-jobs/use-export-controller";
import { EXPORT_JOB_DOWNLOAD_HOURS } from "@/lib/export-jobs/constants";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import type { ErrorResponse, ProfileResponse } from "@/types/instagram";

type ProfilePhase = "idle" | "loading" | "ready" | "error";

const numberFormatter = new Intl.NumberFormat("en-US");

type UsageEvent = "profile_check" | "export_start" | "export_success" | "export_partial" | "export_error";

function trackUsageEvent(name: UsageEvent) {
  exportFunnel(name);
  try {
    track(name);
  } catch {
    // Analytics must never interrupt profile checks or exports.
  }
}

async function readError(response: Response): Promise<{ code?: string; message: string }> {
  try {
    const payload = await response.json() as ErrorResponse;
    return { code: payload.error.code, message: payload.error.message };
  } catch {
    return { message: "The request could not be completed. Please try again." };
  }
}

export function InstagramExporter() {
  const freeExportEnabled = useFreeExportEnabled();
  const [input, setInput] = useState("");
  const [profilePhase, setProfilePhase] = useState<ProfilePhase>("idle");
  const [profileResponse, setProfileResponse] = useState<ProfileResponse | null>(null);
  const [profileError, setProfileError] = useState<string | null>(null);
  const [profileErrorCode, setProfileErrorCode] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileConfigLoaded, setTurnstileConfigLoaded] = useState(false);
  const [creditsRefreshKey, setCreditsRefreshKey] = useState(0);
  const [exportTargetRows, setExportTargetRows] = useState<number>();
  const profileInFlightRef = useRef(false);
  const terminalTrackedRef = useRef(false);

  const { state, start, cancel, forgetActiveJob } = useExportController();
  const view = toExportView(state);
  const isExportActive = view.kind === "creating" || view.kind === "working";

  useEffect(() => {
    const controller = new AbortController();

    async function loadTurnstileConfig() {
      try {
        const response = await fetch("/api/turnstile/config", {
          cache: "no-store",
          signal: controller.signal,
        });
        if (!response.ok) throw new Error("Turnstile configuration unavailable.");
        const payload: unknown = await response.json();
        const siteKey = payload && typeof payload === "object" && "siteKey" in payload
          ? (payload as { siteKey?: unknown }).siteKey
          : null;
        if (typeof siteKey !== "string" || !siteKey.trim()) {
          throw new Error("Turnstile configuration invalid.");
        }
        setTurnstileSiteKey(siteKey.trim());
      } catch {
        if (!controller.signal.aborted) setTurnstileSiteKey(null);
      } finally {
        if (!controller.signal.aborted) setTurnstileConfigLoaded(true);
      }
    }

    void loadTurnstileConfig();
    return () => controller.abort();
  }, []);

  useEffect(() => {
    const restoredProfile = loadLastProfile(window.localStorage);
    if (!restoredProfile) return;

    const restoreTask = window.setTimeout(() => {
      setInput(restoredProfile.profile.handle);
      setProfileResponse(restoredProfile);
      setProfilePhase("ready");
    }, 0);

    return () => window.clearTimeout(restoreTask);
  }, []);

  useEffect(() => {
    if (terminalTrackedRef.current) return;

    if (view.kind === "settled") {
      terminalTrackedRef.current = true;
      trackUsageEvent(
        view.status === "completed" ? "export_success"
        : view.status === "partial" ? "export_partial"
        : "export_error",
      );
    } else if (view.kind === "error") {
      terminalTrackedRef.current = true;
      exportFunnel("export_request_failed");
      trackUsageEvent("export_error");
    }
  }, [view.kind, view.status]);

  function clearResult() {
    setProfileResponse(null);
    setProfileError(null);
    setProfileErrorCode(null);
    setTurnstileToken(null);
    setTurnstileReset((value) => value + 1);
    setProfilePhase("idle");
    forgetActiveJob();
  }

  function handleInputChange(value: string) {
    setInput(value);
    if (profilePhase !== "idle" || profileResponse || profileError) {
      clearResult();
    }
  }

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileInFlightRef.current) return;
    setProfileError(null);
    setProfileErrorCode(null);

    let handle: string;
    try {
      handle = normalizeInstagramHandle(input);
    } catch (error) {
      const message = error instanceof InvalidInstagramHandleError
        ? error.message
        : "Enter a valid Instagram username.";
      setProfileError(message);
      setProfilePhase("error");
      return;
    }

    setInput(handle);
    setProfilePhase("loading");
    profileInFlightRef.current = true;
    forgetActiveJob();
    trackUsageEvent("profile_check");

    try {
      const response = await fetch("/api/instagram/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle }),
      });

      if (!response.ok) {
        const error = await readError(response);
        setProfileErrorCode(error.code ?? null);
        throw new Error(error.message);
      }
      const payload: unknown = await response.json();
      if (!isProfileResponse(payload)) {
        throw new Error("The profile response was invalid. Please try again.");
      }
      exportFunnel("profile_result");
      setProfileResponse(payload);
      saveLastProfile(payload, window.localStorage);
      setTurnstileToken(null);
      setTurnstileReset((value) => value + 1);
      setProfilePhase("ready");
    } catch (error) {
      exportFunnel("profile_error");
      setProfileError(error instanceof Error ? error.message : "Profile lookup failed.");
      setProfilePhase("error");
    } finally {
      profileInFlightRef.current = false;
    }
  }

  function handleExport() {
    if (
      !profileResponse
      || profileResponse.profile.isPrivate
      || !turnstileToken
      || isExportActive
    ) return;

    const token = turnstileToken;
    terminalTrackedRef.current = false;
    setExportTargetRows(profileResponse.profile.followersCount);
    setTurnstileToken(null);
    setTurnstileReset((value) => value + 1);
    trackUsageEvent("export_start");
    void start({ handle: profileResponse.profile.handle, turnstileToken: token })
      .finally(() => { setCreditsRefreshKey((value) => value + 1); refreshAnalyticsIdentity(); });
  }

  function handleCancel() {
    void cancel();
  }

  const handleTurnstileTokenChange = useCallback((token: string | null) => {
    setTurnstileToken(token);
  }, []);

  const profile = profileResponse?.profile;
  const estimate = profileResponse?.estimate;
  const busy = profilePhase === "loading" || isExportActive;
  const exportedRows = view.progress?.currentRows ?? 0;
  const downloadUrl = view.kind === "settled" && view.canDownload ? view.downloadUrl : null;
  const recommendedTargetRows = view.status === "partial"
    && state.job?.stopReason === "allowance_limit"
    && exportTargetRows !== undefined
    && exportTargetRows > exportedRows
    ? exportTargetRows
    : undefined;

  const exportButtonLabel = view.kind === "creating"
    ? "Creating export"
    : view.kind === "working"
      ? "Exporting followers"
      : "Start export";

  return (
    <div className="mx-auto w-full max-w-2xl">
      <form onSubmit={handleProfileSubmit} className="space-y-3" noValidate>
        <label htmlFor="instagram-handle" className="block text-sm font-semibold text-[var(--text)]">
          Instagram username
        </label>
        <div className="grid gap-3 sm:grid-cols-[1fr_auto]">
          <div className="relative">
            <InstagramLogo aria-hidden size={20} weight="regular" className="absolute left-4 top-1/2 -translate-y-1/2 text-[var(--muted)]" />
            <input
              id="instagram-handle"
              name="handle"
              value={input}
              onChange={(event) => handleInputChange(event.target.value)}
              placeholder="username or Instagram URL"
              autoComplete="off"
              spellCheck={false}
              aria-describedby="handle-help handle-error"
              className="focus-ring h-13 w-full scroll-mt-24 rounded-xl border border-[var(--line)] bg-[var(--surface)] pl-12 pr-4 text-base text-[var(--text)] shadow-[0_2px_10px_var(--shadow)] placeholder:text-[var(--muted)]"
              disabled={busy}
            />
          </div>
          <button
            type="submit"
            disabled={busy}
            className="focus-ring inline-flex h-13 items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[var(--accent)] px-6 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:text-[#101512]"
          >
            <MagnifyingGlass aria-hidden size={19} weight="bold" />
            {profilePhase === "loading" ? "Checking profile" : freeExportEnabled ? "Try it free" : "Check profile"}
          </button>
        </div>
        <p id="handle-help" className="text-sm leading-6 text-[var(--muted)]">
          {freeExportEnabled ? "Start with a free profile check. Followers are not fetched until you confirm." : "Use your existing Export Credits or choose a plan. Followers are not fetched until you confirm."}
        </p>
        {profileError && isLiveDataUnavailable(profileErrorCode) ? (
          <LiveDataUnavailableNotice id="handle-error" />
        ) : profileError ? (
          <p id="handle-error" role="alert" className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]">
            <WarningCircle aria-hidden size={19} weight="fill" className="mt-0.5 shrink-0" />
            {profileError}
          </p>
        ) : null}
      </form>

      {view.kind !== "settled" && <ExportCredits refreshKey={creditsRefreshKey} targetRows={profile?.followersCount} />}

      <p className="mt-4 text-sm leading-6 text-[var(--muted)]">
        <span className="font-semibold text-[var(--text)]">Data availability:</span>{" "}
        Instagram may limit follower-list visibility for some profiles. Your export includes the
        follower data available to our service, up to your plan limit.
      </p>

      {profilePhase === "loading" && (
        <div aria-live="polite" className="mt-6 animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="h-5 w-32 rounded bg-[var(--surface-strong)]" />
          <div className="mt-5 h-10 w-52 rounded bg-[var(--surface-strong)]" />
          <div className="mt-3 h-4 w-full max-w-sm rounded bg-[var(--surface-strong)]" />
        </div>
      )}

      {profile && estimate && (
        <section aria-live="polite" className="mt-6 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[0_1px_2px_var(--shadow)]">
          <div className="flex items-start gap-4 p-5 sm:p-6">
            {profile.avatarUrl ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={profile.avatarUrl} alt={`${profile.username} profile`} className="size-14 shrink-0 rounded-full object-cover" />
            ) : (
              <div className="grid size-14 shrink-0 place-items-center rounded-full bg-[var(--accent-soft)] text-[var(--accent)]">
                <InstagramLogo aria-hidden size={27} />
              </div>
            )}
            <div className="min-w-0">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-lg font-semibold">{profile.displayName ?? profile.username}</h2>
                {profile.verified && <CheckCircle aria-label="Verified" size={18} weight="fill" className="text-[var(--accent)]" />}
              </div>
              <p className="text-sm text-[var(--muted)]">@{profile.username}</p>
              {profile.bio && <p className="mt-3 line-clamp-2 text-sm leading-6 text-[var(--muted)]">{profile.bio}</p>}
            </div>
          </div>

          <div className="grid border-t border-[var(--line)] sm:grid-cols-[1.15fr_0.85fr]">
            <div className="p-5 sm:p-6">
              <p className="text-sm font-medium text-[var(--muted)]">Followers</p>
              <p className="mt-1 text-3xl font-semibold tracking-tight">{numberFormatter.format(profile.followersCount)}</p>
            </div>
            <div className="border-t border-[var(--line)] p-5 sm:border-l sm:border-t-0 sm:p-6">
              <p className="text-sm font-medium text-[var(--muted)]">Estimated export</p>
              <p className="mt-1 text-xl font-semibold">{formatCredits(rowsToExportCredits(estimate.estimatedPages * estimate.estimatedPageSize))} Export Credits</p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                Up to {numberFormatter.format(estimate.estimatedPages * estimate.estimatedPageSize)} follower rows · final count depends on data availability and your plan limits.
              </p>
            </div>
          </div>

          <div className="border-t border-[var(--line)] bg-[var(--surface-strong)] p-5 sm:p-6">
            <p className="text-sm leading-6 text-[var(--muted)]">
              Only successfully exported rows use your Export Credits (1 Credit per 10 rows).
            </p>
            {estimate.estimateIsCapped && (
              <p className="mt-2 text-sm font-semibold text-[var(--text)]">This account is larger than the current export limit.</p>
            )}
            {profile.isPrivate ? (
              <div className="mt-4 flex items-center gap-2 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm font-semibold text-[var(--danger)]">
                <LockSimple aria-hidden size={19} weight="fill" />
                Private Instagram accounts cannot be exported.
              </div>
            ) : (
              <div className="mt-5 border-t border-[var(--line)] pt-5">
                <p className="mb-3 text-sm font-semibold text-[var(--text)]">Verify before export</p>
                {!turnstileConfigLoaded ? (
                  <p id="turnstile-help" role="status" className="text-sm leading-6 text-[var(--muted)]">
                    Loading bot protection...
                  </p>
                ) : turnstileSiteKey ? (
                  <TurnstileWidget
                    key={`${profile.handle}-${turnstileReset}`}
                    siteKey={turnstileSiteKey}
                    onTokenChange={handleTurnstileTokenChange}
                  />
                ) : (
                  <p id="turnstile-help" role="alert" className="rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]">
                    Bot verification is not configured. Add the Turnstile site key before enabling exports.
                  </p>
                )}
                <button
                  type="button"
                  onClick={handleExport}
                  disabled={isExportActive || !turnstileToken}
                  aria-describedby="turnstile-help"
                  className="focus-ring mt-4 inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-xl bg-[var(--accent)] px-6 py-3.5 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:text-[#101512] sm:w-auto"
                >
                  <Export aria-hidden size={20} weight="bold" />
                  {exportButtonLabel}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {isExportActive && (
        <div role="status" aria-live="polite" className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-3">
            <SpinnerGap aria-hidden size={22} className="shrink-0 animate-spin text-[var(--accent)]" />
            <div className="min-w-0 flex-1">
              <p className="font-semibold">{view.headline ?? "Exporting followers"}</p>
              {view.progress && (
                <p className="mt-1 text-sm tabular-nums text-[var(--muted)]">
                  {numberFormatter.format(view.progress.currentRows)} / {numberFormatter.format(view.progress.targetRows)} rows · {view.progress.percentage}%
                </p>
              )}
            </div>
            {view.canCancel && (
              <button
                type="button"
                onClick={handleCancel}
                className="focus-ring inline-flex shrink-0 items-center gap-1.5 whitespace-nowrap rounded-lg border border-[var(--line)] px-4 py-2 text-sm font-semibold text-[var(--muted)] transition hover:text-[var(--text)]"
              >
                <X aria-hidden size={16} />
                Cancel
              </button>
            )}
          </div>
          <div className="mt-4 h-2 w-full overflow-hidden rounded-full bg-[var(--surface-strong)]">
            <div
              className="h-full rounded-full bg-[var(--accent)] transition-[width]"
              style={{ width: `${view.progress?.percentage ?? 0}%` }}
            />
          </div>
        </div>
      )}

      {downloadUrl && (
        <section aria-live="polite" className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_1px_2px_var(--shadow)] sm:p-6">
          <div className="flex items-start gap-3">
            {view.status === "partial"
              ? <WarningCircle aria-hidden size={24} weight="fill" className="mt-0.5 shrink-0 text-[var(--accent)]" />
              : <CheckCircle aria-hidden size={24} weight="fill" className="mt-0.5 shrink-0 text-[var(--accent)]" />}
            <div>
              <h2 className="text-lg font-semibold">{view.headline}</h2>
              <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{view.detail}</p>
            </div>
          </div>
          <a
            href={downloadUrl}
            onClick={() => exportFunnel("csv_download_click")}
            className="focus-ring mt-5 inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-6 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512] sm:w-auto"
          >
            <DownloadSimple aria-hidden size={20} weight="bold" />
            Download {numberFormatter.format(exportedRows)} {exportedRows === 1 ? "row" : "rows"} as CSV
          </a>
          <p className="mt-3 text-xs leading-5 text-[var(--muted)]">
            This CSV will remain available for download for {EXPORT_JOB_DOWNLOAD_HOURS} hours.
          </p>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-[var(--line)] pt-5">
            <div><dt className="text-sm text-[var(--muted)]">Followers exported</dt><dd className="mt-1 text-xl font-semibold">{numberFormatter.format(exportedRows)}</dd></div>
            <div><dt className="text-sm text-[var(--muted)]">Export Credits used</dt><dd className="mt-1 text-xl font-semibold">{formatCredits(rowsToExportCredits(exportedRows))}</dd></div>
          </dl>
          <ExportPreview key={downloadUrl} downloadUrl={downloadUrl} />
          <ExportCredits
            refreshKey={creditsRefreshKey}
            targetRows={recommendedTargetRows}
            recommendPack={recommendedTargetRows !== undefined}
          />
        </section>
      )}

      {view.kind === "settled" && !downloadUrl && (
        <section aria-live="polite" className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
          <div className="flex items-start gap-3">
            <WarningCircle aria-hidden size={24} weight="fill" className="mt-0.5 shrink-0 text-[var(--muted)]" />
            <div>
              <h2 className="text-lg font-semibold">{view.headline}</h2>
              <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{view.detail}</p>
            </div>
          </div>
        </section>
      )}

      {view.kind === "error" && (
        <div role="alert" className="mt-5 flex items-start gap-3 rounded-2xl border border-[var(--line)] bg-[var(--danger-soft)] p-5">
          <WarningCircle aria-hidden size={24} weight="fill" className="mt-0.5 shrink-0 text-[var(--danger)]" />
          <div>
            <h2 className="text-lg font-semibold text-[var(--danger)]">{view.headline ?? "Export failed"}</h2>
            {view.detail && <p className="mt-1 text-sm leading-6 text-[var(--danger)]">{view.detail}</p>}
          </div>
        </div>
      )}
    </div>
  );
}
