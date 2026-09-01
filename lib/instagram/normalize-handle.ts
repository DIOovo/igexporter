const BLOCKED_PROFILE_PATHS = new Set([
  "p",
  "reel",
  "reels",
  "stories",
  "explore",
  "accounts",
  "direct",
]);

const HANDLE_PATTERN = /^[A-Za-z0-9._]{1,30}$/;

export class InvalidInstagramHandleError extends Error {
  constructor(message = "Enter a valid Instagram username or profile URL.") {
    super(message);
    this.name = "InvalidInstagramHandleError";
  }
}

export function normalizeInstagramHandle(input: unknown): string {
  if (typeof input !== "string") {
    throw new InvalidInstagramHandleError();
  }

  let value = input.trim();
  if (!value) {
    throw new InvalidInstagramHandleError("Instagram username is required.");
  }

  const looksLikeUrl = /^https?:\/\//i.test(value) || /^(www\.)?instagram\.com\//i.test(value);

  if (looksLikeUrl) {
    const urlValue = /^https?:\/\//i.test(value) ? value : `https://${value}`;
    let url: URL;

    try {
      url = new URL(urlValue);
    } catch {
      throw new InvalidInstagramHandleError();
    }

    const hostname = url.hostname.toLowerCase().replace(/^www\./, "");
    if (hostname !== "instagram.com") {
      throw new InvalidInstagramHandleError("Only Instagram profile URLs are supported.");
    }

    const segments = url.pathname.split("/").filter(Boolean);
    if (segments.length !== 1 || BLOCKED_PROFILE_PATHS.has(segments[0].toLowerCase())) {
      throw new InvalidInstagramHandleError("Enter an Instagram profile URL, not a post or story URL.");
    }

    value = segments[0];
  } else {
    value = value.replace(/^@+/, "");
  }

  if (!HANDLE_PATTERN.test(value) || value.startsWith(".") || value.endsWith(".")) {
    throw new InvalidInstagramHandleError();
  }

  return value;
}
