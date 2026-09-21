import { WarningCircle } from "@phosphor-icons/react";

import { LIVE_DATA_UNAVAILABLE_TITLE } from "@/lib/client/live-data-unavailable";

export function LiveDataUnavailableNotice({
  id,
  savedHistoryAvailable = false,
}: {
  id?: string;
  savedHistoryAvailable?: boolean;
}) {
  return (
    <div
      id={id}
      role="alert"
      className="mt-4 rounded-xl border border-[var(--line)] bg-[var(--surface-strong)] p-4 text-left"
    >
      <div className="flex items-start gap-3">
        <WarningCircle
          aria-hidden
          size={21}
          weight="duotone"
          className="mt-0.5 shrink-0 text-[var(--accent)]"
        />
        <div>
          <p className="font-semibold text-[var(--text)]">{LIVE_DATA_UNAVAILABLE_TITLE}</p>
          <p className="mt-1 text-sm leading-6 text-[var(--muted)]">
            {savedHistoryAvailable
              ? "Live checks are temporarily paused while our data provider recovers. Your saved tracking history is still available."
              : "Live data checks are temporarily paused."}
          </p>
          <p className="mt-1 text-sm leading-6 text-[var(--muted)]">Please try again later.</p>
        </div>
      </div>
    </div>
  );
}
