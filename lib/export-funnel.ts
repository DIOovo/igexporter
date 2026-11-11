"use client";

const previewed = new Set<string>();
export function trackPreviewViewed(localKey: string) {
  if (previewed.has(localKey)) return;
  previewed.add(localKey);
  exportFunnel("export_preview_viewed");
}

export function exportFunnel(name: string) {
  try {
    (window as Window & { plausible?: (name: string) => void }).plausible?.(name);
  } catch { /* Analytics must never block exports or purchases. */ }
}
