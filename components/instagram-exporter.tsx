"use client";
import exportMotion from "@/components/export-motion.module.css";
import { ExportPreview } from "@/components/export-preview";
import { refreshAnalyticsIdentity } from "@/lib/pvuv/client";
import { exportFunnel } from "@/lib/export-funnel";

import { useFreeExportEnabled } from "@/components/free-export-provider";

import {
  At,
  CheckCircle,
  DownloadSimple,
  Export,
  Gift,
  InstagramLogo,
  LockSimple,
  MagnifyingGlass,
  SpinnerGap,
  WarningCircle,
  X,
} from "@phosphor-icons/react";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { ExportCredits } from "@/components/export-credits";
import { InstagramExampleAccounts } from "@/components/instagram-example-accounts";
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
}

async function readError(response: Response): Promise<{ code?: string; message: string }> {
  try {
    const payload = await response.json() as ErrorResponse;
    return { code: payload.error.code, message: payload.error.message };
  } catch {
    return { message: "The request could not be completed. Please try again." };
  }
}

export function InstagramExporter({ browseFollowers = false }: { browseFollowers?: boolean } = {}) {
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
      : browseFollowers ? "View Follower List" : "Start export";

  return (
    <>
      <div className={`${exportMotion.toolCard} w-full min-w-0 max-w-2xl justify-self-center rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-4 sm:p-6 lg:p-8`}>
        {freeExportEnabled && !browseFollowers && (
          <div className={exportMotion.allowanceBadge}>
            <span className={exportMotion.allowanceIcon}>
              <Gift aria-hidden size={22} weight="bold" />
            </span>
            <div>
              <p className="text-[13px] leading-4 text-[var(--muted)]">Free allowance</p>
              <p className="mt-0.5 text-sm leading-5 font-bold text-[var(--text)]">200 rows on us</p>
            </div>
          </div>
        )}
        <form onSubmit={handleProfileSubmit} className="space-y-3" noValidate>
          <label htmlFor="instagram-handle" className="block text-sm font-semibold text-[var(--text)]">
            {browseFollowers ? "Enter an Instagram username" : "Instagram username"}
          </label>
          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <div className="relative min-w-0">
              <At aria-hidden size={22} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-[var(--input-muted)]" />
              <input
                id="instagram-handle"
                name="handle"
                value={input}
                onChange={(event) => handleInputChange(event.target.value)}
                placeholder="username or Instagram URL"
                autoComplete="off"
                spellCheck={false}
                aria-describedby="handle-help handle-error"
                className="focus-ring h-14 w-full min-w-0 scroll-mt-24 rounded-2xl border border-[var(--input-line)] bg-[var(--input-surface)] pl-12 pr-4 text-base text-[var(--text)] placeholder:text-[var(--placeholder)]"
                disabled={busy}
              />
            </div>
            <button
              type="submit"
              disabled={busy}
              className="focus-ring inline-flex h-14 items-center justify-center gap-2 whitespace-nowrap rounded-2xl bg-[var(--accent)] px-4 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 sm:px-6 dark:text-[#101512]"
            >
              <MagnifyingGlass aria-hidden size={20} />
              {profilePhase === "loading" ? "Checking profile" : browseFollowers ? "View Followers" : freeExportEnabled ? "Try it free" : "Check profile"}
            </button>
          </div>
          {browseFollowers && <InstagramExampleAccounts onPick={handleInputChange} disabled={busy} />}
          <p id="handle-help" className="text-sm leading-5 text-[var(--muted)]">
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

        <p className="mt-6 text-sm leading-[23px] text-[var(--muted)]">
          <span className="font-semibold text-[var(--text)]">Data availability:</span>{" "}
          Instagram may limit follower-list visibility for some profiles. Your export includes the
          follower data available to our service, up to your plan limit.
        </p>
      </div>

      {(profilePhase === "loading" || profile || view.kind !== "idle") && (
        <div id="export-results" className="col-span-full grid w-full min-w-0 max-w-2xl gap-4 justify-self-center lg:max-w-none">
          {profilePhase === "loading" && (
            <div aria-live="polite" className="animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="h-5 w-32 rounded bg-[var(--surface-strong)]" />
              <div className="mt-5 h-10 w-52 rounded bg-[var(--surface-strong)]" />
              <div className="mt-3 h-4 w-full max-w-sm rounded bg-[var(--surface-strong)]" />
            </div>
          )}

          {isExportActive && (
            <div role="status" aria-live="polite" className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
              <div className="flex items-center gap-3">
                <SpinnerGap aria-hidden size={22} className="shrink-0 text-[var(--accent)] motion-safe:animate-spin" />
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
                  className={`${exportMotion.progressFill} h-full rounded-full`}
                  style={{ transform: `scaleX(${(view.progress?.percentage ?? 0) / 100})` }}
                />
              </div>
            </div>
          )}

          {view.kind === "settled" && !downloadUrl && (
            <section aria-live="polite" className="rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 sm:p-6">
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
            <div role="alert" className="flex items-start gap-3 rounded-2xl border border-[var(--line)] bg-[var(--danger-soft)] p-5">
              <WarningCircle aria-hidden size={24} weight="fill" className="mt-0.5 shrink-0 text-[var(--danger)]" />
              <div>
                <h2 className="text-lg font-semibold text-[var(--danger)]">{view.headline ?? "Export failed"}</h2>
                {view.detail && <p className="mt-1 text-sm leading-6 text-[var(--danger)]">{view.detail}</p>}
              </div>
            </div>
          )}

          {downloadUrl && (
          <section aria-live="polite" className={`${exportMotion.result} w-full min-w-0 rounded-3xl border border-[var(--line)] bg-[var(--surface)] p-3.5 shadow-[0_14px_40px_var(--shadow)] sm:p-5 lg:p-6`}>
            <div className="grid items-start gap-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:gap-6">
              <div className="flex items-start gap-2.5">
                <span className="grid size-9 shrink-0 place-items-center rounded-xl bg-[var(--accent-soft)] text-[var(--accent-strong)]">
                  {view.status === "partial"
                    ? <WarningCircle aria-hidden size={22} weight="fill" />
                    : <CheckCircle aria-hidden size={22} weight="fill" />}
                </span>
                <div>
                  <h2 className="text-xl font-semibold tracking-tight">{view.headline}</h2>
                  <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{view.detail}</p>
                </div>
              </div>
              <div>
                <a
                  href={downloadUrl}
                  onClick={() => exportFunnel("csv_download_click")}
                  className="focus-ring inline-flex min-h-11 w-full items-center justify-center gap-2 rounded-xl bg-[var(--accent)] px-3 py-3 text-center font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] sm:w-auto sm:px-5 dark:text-[#101512]"
                >
                  <DownloadSimple aria-hidden size={20} weight="bold" className="shrink-0" />
                  Download {numberFormatter.format(exportedRows)} {exportedRows === 1 ? "row" : "rows"} as CSV
                </a>
                <p className="mt-2 text-xs leading-5 text-[var(--muted)]">
                  This CSV will remain available for download for {EXPORT_JOB_DOWNLOAD_HOURS} hours.
                </p>
              </div>
            </div>
            <dl className={`${exportMotion.metrics} mt-5 grid grid-cols-2 divide-x divide-[var(--line)] rounded-xl border border-[var(--line)]`}>
              <div className="min-w-0 p-3 sm:px-4"><dt className="text-xs leading-5 font-medium text-[var(--muted)] sm:text-sm">Followers exported</dt><dd className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{numberFormatter.format(exportedRows)}</dd></div>
              <div className="min-w-0 p-3 sm:px-4"><dt className="text-xs leading-5 font-medium text-[var(--muted)] sm:text-sm">Export Credits used</dt><dd className="mt-0.5 text-2xl font-semibold tracking-tight tabular-nums sm:text-3xl">{formatCredits(rowsToExportCredits(exportedRows))}</dd></div>
            </dl>
            <ExportPreview key={downloadUrl} downloadUrl={downloadUrl} browse={browseFollowers} />
            <ExportCredits
              refreshKey={creditsRefreshKey}
              targetRows={recommendedTargetRows}
              recommendPack={recommendedTargetRows !== undefined}
            />
          </section>
          )}

          {profile && estimate && (
            <section aria-live="polite" className="overflow-hidden lg:grid lg:grid-cols-2 rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[0_1px_2px_var(--shadow)]">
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

              <div className="grid border-t border-[var(--line)] sm:grid-cols-[1fr_1.25fr] lg:border-l lg:border-t-0">
                <div className="p-5 sm:p-6">
                  <p className="text-sm font-medium text-[var(--muted)]">Followers</p>
                  <p className="mt-1 text-3xl font-semibold tracking-tight">{numberFormatter.format(profile.followersCount)}</p>
                </div>
                <div className="border-t border-[var(--line)] p-5 sm:border-l sm:border-t-0 sm:p-6">
                  <p className="text-sm font-medium text-[var(--muted)]">{browseFollowers ? "Estimated list cost" : "Estimated export"}</p>
                  <p className="mt-1 text-xl font-semibold">{formatCredits(rowsToExportCredits(estimate.estimatedPages * estimate.estimatedPageSize))} Export Credits</p>
                  <p className="mt-1 text-sm text-[var(--muted)]">
                    Up to {numberFormatter.format(estimate.estimatedPages * estimate.estimatedPageSize)} follower rows · final count depends on data availability and your plan limits.
                  </p>
                </div>
              </div>

              <div className="border-t border-[var(--line)] bg-[var(--surface-strong)] p-5 sm:p-6 lg:col-span-2">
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
        </div>
      )}
    </>
  );
}
