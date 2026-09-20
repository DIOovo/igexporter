import type { FollowingViewerRow } from "@/lib/following-viewer/types";

const FORMULA_PREFIX = /^[\s]*[=+\-@]/;

function csvCell(value: string | boolean | undefined) {
  const raw = value === undefined ? "" : String(value);
  const safe = FORMULA_PREFIX.test(raw) ? `'${raw}` : raw;
  return `"${safe.replaceAll('"', '""')}"`;
}

export function generateFollowingViewerCsv(rows: FollowingViewerRow[]) {
  const header = ["username", "full_name", "verified", "profile_url"]
    .map(csvCell)
    .join(",");
  const lines = rows.map((row) =>
    [row.username, row.fullName, row.isVerified, row.profileUrl].map(csvCell).join(","),
  );
  return [header, ...lines].join("\r\n");
}
