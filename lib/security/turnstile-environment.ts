export type TurnstileEnvironment = "legacy" | "test" | "prod";

export function parseTurnstileEnvironment(
  rawEnvironment: string | undefined,
): TurnstileEnvironment | null {
  const environment = rawEnvironment?.trim();

  if (!environment) return "legacy";
  if (environment === "test" || environment === "prod") return environment;
  return null;
}
