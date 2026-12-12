"use client";

import { useEffect, useState } from "react";

interface Settings {
  available: boolean;
  enabled: boolean;
  canReceiveEmails: boolean;
  handle: string | null;
}

interface Props {
  snapshotId?: string;
}

export function WeeklyTrackingSettings({ snapshotId }: Props) {
  const [settings, setSettings] = useState<Settings | null>(null);
  const [working, setWorking] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    const controller = new AbortController();
    fetch("/api/tracking/weekly", { cache: "no-store", signal: controller.signal })
      .then(async (response) => {
        if (!response.ok) throw new Error();
        const payload = await response.json() as Settings;
        if (!controller.signal.aborted) setSettings(payload);
      })
      .catch(() => {
        if (!controller.signal.aborted) setError("Could not load weekly check settings.");
      });
    return () => controller.abort();
  }, [snapshotId]);

  if ((!snapshotId && !settings?.enabled) || (settings && !settings.available)) return null;
  const enabled = settings?.enabled ?? false;

  async function update() {
    if (working || (!enabled && !snapshotId)) return;
    setWorking(true);
    setError(null);
    try {
      const response = await fetch("/api/tracking/weekly", enabled ? { method: "DELETE" } : {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ snapshotId }),
      });
      const payload = await response.json() as { enabled?: boolean; error?: string };
      if (!response.ok) throw new Error(payload.error || "Could not update weekly checks.");
      const refreshed = await fetch("/api/tracking/weekly", { cache: "no-store" });
      if (refreshed.ok) {
        setSettings(await refreshed.json() as Settings);
      } else {
        setSettings((current) => current && { ...current, enabled: !enabled, handle: null });
      }
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Could not update weekly checks.");
    } finally {
      setWorking(false);
    }
  }

  return (
    <section aria-label="Weekly checks" className="mt-5 rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-5 text-left">
      <p className="font-semibold">{enabled ? "Weekly checks on" : "Weekly checks"}{enabled && settings?.handle ? ` for @${settings.handle}` : ""}</p>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">
        Check one tracked profile every week. We email your verified purchase address if two complete snapshots show that someone unfollowed.
      </p>
      {settings && (enabled || settings.canReceiveEmails) ? (
        <button
          type="button"
          disabled={working}
          onClick={() => void update()}
          className="focus-ring mt-3 min-h-11 rounded-lg border border-[var(--line)] px-4 text-sm font-semibold disabled:opacity-60"
        >
          {working ? "Saving…" : enabled ? "Turn off weekly checks" : "Turn on weekly checks"}
        </button>
      ) : settings ? (
        <p className="mt-3 text-sm leading-6 text-[var(--muted)]">
          Verify your purchase email to turn on reminders.{" "}
          <a href="#tracking-restore-access" className="focus-ring text-[var(--accent)] underline">Restore access</a>
        </p>
      ) : null}
      {error && <p role="alert" className="mt-2 text-sm text-[var(--danger)]">{error}</p>}
    </section>
  );
}
