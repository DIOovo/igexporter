const EMAIL_PATTERN = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export const RECOVERY_SUCCESS_TITLE = "Check your email";
export const RECOVERY_SUCCESS_BODY =
  "If the address can be used to restore billing access, you'll receive a secure link shortly.";
export const RECOVERY_NETWORK_ERROR = "Something went wrong. Please try again.";

export function isEmailFormat(value: string): boolean {
  return EMAIL_PATTERN.test(value.trim());
}

// The only field the recovery endpoint accepts is `email`. This keeps the
// request payload free of identity tokens, subject IDs and redirect URLs.
export function buildRecoveryPayload(email: string): { email: string } {
  return { email: email.trim() };
}