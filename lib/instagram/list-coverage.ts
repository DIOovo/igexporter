import "server-only";

export type InstagramListPageCoverage = {
  dropped?: number;
  total?: number;
};

export function readInstagramListPageCoverage(data: unknown): InstagramListPageCoverage {
  if (typeof data !== "object" || data === null || Array.isArray(data)) return {};
  const { dropped, total } = data as Record<string, unknown>;
  return {
    ...(typeof dropped === "number" && Number.isSafeInteger(dropped) && dropped >= 0 ? { dropped } : {}),
    ...(typeof total === "number" && Number.isSafeInteger(total) && total >= 0 ? { total } : {}),
  };
}
