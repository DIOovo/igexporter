const exampleAccounts = ["nasa", "nike", "spotify"];

export function InstagramExampleAccounts({
  onPick,
  disabled,
}: {
  onPick: (handle: string) => void;
  disabled?: boolean;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2 text-xs">
      <span className="text-[var(--muted)]">Example accounts</span>
      {exampleAccounts.map((handle) => (
        <button key={handle} type="button" disabled={disabled} onClick={() => onPick(handle)} className="focus-ring min-h-8 rounded-full border border-[var(--line)] px-2.5 font-semibold text-[var(--accent)] hover:border-[var(--accent)] disabled:opacity-50">
          @{handle}
        </button>
      ))}
    </div>
  );
}
