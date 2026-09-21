export const UPSTREAM_UNAVAILABLE_CODE = "UPSTREAM_UNAVAILABLE";
export const LIVE_DATA_UNAVAILABLE_TITLE = "Instagram data service is temporarily unavailable";

export function isLiveDataUnavailable(code: string | null | undefined): boolean {
  return code === UPSTREAM_UNAVAILABLE_CODE;
}
