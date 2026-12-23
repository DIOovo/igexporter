import type { InstagramFollower } from "@/types/instagram";

const COLUMNS = [
  "username",
  "full_name",
  "followers_count",
  "profile_url",
  "avatar_url",
  "verified",
  "instagram_user_id",
  "is_private",
] as const;

function protectFormula(value: string): string {
  return /^[\t\r ]*[=+\-@]/.test(value) ? `'${value}` : value;
}

function escapeCsv(value: string | number | boolean | undefined): string {
  if (value === undefined) return "";
  const safe = protectFormula(String(value));
  return /[",\r\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

export function generateFollowersCsv(followers: InstagramFollower[]): string {
  const rows = followers.map((follower) => [
    follower.username,
    follower.fullName,
    follower.followersCount,
    follower.profileUrl,
    follower.avatarUrl,
    follower.verified,
    follower.instagramUserId,
    follower.isPrivate,
  ].map(escapeCsv).join(","));

  return `\uFEFF${[COLUMNS.join(","), ...rows].join("\r\n")}\r\n`;
}

export const FOLLOWERS_CSV_COLUMNS = COLUMNS;
