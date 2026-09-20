"use client";

import Script from "next/script";
import { useCallback, useEffect, useRef, useState } from "react";

import { TURNSTILE_EXPORT_ACTION } from "@/lib/security/turnstile-shared";

type WidgetState = "loading" | "ready" | "verified" | "expired" | "error";

interface TurnstileRenderOptions {
  sitekey: string;
  action: string;
  theme: "auto";
  size: "flexible";
  retry: "auto";
  "refresh-expired": "auto";
  callback: (token: string) => void;
  "expired-callback": () => void;
  "timeout-callback": () => void;
  "error-callback": () => void;
}

interface TurnstileApi {
  render(container: HTMLElement, options: TurnstileRenderOptions): string;
  remove(widgetId: string): void;
}

declare global {
  interface Window {
    turnstile?: TurnstileApi;
  }
}

interface TurnstileWidgetProps {
  siteKey: string;
  onTokenChange: (token: string | null) => void;
  action?: string;
  copy?: Partial<Record<WidgetState, string>>;
}

function stateCopy(state: WidgetState, copy?: Partial<Record<WidgetState, string>>): string {
  if (copy?.[state]) return copy[state];
  if (state === "verified") return "Verification complete. You can start the export.";
  if (state === "expired") return "Verification expired. Complete the refreshed challenge.";
  if (state === "error") return "Verification could not load. Refresh the page and try again.";
  if (state === "ready") return "Complete the verification to enable export.";
  return "Loading bot protection...";
}

export function TurnstileWidget({
  siteKey,
  onTokenChange,
  action = TURNSTILE_EXPORT_ACTION,
  copy,
}: TurnstileWidgetProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const widgetIdRef = useRef<string | null>(null);
  const onTokenChangeRef = useRef(onTokenChange);
  const [state, setState] = useState<WidgetState>("loading");

  useEffect(() => {
    onTokenChangeRef.current = onTokenChange;
  }, [onTokenChange]);

  const renderWidget = useCallback(() => {
    if (!containerRef.current || !window.turnstile || widgetIdRef.current) return;

    try {
      widgetIdRef.current = window.turnstile.render(containerRef.current, {
        sitekey: siteKey,
        action,
        theme: "auto",
        size: "flexible",
        retry: "auto",
        "refresh-expired": "auto",
        callback: (token) => {
          onTokenChangeRef.current(token);
          setState("verified");
        },
        "expired-callback": () => {
          onTokenChangeRef.current(null);
          setState("expired");
        },
        "timeout-callback": () => {
          onTokenChangeRef.current(null);
          setState("expired");
        },
        "error-callback": () => {
          onTokenChangeRef.current(null);
          setState("error");
        },
      });
      setState("ready");
    } catch {
      onTokenChangeRef.current(null);
      setState("error");
    }
  }, [action, siteKey]);

  useEffect(() => {
    return () => {
      if (widgetIdRef.current && window.turnstile) {
        window.turnstile.remove(widgetIdRef.current);
        widgetIdRef.current = null;
      }
    };
  }, []);

  return (
    <div>
      <Script
        id="cloudflare-turnstile"
        src="https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit"
        strategy="afterInteractive"
        onReady={renderWidget}
        onError={() => {
          onTokenChangeRef.current(null);
          setState("error");
        }}
      />
      <div ref={containerRef} className="min-h-[65px] w-full" />
      <p id="turnstile-help" role="status" className="mt-2 text-sm leading-6 text-[var(--muted)]">
        {stateCopy(state, copy)}
      </p>
    </div>
  );
}
