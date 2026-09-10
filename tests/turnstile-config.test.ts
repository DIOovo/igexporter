import { afterEach, beforeEach, describe, expect, it } from "vitest";

import {
  resolvePublicTurnstileConfig,
} from "@/lib/client/turnstile-config";
import { GET } from "@/app/api/turnstile/config/route";
import { getTurnstileSecretKey } from "@/lib/config";
import type { AppError } from "@/lib/socialcrawl/errors";

const TURNSTILE_ENV_KEYS = [
  "NEXT_PUBLIC_TURNSTILE_ENVIRONMENT",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY_TEST",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY_PROD",
  "NEXT_PUBLIC_TURNSTILE_SITE_KEY",
  "TURNSTILE_SECRET_KEY_TEST",
  "TURNSTILE_SECRET_KEY_PROD",
  "TURNSTILE_SECRET_KEY",
] as const;

const originalEnvironment = Object.fromEntries(
  TURNSTILE_ENV_KEYS.map((key) => [key, process.env[key]]),
);

function clearTurnstileServerEnvironment() {
  for (const key of TURNSTILE_ENV_KEYS) delete process.env[key];
}

describe("public Turnstile configuration", () => {
  it("selects the TEST Site Key", () => {
    expect(resolvePublicTurnstileConfig({
      selector: "test",
      testSiteKey: "test-site-key",
      prodSiteKey: "prod-site-key",
      legacySiteKey: "legacy-site-key",
    })).toEqual({
      environment: "test",
      siteKey: "test-site-key",
      configurationError: false,
    });
  });

  it("selects the PROD Site Key", () => {
    expect(resolvePublicTurnstileConfig({
      selector: "prod",
      testSiteKey: "test-site-key",
      prodSiteKey: "prod-site-key",
      legacySiteKey: "legacy-site-key",
    })).toEqual({
      environment: "prod",
      siteKey: "prod-site-key",
      configurationError: false,
    });
  });

  it("uses the legacy Site Key only when the selector is unset", () => {
    expect(resolvePublicTurnstileConfig({
      legacySiteKey: "legacy-site-key",
    })).toEqual({
      environment: "legacy",
      siteKey: "legacy-site-key",
      configurationError: false,
    });
  });

  it("reports a configuration failure for an invalid selector", () => {
    expect(resolvePublicTurnstileConfig({
      selector: "development",
      testSiteKey: "test-site-key",
      prodSiteKey: "prod-site-key",
      legacySiteKey: "legacy-site-key",
    })).toEqual({
      environment: null,
      siteKey: null,
      configurationError: true,
    });
  });

  it("does not fall back when TEST is selected without a TEST Site Key", () => {
    expect(resolvePublicTurnstileConfig({
      selector: "test",
      prodSiteKey: "prod-site-key",
      legacySiteKey: "legacy-site-key",
    })).toMatchObject({
      environment: "test",
      siteKey: null,
      configurationError: true,
    });
  });

  it("does not fall back when PROD is selected without a PROD Site Key", () => {
    expect(resolvePublicTurnstileConfig({
      selector: "prod",
      testSiteKey: "test-site-key",
      legacySiteKey: "legacy-site-key",
    })).toMatchObject({
      environment: "prod",
      siteKey: null,
      configurationError: true,
    });
  });
});

describe("server Turnstile configuration", () => {
  beforeEach(() => {
    clearTurnstileServerEnvironment();
  });

  afterEach(() => {
    clearTurnstileServerEnvironment();
    for (const key of TURNSTILE_ENV_KEYS) {
      const value = originalEnvironment[key];
      if (value !== undefined) process.env[key] = value;
    }
  });

  it("selects the TEST Secret", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_ENVIRONMENT = "test";
    process.env.TURNSTILE_SECRET_KEY_TEST = "test-secret";
    process.env.TURNSTILE_SECRET_KEY_PROD = "prod-secret";
    process.env.TURNSTILE_SECRET_KEY = "legacy-secret";

    expect(getTurnstileSecretKey()).toBe("test-secret");
  });

  it("selects the PROD Secret", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_ENVIRONMENT = "prod";
    process.env.TURNSTILE_SECRET_KEY_TEST = "test-secret";
    process.env.TURNSTILE_SECRET_KEY_PROD = "prod-secret";
    process.env.TURNSTILE_SECRET_KEY = "legacy-secret";

    expect(getTurnstileSecretKey()).toBe("prod-secret");
  });

  it("uses the legacy Secret only when the selector is unset", () => {
    process.env.TURNSTILE_SECRET_KEY = "legacy-secret";

    expect(getTurnstileSecretKey()).toBe("legacy-secret");
  });

  it("fails closed when TEST is selected without a TEST Secret", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_ENVIRONMENT = "test";
    process.env.TURNSTILE_SECRET_KEY_PROD = "prod-secret";
    process.env.TURNSTILE_SECRET_KEY = "legacy-secret";

    expect(() => getTurnstileSecretKey()).toThrowError(
      expect.objectContaining({ code: "CONFIGURATION_ERROR" } satisfies Partial<AppError>),
    );
  });

  it("fails closed when PROD is selected without a PROD Secret", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_ENVIRONMENT = "prod";
    process.env.TURNSTILE_SECRET_KEY_TEST = "test-secret";
    process.env.TURNSTILE_SECRET_KEY = "legacy-secret";

    expect(() => getTurnstileSecretKey()).toThrowError(
      expect.objectContaining({ code: "CONFIGURATION_ERROR" } satisfies Partial<AppError>),
    );
  });

  it("fails closed for an invalid selector", () => {
    process.env.NEXT_PUBLIC_TURNSTILE_ENVIRONMENT = "development";
    process.env.TURNSTILE_SECRET_KEY_TEST = "test-secret";
    process.env.TURNSTILE_SECRET_KEY_PROD = "prod-secret";
    process.env.TURNSTILE_SECRET_KEY = "legacy-secret";

    expect(() => getTurnstileSecretKey()).toThrowError(
      expect.objectContaining({ code: "CONFIGURATION_ERROR" } satisfies Partial<AppError>),
    );
  });
});

describe("runtime public Turnstile configuration", () => {
  beforeEach(() => {
    clearTurnstileServerEnvironment();
  });

  afterEach(() => {
    clearTurnstileServerEnvironment();
    for (const key of TURNSTILE_ENV_KEYS) {
      const value = originalEnvironment[key];
      if (value !== undefined) process.env[key] = value;
    }
  });

  it("returns the legacy public Site Key from the server runtime", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "legacy-site-key";

    const response = await GET();

    expect(response.status).toBe(200);
    expect(response.headers.get("cache-control")).toContain("no-store");
    expect(await response.json()).toEqual({ siteKey: "legacy-site-key" });
  });

  it("keeps explicit PROD selection fail-closed without the PROD Site Key", async () => {
    process.env.NEXT_PUBLIC_TURNSTILE_ENVIRONMENT = "prod";
    process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY = "legacy-site-key";

    const response = await GET();

    expect(response.status).toBe(503);
    expect(await response.json()).toEqual({
      error: { code: "TURNSTILE_NOT_CONFIGURED" },
    });
  });
});
