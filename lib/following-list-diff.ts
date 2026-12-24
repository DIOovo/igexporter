import { InvalidInstagramHandleError, normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";

export function parseFollowingList(input: string): { usernames: Set<string>; invalidLine: number | null } {
  const usernames = new Set<string>();
  const lines = input.split(/\r?\n/);
  for (const [index, line] of lines.entries()) {
    if (!line.trim()) continue;
    try {
      usernames.add(normalizeInstagramHandle(line).toLowerCase());
    } catch (error) {
      if (!(error instanceof InvalidInstagramHandleError)) throw error;
      return { usernames, invalidLine: index + 1 };
    }
  }
  return { usernames, invalidLine: null };
}

export function compareFollowingLists(earlier: ReadonlySet<string>, later: ReadonlySet<string>) {
  return {
    added: [...later].filter((name) => !earlier.has(name)),
    gone: [...earlier].filter((name) => !later.has(name)),
    stayed: [...later].filter((name) => earlier.has(name)),
  };
}
