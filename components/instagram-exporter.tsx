"use client";

import {
  ArrowDown,
  CheckCircle,
  DownloadSimple,
  Export,
  InstagramLogo,
  LockSimple,
  MagnifyingGlass,
  WarningCircle,
} from "@phosphor-icons/react";
import { track } from "@vercel/analytics";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";

import { ExportCredits } from "@/components/export-credits";
import { TurnstileWidget } from "@/components/turnstile-widget";
import { isProfileResponse, loadLastProfile, saveLastProfile } from "@/lib/client/profile-cache";
import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";
import type { ErrorResponse, ProfileResponse, StopReason } from "@/types/instagram";

type Status =
  | "idle"
  | "loadingProfile"
  | "profileReady"
  | "exporting"
  | "exportSucceeded"
  | "exportPartial"
  | "error";

interface ExportResult {
  downloadUrl: string;
  filename: string;
  pagesFetched: number;
  followersExported: number;
  creditsUsed: number;
  partial: boolean;
  stopReason: StopReason;
  pageSizes: number[];
}

const numberFormatter = new Intl.NumberFormat("en-US");

type UsageEvent = "profile_check" | "export_start" | "export_success" | "export_partial" | "export_error";

function trackUsageEvent(name: UsageEvent, properties?: Record<string, string | number | boolean>) {
  try {
    track(name, properties);
  } catch {
    // Analytics must never interrupt profile checks or exports.
  }
}

async function readError(response: Response): Promise<string> {
  try {
    const payload = await response.json() as ErrorResponse;
    return payload.error.message;
  } catch {
    return "The request could not be completed. Please try again.";
  }
}

function getFilename(response: Response, handle: string): string {
  const disposition = response.headers.get("content-disposition") ?? "";
  const match = disposition.match(/filename="([^"]+)"/i);
  return match?.[1] ?? `${handle}-followers.csv`;
}

function stopReasonCopy(reason: StopReason): string {
  if (reason === "max_pages") return "The server export limit was reached.";
  if (reason === "time_budget") return "The export stopped before the server time limit.";
  if (reason === "allowance_limit") return "The available follower row allowance was reached.";
  if (reason === "upstream_error") return "The data provider interrupted the export.";
  return "All available pages were exported.";
}

export function InstagramExporter() {
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<Status>("idle");
  const [profileResponse, setProfileResponse] = useState<ProfileResponse | null>(null);
  const [exportResult, setExportResult] = useState<ExportResult | null>(null);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [turnstileToken, setTurnstileToken] = useState<string | null>(null);
  const [turnstileReset, setTurnstileReset] = useState(0);
  const [turnstileSiteKey, setTurnstileSiteKey] = useState<string | null>(null);
  const [turnstileConfigLoaded, setTurnstileConfigLoaded] = useState(false);
  const [creditsRefreshKey, setCreditsRefreshKey] = useState(0);
  const profileInFlightRef = useRef(false);
  const exportInFlightRef = useRef(false);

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
      setStatus("profileReady");
    }, 0);

    return () => window.clearTimeout(restoreTask);
  }, []);

  useEffect(() => {
    return () => {
      if (exportResult?.downloadUrl) URL.revokeObjectURL(exportResult.downloadUrl);
    };
  }, [exportResult]);

  function clearResult() {
    setProfileResponse(null);
    setExportResult(null);
    setErrorMessage(null);
    setTurnstileToken(null);
    setTurnstileReset((value) => value + 1);
    setStatus("idle");
  }

  function handleInputChange(value: string) {
    setInput(value);
    if (status !== "idle" || profileResponse || exportResult || errorMessage) {
      clearResult();
    }
  }

  async function handleProfileSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileInFlightRef.current) return;
    setErrorMessage(null);
    setExportResult(null);

    let handle: string;
    try {
      handle = normalizeInstagramHandle(input);
    } catch (error) {
      const message = error instanceof InvalidInstagramHandleError
        ? error.message
        : "Enter a valid Instagram username.";
      setErrorMessage(message);
      setStatus("error");
      return;
    }

    setInput(handle);
    setStatus("loadingProfile");
    profileInFlightRef.current = true;
    trackUsageEvent("profile_check");

    try {
      const response = await fetch("/api/instagram/profile", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ handle }),
      });

      if (!response.ok) throw new Error(await readError(response));
      const payload: unknown = await response.json();
      if (!isProfileResponse(payload)) {
        throw new Error("The profile response was invalid. Please try again.");
      }
      setProfileResponse(payload);
      saveLastProfile(payload, window.localStorage);
      setTurnstileToken(null);
      setTurnstileReset((value) => value + 1);
      setStatus("profileReady");
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Profile lookup failed.");
      setStatus("error");
    } finally {
      profileInFlightRef.current = false;
    }
  }

  async function handleExport() {
    if (
      !profileResponse
      || profileResponse.profile.isPrivate
      || !turnstileToken
      || status === "exporting"
      || exportInFlightRef.current
    ) return;

    const token = turnstileToken;
    exportInFlightRef.current = true;
    setTurnstileToken(null);
    setStatus("exporting");
    setErrorMessage(null);
    setExportResult(null);
    trackUsageEvent("export_start");

    try {
      const response = await fetch("/api/instagram/export", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          handle: profileResponse.profile.handle,
          turnstileToken: token,
        }),
      });

      if (!response.ok) throw new Error(await readError(response));
      const blob = await response.blob();
      const partial = response.headers.get("x-export-partial") === "true";
      const result: ExportResult = {
        downloadUrl: URL.createObjectURL(blob),
        filename: getFilename(response, profileResponse.profile.handle),
        pagesFetched: Number(response.headers.get("x-export-pages") ?? 0),
        followersExported: Number(response.headers.get("x-export-followers") ?? 0),
        creditsUsed: Number(response.headers.get("x-export-credits") ?? 0),
        partial,
        stopReason: (response.headers.get("x-export-stop-reason") ?? "complete") as StopReason,
        pageSizes: (response.headers.get("x-export-page-sizes") ?? "")
          .split(",")
          .filter(Boolean)
          .map(Number),
      };
      setExportResult(result);
      setCreditsRefreshKey((value) => value + 1);
      setStatus(partial ? "exportPartial" : "exportSucceeded");
      trackUsageEvent(partial ? "export_partial" : "export_success", {
        pagesFetched: result.pagesFetched,
        followersExported: result.followersExported,
        partial: result.partial,
        stopReason: result.stopReason,
      });
    } catch (error) {
      setErrorMessage(error instanceof Error ? error.message : "Export failed.");
      setStatus("error");
      trackUsageEvent("export_error");
    } finally {
      exportInFlightRef.current = false;
      setTurnstileReset((value) => value + 1);
    }
  }

  const handleTurnstileTokenChange = useCallback((token: string | null) => {
    setTurnstileToken(token);
  }, []);

  const profile = profileResponse?.profile;
  const estimate = profileResponse?.estimate;
  const busy = status === "loadingProfile" || status === "exporting";

  return (
    <div className="mt-7 w-full max-w-xl">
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
            {status === "loadingProfile" ? "Checking profile" : "Try it free"}
          </button>
        </div>
        <p id="handle-help" className="text-sm leading-6 text-[var(--muted)]">
          Start with a free profile check. Followers are not fetched until you confirm.
        </p>
        {errorMessage && (
          <p id="handle-error" role="alert" className="flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]">
            <WarningCircle aria-hidden size={19} weight="fill" className="mt-0.5 shrink-0" />
            {errorMessage}
          </p>
        )}
      </form>

      <ExportCredits refreshKey={creditsRefreshKey} />

      {status === "loadingProfile" && (
        <div aria-live="polite" className="mt-6 animate-pulse rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="h-5 w-32 rounded bg-[var(--surface-strong)]" />
          <div className="mt-5 h-10 w-52 rounded bg-[var(--surface-strong)]" />
          <div className="mt-3 h-4 w-full max-w-sm rounded bg-[var(--surface-strong)]" />
        </div>
      )}

      {profile && estimate && (
        <section aria-live="polite" className="mt-6 overflow-hidden rounded-2xl border border-[var(--line)] bg-[var(--surface)] shadow-[0_18px_60px_var(--shadow)]">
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
              <p className="mt-1 text-xl font-semibold">Up to {estimate.estimatedPages} pages</p>
              <p className="mt-1 text-sm text-[var(--muted)]">
                {estimate.estimatedFollowersCredits} follower credits, {estimate.estimatedTotalCredits} total
              </p>
            </div>
          </div>

          <div className="border-t border-[var(--line)] bg-[var(--surface-strong)] p-5 sm:p-6">
            <p className="text-sm leading-6 text-[var(--muted)]">
              Estimated with {estimate.estimatedPageSize} followers per page and capped at {estimate.maxPages} pages. Actual pages report their own page size and credits.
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
                  disabled={status === "exporting" || !turnstileToken}
                  aria-describedby="turnstile-help"
                  className="focus-ring mt-4 inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--accent)] px-6 py-3.5 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:text-[#101512] sm:w-auto"
                >
                  <Export aria-hidden size={20} weight="bold" />
                  {status === "exporting" ? "Exporting followers" : "Start export"}
                </button>
              </div>
            )}
          </div>
        </section>
      )}

      {status === "exporting" && estimate && (
        <div role="status" className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5">
          <div className="flex items-center gap-3">
            <ArrowDown aria-hidden size={22} className="animate-bounce text-[var(--accent)]" />
            <div>
              <p className="font-semibold">Exporting followers...</p>
              <p className="mt-1 text-sm text-[var(--muted)]">Estimated up to {estimate.estimatedPages} pages. Live page counts are not simulated.</p>
            </div>
          </div>
        </div>
      )}

      {exportResult && (status === "exportSucceeded" || status === "exportPartial") && (
        <section aria-live="polite" className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 shadow-[0_18px_60px_var(--shadow)] sm:p-6">
          <div className="flex items-start gap-3">
            {exportResult.partial
              ? <WarningCircle aria-hidden size={24} weight="fill" className="mt-0.5 shrink-0 text-[var(--accent)]" />
              : <CheckCircle aria-hidden size={24} weight="fill" className="mt-0.5 shrink-0 text-[var(--accent)]" />}
            <div>
              <h2 className="text-lg font-semibold">{exportResult.partial ? "Partial export ready" : "Export ready"}</h2>
              <p className="mt-1 text-sm leading-6 text-[var(--muted)]">{stopReasonCopy(exportResult.stopReason)}</p>
            </div>
          </div>
          <dl className="mt-5 grid grid-cols-2 gap-4 border-t border-[var(--line)] pt-5 sm:grid-cols-3">
            <div><dt className="text-sm text-[var(--muted)]">Pages fetched</dt><dd className="mt-1 text-xl font-semibold">{exportResult.pagesFetched}</dd></div>
            <div><dt className="text-sm text-[var(--muted)]">Followers</dt><dd className="mt-1 text-xl font-semibold">{numberFormatter.format(exportResult.followersExported)}</dd></div>
            <div><dt className="text-sm text-[var(--muted)]">Actual credits</dt><dd className="mt-1 text-xl font-semibold">{exportResult.creditsUsed}</dd></div>
          </dl>
          {exportResult.pageSizes.length > 0 && (
            <p className="mt-4 text-sm text-[var(--muted)]">Reported page sizes: {exportResult.pageSizes.join(", ")}</p>
          )}
          <a
            href={exportResult.downloadUrl}
            download={exportResult.filename}
            className="focus-ring mt-5 inline-flex items-center gap-2 whitespace-nowrap rounded-full bg-[var(--accent)] px-6 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
          >
            <DownloadSimple aria-hidden size={20} weight="bold" />
            Download CSV
          </a>
        </section>
      )}
    </div>
  );
}
