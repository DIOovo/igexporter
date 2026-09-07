import {
  parseTurnstileEnvironment,
  type TurnstileEnvironment,
} from "@/lib/security/turnstile-environment";

interface PublicTurnstileEnvironmentValues {
  selector?: string;
  testSiteKey?: string;
  prodSiteKey?: string;
  legacySiteKey?: string;
}

export interface PublicTurnstileConfig {
  environment: TurnstileEnvironment | null;
  siteKey: string | null;
  configurationError: boolean;
}

function normalizeSiteKey(value: string | undefined): string | null {
  const siteKey = value?.trim();
  return siteKey || null;
}

export function resolvePublicTurnstileConfig(
  values: PublicTurnstileEnvironmentValues,
): PublicTurnstileConfig {
  const environment = parseTurnstileEnvironment(values.selector);
  if (!environment) {
    return { environment: null, siteKey: null, configurationError: true };
  }

  const siteKey = environment === "test"
    ? normalizeSiteKey(values.testSiteKey)
    : environment === "prod"
      ? normalizeSiteKey(values.prodSiteKey)
      : normalizeSiteKey(values.legacySiteKey);

  return {
    environment,
    siteKey,
    configurationError: siteKey === null,
  };
}

export function getPublicTurnstileConfig(): PublicTurnstileConfig {
  return resolvePublicTurnstileConfig({
    selector: process.env.NEXT_PUBLIC_TURNSTILE_ENVIRONMENT,
    testSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY_TEST,
    prodSiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY_PROD,
    legacySiteKey: process.env.NEXT_PUBLIC_TURNSTILE_SITE_KEY,
  });
}
