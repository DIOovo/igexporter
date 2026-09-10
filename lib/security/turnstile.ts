import "server-only";

import { TURNSTILE_TIMEOUT_MS } from "@/lib/config";
import { TURNSTILE_EXPORT_ACTION } from "@/lib/security/turnstile-shared";
import { AppError } from "@/lib/socialcrawl/errors";

const TURNSTILE_SITEVERIFY_URL = "https://challenges.cloudflare.com/turnstile/v0/siteverify";
const MAX_TURNSTILE_TOKEN_LENGTH = 2_048;

export { TURNSTILE_EXPORT_ACTION };

interface VerifyTurnstileOptions {
  expectedAction?: string;
  remoteIp?: string;
}

interface VerifyTurnstileDependencies {
  fetchImpl?: typeof fetch;
  timeoutMs?: number;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

export async function verifyTurnstileToken(
  rawToken: unknown,
  secretKey: string,
  options: VerifyTurnstileOptions = {},
  dependencies: VerifyTurnstileDependencies = {},
): Promise<void> {
  if (typeof rawToken !== "string" || !rawToken.trim()) {
    throw new AppError("BOT_VERIFICATION_REQUIRED", 400);
  }

  const token = rawToken.trim();
  if (token.length > MAX_TURNSTILE_TOKEN_LENGTH) {
    throw new AppError("BOT_VERIFICATION_FAILED", 400);
  }

  if (!secretKey.trim()) {
    throw new AppError("CONFIGURATION_ERROR", 503);
  }

  const body = new URLSearchParams({
    secret: secretKey,
    response: token,
  });
  if (options.remoteIp) body.set("remoteip", options.remoteIp);

  const controller = new AbortController();
  const timeout = setTimeout(
    () => controller.abort(),
    dependencies.timeoutMs ?? TURNSTILE_TIMEOUT_MS,
  );

  try {
    const response = await (dependencies.fetchImpl ?? fetch)(TURNSTILE_SITEVERIFY_URL, {
      method: "POST",
      headers: {
        Accept: "application/json",
        "Content-Type": "application/x-www-form-urlencoded",
      },
      body,
      cache: "no-store",
      signal: controller.signal,
    });

    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      payload = undefined;
    }

    if (!response.ok || !isRecord(payload) || typeof payload.success !== "boolean") {
      throw new AppError("BOT_VERIFICATION_FAILED", 503);
    }

    if (!payload.success) {
      console.error("Turnstile siteverify rejected verification", {
        success: payload.success,
        "error-codes": Array.isArray(payload["error-codes"])
          ? payload["error-codes"].filter((code): code is string => typeof code === "string")
          : [],
        action: typeof payload.action === "string" ? payload.action : null,
        hostname: typeof payload.hostname === "string" ? payload.hostname : null,
      });
      throw new AppError("BOT_VERIFICATION_FAILED", 403);
    }

    if (options.expectedAction && payload.action !== options.expectedAction) {
      throw new AppError("BOT_VERIFICATION_FAILED", 403);
    }
  } catch (error) {
    if (error instanceof AppError) throw error;
    throw new AppError("BOT_VERIFICATION_FAILED", 503, { cause: error });
  } finally {
    clearTimeout(timeout);
  }
}
