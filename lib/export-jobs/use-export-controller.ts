"use client";

import { useCallback, useEffect, useState } from "react";

import type { CreateExportJobInput } from "@/lib/export-jobs/client-types";
import { ExportJobController, type ExportControllerState } from "@/lib/export-jobs/controller";
import {
  clearActiveJobId,
  loadActiveJobId,
  saveActiveJobId,
} from "@/lib/export-jobs/recovery";

/**
 * Owns the Phase 3B controller lifecycle for a single component instance:
 * subscribes to state, starts create/continue runs, cancels, and persists only
 * the browser-safe job id for minimal refresh recovery. No continue loop,
 * retry, polling, or race handling lives here — that is the controller's job.
 */
export function useExportController() {
  const [controller] = useState(() => new ExportJobController());
  const [state, setState] = useState<ExportControllerState>(() => controller.getState());

  useEffect(() => {
    const unsubscribe = controller.subscribe((next) => {
      setState(next);
      const jobId = next.job?.id;
      if (jobId) saveActiveJobId(window.localStorage, jobId);
    });

    const savedJobId = loadActiveJobId(window.localStorage);
    if (savedJobId) void controller.recoverExportJob(savedJobId);

    return unsubscribe;
  }, [controller]);

  const start = useCallback((input: CreateExportJobInput) => {
    return controller.createAndRun(input);
  }, [controller]);

  const cancel = useCallback(() => {
    return controller.cancel();
  }, [controller]);

  const forgetActiveJob = useCallback(() => {
    clearActiveJobId(window.localStorage);
  }, []);

  return { state, start, cancel, forgetActiveJob };
}