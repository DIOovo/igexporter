import { existsSync } from "node:fs";
import { loadEnvFile } from "node:process";

const SOCIALCRAWL_BASE_URL = "https://www.socialcrawl.dev/v1";
const REQUEST_TIMEOUT_MS = 8_000;
const HANDLES = ["nasa", "natgeo"];
const FOLLOWERS_PAGES_PER_HANDLE = 3;

for (const envFile of [".env.development.local", ".env.local", ".env"]) {
  if (existsSync(envFile)) loadEnvFile(envFile);
}

const apiKey = process.env.SOCIALCRAWL_API_KEY?.trim();
if (!apiKey) {
  console.error("Missing required environment variable: SOCIALCRAWL_API_KEY");
  process.exit(1);
}

function isRecord(value) {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function optionalFiniteNumber(record, key) {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : undefined;
}

function optionalBoolean(record, key) {
  return typeof record[key] === "boolean" ? record[key] : undefined;
}

async function requestJson(path, handle, requestLabel) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);

  try {
    const response = await fetch(new URL(`${SOCIALCRAWL_BASE_URL}${path}`), {
      method: "GET",
      headers: {
        Accept: "application/json",
        "Cache-Control": "no-cache",
        Pragma: "no-cache",
        "x-api-key": apiKey,
      },
      cache: "no-store",
      signal: controller.signal,
    });

    let payload;
    try {
      payload = await response.json();
    } catch {
      throw new Error(`${handle} ${requestLabel}: response was not valid JSON`);
    }

    if (!response.ok) {
      throw new Error(`${handle} ${requestLabel}: upstream HTTP ${response.status}`);
    }
    if (!isRecord(payload) || payload.success !== true) {
      throw new Error(`${handle} ${requestLabel}: upstream success was not true`);
    }

    return payload;
  } finally {
    clearTimeout(timeout);
  }
}

function parseProfile(payload, handle) {
  if (!isRecord(payload.data) || !isRecord(payload.data.author)) {
    throw new Error(`${handle} profile: missing data.author`);
  }

  const followers = optionalFiniteNumber(payload.data.author, "followers");
  const isPrivate = optionalBoolean(payload.data.author, "private");
  if (followers === undefined || isPrivate === undefined) {
    throw new Error(`${handle} profile: missing numeric followers or boolean private`);
  }
  if (isPrivate) {
    throw new Error(`${handle} profile: account is private; followers pagination was not requested`);
  }

  return {
    handle,
    followers,
    creditsUsed: optionalFiniteNumber(payload, "credits_used"),
    creditsRemaining: optionalFiniteNumber(payload, "credits_remaining"),
    cached: optionalBoolean(payload, "cached"),
  };
}

function parseFollowersPage(payload, handle, pageNumber) {
  if (!isRecord(payload.data) || !Array.isArray(payload.data.items)) {
    throw new Error(`${handle} followers page ${pageNumber}: missing data.items array`);
  }
  if (!isRecord(payload.pagination)) {
    throw new Error(`${handle} followers page ${pageNumber}: missing pagination object`);
  }

  const pageSize = optionalFiniteNumber(payload.pagination, "page_size");
  const hasMore = optionalBoolean(payload.pagination, "has_more");
  const nextCursor = typeof payload.pagination.next_cursor === "string" && payload.pagination.next_cursor.length > 0
    ? payload.pagination.next_cursor
    : undefined;

  if (pageSize === undefined || hasMore === undefined) {
    throw new Error(`${handle} followers page ${pageNumber}: invalid page_size or has_more`);
  }
  if (pageNumber < FOLLOWERS_PAGES_PER_HANDLE && (!hasMore || !nextCursor)) {
    throw new Error(`${handle} followers page ${pageNumber}: cannot continue to the required next page`);
  }

  return {
    handle,
    pageNumber,
    itemsLength: payload.data.items.length,
    pageSize,
    hasMore,
    hasNextCursor: Boolean(nextCursor),
    nextCursor,
    creditsUsed: optionalFiniteNumber(payload, "credits_used"),
    creditsRemaining: optionalFiniteNumber(payload, "credits_remaining"),
    cached: optionalBoolean(payload, "cached"),
    dropped: optionalFiniteNumber(payload.data, "dropped"),
  };
}

function formatOptional(value) {
  return value === undefined ? "absent" : String(value);
}

function printProfile(profile) {
  console.log(`\nAccount: ${profile.handle}`);
  console.log(`Profile followers: ${profile.followers}`);
  console.log(`Profile credits_used: ${formatOptional(profile.creditsUsed)}`);
  console.log(`Profile credits_remaining: ${formatOptional(profile.creditsRemaining)}`);
  console.log(`Profile cached: ${formatOptional(profile.cached)}`);
}

function printPage(page) {
  console.log(`\nPage ${page.pageNumber}`);
  console.log(`data.items.length: ${page.itemsLength}`);
  console.log(`pagination.page_size: ${page.pageSize}`);
  console.log(`pagination.has_more: ${page.hasMore}`);
  console.log(`pagination.next_cursor: ${page.hasNextCursor ? "yes" : "no"}`);
  console.log(`credits_used: ${formatOptional(page.creditsUsed)}`);
  console.log(`credits_remaining: ${formatOptional(page.creditsRemaining)}`);
  console.log(`cached: ${formatOptional(page.cached)}`);
  console.log(`data.dropped: ${formatOptional(page.dropped)}`);
}

async function run() {
  const results = [];

  console.log("SocialCrawl followers pagination live validation");
  console.log("Cache-Control: no-cache: yes");
  console.log(`Accounts: ${HANDLES.join(", ")}`);
  console.log(`Followers pages per account: ${FOLLOWERS_PAGES_PER_HANDLE}`);

  for (const handle of HANDLES) {
    const profileQuery = new URLSearchParams({ handle });
    const profilePayload = await requestJson(
      `/instagram/profile?${profileQuery.toString()}`,
      handle,
      "profile",
    );
    const profile = parseProfile(profilePayload, handle);
    printProfile(profile);

    const pages = [];
    let cursor;

    for (let pageNumber = 1; pageNumber <= FOLLOWERS_PAGES_PER_HANDLE; pageNumber += 1) {
      const query = new URLSearchParams({ handle });
      if (cursor !== undefined) query.set("cursor", cursor);

      const payload = await requestJson(
        `/instagram/followers?${query.toString()}`,
        handle,
        `followers page ${pageNumber}`,
      );
      const page = parseFollowersPage(payload, handle, pageNumber);
      pages.push(page);
      printPage(page);
      cursor = page.nextCursor;
    }

    results.push({ profile, pages });
  }

  console.log("\nSummary");
  for (const result of results) {
    console.log(`${result.profile.handle}:`);
    console.log(`  rows = [${result.pages.map((page) => page.itemsLength).join(", ")}]`);
    console.log(`  page_size = [${result.pages.map((page) => page.pageSize).join(", ")}]`);
  }

  const reportedCreditsUsed = results.reduce(
    (total, result) => total
      + (result.profile.creditsUsed ?? 0)
      + result.pages.reduce((pageTotal, page) => pageTotal + (page.creditsUsed ?? 0), 0),
    0,
  );
  console.log(`Reported total credits_used: ${reportedCreditsUsed}`);
}

run().catch((error) => {
  const message = error instanceof Error ? error.message : "Unknown validation error";
  console.error(`Validation failed: ${message}`);
  process.exitCode = 1;
});
