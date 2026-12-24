"use client";

import { useState, type FormEvent } from "react";

import { compareFollowingLists, parseFollowingList } from "@/lib/following-list-diff";

const sides = [
  { key: "earlier", label: "Earlier list" },
  { key: "later", label: "Later list" },
] as const;

const groups = [
  { key: "added", label: "New to the later list" },
  { key: "gone", label: "Gone from the later list" },
  { key: "stayed", label: "Stayed in both" },
] as const;

const buttonClass = "focus-ring min-h-9 rounded-lg border border-[var(--line)] px-3 text-sm font-semibold hover:border-[var(--accent)]";

export function FollowingListComparison({ visibleUsernames }: { visibleUsernames: string[] }) {
  const [lists, setLists] = useState({ earlier: "", later: "" });
  const [results, setResults] = useState<ReturnType<typeof compareFollowingLists> | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [copyMessage, setCopyMessage] = useState("");

  function changeList(side: keyof typeof lists, value: string) {
    setLists((previous) => ({ ...previous, [side]: value }));
    setResults(null);
    setError(null);
    setCopyMessage("");
  }

  function compare(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const earlier = parseFollowingList(lists.earlier);
    const later = parseFollowingList(lists.later);
    if (earlier.invalidLine !== null || later.invalidLine !== null) {
      const position = earlier.invalidLine !== null
        ? `earlier list, line ${earlier.invalidLine}`
        : `later list, line ${later.invalidLine}`;
      setError(`Enter one Instagram username or profile link per line. Check the ${position}.`);
      return;
    }
    if (!earlier.usernames.size || !later.usernames.size) {
      setError("Enter at least one username in each list.");
      return;
    }
    setError(null);
    setCopyMessage("");
    setResults(compareFollowingLists(earlier.usernames, later.usernames));
  }

  async function copyResults() {
    if (!results) return;
    const output = groups.map(({ key, label }) => [label, ...results[key]].join("\n")).join("\n\n");
    try {
      await navigator.clipboard.writeText(output);
      setCopyMessage("Comparison copied.");
    } catch {
      setCopyMessage("Clipboard access is unavailable. Select and copy the usernames below.");
    }
  }

  return (
    <section id="following-list-comparison" aria-labelledby="following-list-comparison-heading" className="mt-7 scroll-mt-24 border-t border-[var(--line)] pt-6">
      <h2 id="following-list-comparison-heading" className="text-lg font-semibold">Compare two following lists</h2>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Use two lists from the same public account. Paste one username or Instagram profile link per line. The comparison runs in your browser.</p>
      <p className="mt-2 text-sm leading-6 text-[var(--muted)]">Results show differences between the supplied lists. Missing rows and username changes can affect the results. Follow dates are unavailable.</p>
      <form onSubmit={compare} className="mt-4">
        <div className="grid gap-4 sm:grid-cols-2">
          {sides.map(({ key, label }) => (
            <div key={key} className="min-w-0">
              <label htmlFor={`following-list-${key}`} className="text-sm font-semibold">{label}</label>
              <textarea id={`following-list-${key}`} rows={5} maxLength={500_000} value={lists[key]} onChange={(event) => changeList(key, event.target.value)} spellCheck={false} className="focus-ring mt-2 block w-full resize-y rounded-xl border border-[var(--line)] bg-[var(--background)] p-3 text-sm" />
              {visibleUsernames.length > 0 && (
                <button type="button" className={`mt-2 ${buttonClass}`} onClick={() => changeList(key, visibleUsernames.join("\n"))}>Use visible rows<span className="sr-only"> for the {label.toLowerCase()}</span></button>
              )}
            </div>
          ))}
        </div>
        <button type="submit" className={`mt-4 ${buttonClass}`}>Compare lists</button>
        {error && <p role="alert" className="mt-3 text-sm text-[var(--danger)]">{error}</p>}
      </form>
      {results && (
        <div className="mt-4">
          <div className="flex flex-wrap items-center gap-3">
            <button type="button" className={buttonClass} onClick={copyResults}>Copy results</button>
            <p role="status" className="text-xs text-[var(--muted)]">{copyMessage}</p>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-3" aria-label="Comparison results">
            {groups.map(({ key, label }) => (
              <div key={key} className="min-w-0 rounded-xl border border-[var(--line)] p-3">
                <h3 className="text-sm font-semibold">{label} ({results[key].length.toLocaleString()})</h3>
                {results[key].length > 0 && <textarea aria-label={label} value={results[key].join("\n")} readOnly rows={4} className="focus-ring mt-2 block w-full resize-y rounded-md bg-[var(--background)] p-2 text-xs" />}
              </div>
            ))}
          </div>
        </div>
      )}
    </section>
  );
}
