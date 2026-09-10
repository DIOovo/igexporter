"use client";

import { CheckCircle, SpinnerGap, WarningCircle, X } from "@phosphor-icons/react";
import { FormEvent, useRef, useState } from "react";

import {
  buildRecoveryPayload,
  isEmailFormat,
  RECOVERY_NETWORK_ERROR,
  RECOVERY_SUCCESS_BODY,
  RECOVERY_SUCCESS_TITLE,
} from "@/lib/restore-access";

const INVALID_EMAIL_MESSAGE = "Enter a valid email address.";

export function RestoreAccess() {
  const dialogRef = useRef<HTMLDialogElement>(null);
  const [email, setEmail] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const inFlightRef = useRef(false);

  function openDialog() {
    setEmail("");
    setSubmitted(false);
    setErrorMessage(null);
    if (!dialogRef.current?.open) dialogRef.current?.showModal();
  }

  function closeDialog() {
    dialogRef.current?.close();
  }

  async function handleSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (inFlightRef.current) return;

    const trimmed = email.trim();
    if (!isEmailFormat(trimmed)) {
      setErrorMessage(INVALID_EMAIL_MESSAGE);
      return;
    }

    setErrorMessage(null);
    inFlightRef.current = true;
    setSubmitting(true);

    try {
      const response = await fetch("/api/billing/recovery/start", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(buildRecoveryPayload(trimmed)),
      });
      if (!response.ok) throw new Error(RECOVERY_NETWORK_ERROR);
      setSubmitted(true);
    } catch {
      setErrorMessage(RECOVERY_NETWORK_ERROR);
    } finally {
      inFlightRef.current = false;
      setSubmitting(false);
    }
  }

  return (
    <>
      <button
        type="button"
        onClick={openDialog}
        aria-haspopup="dialog"
        className="focus-ring rounded-sm font-medium text-[var(--accent)] underline underline-offset-4 transition hover:text-[var(--accent-strong)]"
      >
        Restore access
      </button>

      <dialog
        ref={dialogRef}
        aria-labelledby="restore-access-title"
        className="m-auto w-[calc(100%-2rem)] max-w-md rounded-2xl border border-[var(--line)] bg-[var(--surface)] p-0 text-[var(--text)] shadow-[0_24px_80px_var(--shadow)]"
      >
        <div className="p-6 sm:p-7">
          <div className="flex items-start justify-between gap-4">
            <h2 id="restore-access-title" className="text-xl font-semibold tracking-tight">
              Restore purchase access
            </h2>
            <button
              type="button"
              onClick={closeDialog}
              aria-label="Close"
              className="focus-ring -m-2 grid size-11 shrink-0 place-items-center rounded-full text-[var(--muted)] transition hover:text-[var(--text)]"
            >
              <X aria-hidden size={18} />
            </button>
          </div>

          {submitted ? (
            <div role="status" aria-live="polite" className="mt-5">
              <CheckCircle aria-hidden size={36} weight="duotone" className="text-[var(--accent)]" />
              <p className="mt-4 text-lg font-semibold">{RECOVERY_SUCCESS_TITLE}</p>
              <p className="mt-2 text-sm leading-6 text-[var(--muted)]">{RECOVERY_SUCCESS_BODY}</p>
              <button
                type="button"
                onClick={closeDialog}
                className="focus-ring mt-6 inline-flex items-center justify-center whitespace-nowrap rounded-full bg-[var(--accent)] px-5 py-2.5 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] dark:text-[#101512]"
              >
                Done
              </button>
            </div>
          ) : (
            <form
              action="/api/billing/recovery/start"
              method="post"
              onSubmit={handleSubmit}
              noValidate
              aria-busy={submitting}
              className="mt-5"
            >
              <p className="text-sm leading-6 text-[var(--muted)]">
                Use the email address you used during checkout. We&apos;ll send you a secure recovery link.
              </p>
              <label htmlFor="restore-access-email" className="mt-5 block text-sm font-semibold text-[var(--text)]">
                Email address
              </label>
              <input
                id="restore-access-email"
                name="email"
                type="email"
                inputMode="email"
                autoComplete="email"
                autoFocus
                value={email}
                onChange={(event) => {
                  setEmail(event.target.value);
                  if (errorMessage) setErrorMessage(null);
                }}
                placeholder="you@example.com"
                disabled={submitting}
                aria-describedby={errorMessage ? "restore-access-error" : undefined}
                className="focus-ring mt-2 w-full rounded-xl border border-[var(--line)] bg-[var(--surface)] px-4 py-3 text-base text-[var(--text)] placeholder:text-[var(--muted)] disabled:opacity-60"
              />
              {errorMessage && (
                <p
                  id="restore-access-error"
                  role="alert"
                  className="mt-3 flex items-start gap-2 rounded-xl bg-[var(--danger-soft)] px-4 py-3 text-sm font-medium text-[var(--danger)]"
                >
                  <WarningCircle aria-hidden size={18} weight="fill" className="mt-0.5 shrink-0" />
                  {errorMessage}
                </p>
              )}
              <button
                type="submit"
                disabled={submitting}
                className="focus-ring mt-5 inline-flex w-full items-center justify-center gap-2 whitespace-nowrap rounded-full bg-[var(--accent)] px-5 py-3 font-semibold text-white transition hover:bg-[var(--accent-strong)] active:scale-[0.98] disabled:cursor-not-allowed disabled:opacity-60 dark:text-[#101512]"
              >
                {submitting ? <SpinnerGap aria-hidden size={19} weight="bold" className="animate-spin" /> : null}
                {submitting ? "Sending recovery link" : "Send recovery link"}
              </button>
              <p className="mt-4 text-center text-xs leading-5 text-[var(--muted)]">
                No password or account is required.
              </p>
            </form>
          )}
        </div>
      </dialog>
    </>
  );
}
