import "server-only";

import { createHmac } from "node:crypto";
import { isIP } from "node:net";

import { AppError } from "@/lib/socialcrawl/errors";

function firstForwardedAddress(value: string | null): string | null {
  if (!value) return null;
  const first = value.split(",", 1)[0]?.trim();
  return first || null;
}

export function normalizeClientIp(rawIp: string): string | null {
  const candidate = rawIp.trim();
  const version = isIP(candidate);
  if (version === 4) return candidate;
  if (version !== 6) return null;

  // WHATWG URL parsing uses Node's standards-compliant IPv6 parser and emits
  // one canonical compressed representation, so equivalent IPv6 strings hash
  // to the same value without maintaining a custom parser.
  try {
    const hostname = new URL(`http://[${candidate}]/`).hostname;
    return hostname.slice(1, -1).toLowerCase();
  } catch {
    return null;
  }
}

function normalizedHeaderIp(value: string | null): string | null {
  const address = firstForwardedAddress(value);
  return address ? normalizeClientIp(address) : null;
}

export function resolveExportClientIp(
  request: Request,
  environment: NodeJS.ProcessEnv = process.env,
): string {
  if (environment.IGEXPORTER_CLOUDFLARE === "1") {
    const edgeIp = normalizeClientIp(request.headers.get("cf-connecting-ip") ?? "");
    if (edgeIp) return edgeIp;
    throw new AppError("IP_RATE_LIMIT_UNAVAILABLE", 503);
  }

  if (environment.NODE_ENV === "production") {
    throw new AppError("IP_RATE_LIMIT_UNAVAILABLE", 503);
  }

  // Development/test-only fallbacks. Production never trusts these headers.
  const localIp = normalizedHeaderIp(request.headers.get("x-forwarded-for"))
    ?? normalizedHeaderIp(request.headers.get("x-real-ip"));
  if (!localIp) throw new AppError("IP_RATE_LIMIT_UNAVAILABLE", 503);
  return localIp;
}

export function hashExportClientIp(normalizedIp: string, secret: string): string {
  if (!secret.trim()) throw new AppError("CONFIGURATION_ERROR", 503);
  return createHmac("sha256", secret).update(normalizedIp).digest("hex");
}

export function secondsUntilNextUtcDay(now: Date = new Date()): number {
  const nextMidnight = Date.UTC(
    now.getUTCFullYear(),
    now.getUTCMonth(),
    now.getUTCDate() + 1,
  );
  return Math.max(1, Math.ceil((nextMidnight - now.getTime()) / 1_000));
}
