import { afterEach, describe, expect, it, vi } from "vitest";

import { getExportIpHmacSecret } from "@/lib/config";
import {
  hashExportClientIp,
  normalizeClientIp,
  resolveExportClientIp,
  secondsUntilNextUtcDay,
} from "@/lib/security/export-ip-limit";

describe("privacy-preserving export IP limit helpers", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("normalizes IPv4 and equivalent IPv6 representations", () => {
    expect(normalizeClientIp("203.0.113.42")).toBe("203.0.113.42");
    expect(normalizeClientIp("2001:0db8:0000:0000:0000:0000:0000:0001"))
      .toBe("2001:db8::1");
    expect(normalizeClientIp("2001:db8::1")).toBe("2001:db8::1");
    expect(normalizeClientIp("not-an-ip")).toBeNull();
  });

  it("trusts only the Cloudflare connection IP on Workers", () => {
    const env: NodeJS.ProcessEnv = { NODE_ENV: "production", IGEXPORTER_CLOUDFLARE: "1" };
    const request = (cloudflareIp?: string) => new Request("https://example.com", {
      headers: {
        "x-vercel-forwarded-for": "203.0.113.1",
        "x-forwarded-for": "203.0.113.2",
        ...(cloudflareIp ? { "cf-connecting-ip": cloudflareIp } : {}),
      },
    });

    expect(resolveExportClientIp(request("2001:0db8:0:0:0:0:0:1"), env)).toBe("2001:db8::1");
    expect(() => resolveExportClientIp(request(), env))
      .toThrow(expect.objectContaining({ code: "IP_RATE_LIMIT_UNAVAILABLE", status: 503 }));
    expect(() => resolveExportClientIp(request("203.0.113.3, 203.0.113.4"), env)).toThrow();
  });

  it("allows forwarded fallbacks only outside production", () => {
    const request = new Request("http://localhost", {
      headers: { "x-forwarded-for": "198.51.100.20, 10.0.0.1" },
    });
    expect(resolveExportClientIp(request, { NODE_ENV: "test" })).toBe("198.51.100.20");
    expect(() => resolveExportClientIp(request, { NODE_ENV: "production" }))
      .toThrow(expect.objectContaining({ code: "IP_RATE_LIMIT_UNAVAILABLE" }));
  });

  it("creates stable, distinct HMAC hashes without returning the raw IP", () => {
    const secret = "a-dedicated-export-ip-secret";
    const first = hashExportClientIp("203.0.113.42", secret);
    const repeated = hashExportClientIp("203.0.113.42", secret);
    const other = hashExportClientIp("203.0.113.43", secret);

    expect(first).toBe(repeated);
    expect(first).not.toBe(other);
    expect(first).toMatch(/^[0-9a-f]{64}$/);
    expect(first).not.toContain("203.0.113.42");
  });

  it("fails closed when the dedicated HMAC secret is missing", () => {
    vi.stubEnv("EXPORT_IP_HMAC_SECRET", "");
    expect(() => getExportIpHmacSecret())
      .toThrow(expect.objectContaining({ code: "CONFIGURATION_ERROR", status: 503 }));
  });

  it("computes Retry-After to the next UTC midnight", () => {
    expect(secondsUntilNextUtcDay(new Date("2026-09-24T23:59:59.250Z"))).toBe(1);
    expect(secondsUntilNextUtcDay(new Date("2026-09-24T12:00:00.000Z"))).toBe(43_200);
  });
});
