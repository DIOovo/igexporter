import "server-only";

import type { User } from "@supabase/supabase-js";

import { createEmailIdentityHmac } from "@/lib/billing/customer-identity";
import type { BillingStore } from "@/lib/billing/store";

const MAX_EMAIL_LENGTH = 254;
const LOCAL_PART = /^[^\s@]+$/;
const DOMAIN_LABEL = /^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/i;

export interface RecoveryAuth {
  signInWithOtp(input: {
    email: string;
    options: { emailRedirectTo: string; shouldCreateUser: boolean };
  }): Promise<{ error: unknown }>;
  exchangeCodeForSession(code: string, options?: { flowId?: string }): Promise<{ error: unknown }>;
  getUser(): Promise<{ data: { user: User | null }; error: unknown }>;
  signOut(options: { scope: "local" }): Promise<{ error: unknown }>;
}

export function parseRecoveryEmail(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const email = value.trim();
  if (!email || email.length > MAX_EMAIL_LENGTH) return null;
  const at = email.lastIndexOf("@");
  if (at <= 0 || email.indexOf("@") !== at) return null;
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const labels = domain.split(".");
  if (
    local.length > 64
    || !LOCAL_PART.test(local)
    || domain.length > 253
    || labels.length < 2
    || labels.some((label) => !DOMAIN_LABEL.test(label))
  ) return null;
  return email;
}

export async function startBillingRecovery(
  email: string,
  callbackUrl: string,
  auth: Pick<RecoveryAuth, "signInWithOtp">,
): Promise<void> {
  await auth.signInWithOtp({
    email,
    options: {
      emailRedirectTo: callbackUrl,
      // Recovery must also work for a buyer who has never used Supabase Auth.
      shouldCreateUser: true,
    },
  });
}

export async function establishRecoverySession(
  auth: Pick<RecoveryAuth, "exchangeCodeForSession">,
  input: { code?: string | null; flowId?: string | null },
): Promise<boolean> {
  if (!input.code) return false;
  const result = await auth.exchangeCodeForSession(
    input.code,
    input.flowId ? { flowId: input.flowId } : undefined,
  );
  return !result.error;
}

export async function completeBillingRecovery(input: {
  auth: Pick<RecoveryAuth, "getUser" | "signOut">;
  store: Pick<BillingStore, "verifyAndMergeBillingSubject">;
  subjectId: string;
  onVerified?: (subjectId: string, authUserId: string) => Promise<void>;
}): Promise<string | null> {
  try {
    const userResult = await input.auth.getUser();
    const user = userResult.error ? null : userResult.data.user;
    if (!user?.email || !user.email_confirmed_at) return null;

    const emailIdentityHmac = createEmailIdentityHmac(user.email);
    const result = await input.store.verifyAndMergeBillingSubject(
      input.subjectId,
      emailIdentityHmac,
    );
    if (result.canonicalSubjectId) {
      await input.onVerified?.(result.canonicalSubjectId, user.id).catch(() => {
        // Optional notification setup must not interrupt purchase recovery.
      });
    }
    return result.canonicalSubjectId;
  } finally {
    // This is a one-shot ownership proof, not a persistent account session.
    await input.auth.signOut({ scope: "local" });
  }
}
