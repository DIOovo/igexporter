export const EXPORT_ROWS_PER_CREDIT = 10;
export const TRACKING_FOLLOWERS_PER_CREDIT = 10;

export function rowsToExportCredits(rows: number): number {
  return Math.round((rows / EXPORT_ROWS_PER_CREDIT) * 10) / 10;
}

export function capacityToTrackingCredits(monitoredFollowers: number): number {
  return Math.round((monitoredFollowers / TRACKING_FOLLOWERS_PER_CREDIT) * 10) / 10;
}

export function formatCredits(credits: number): string {
  const rounded = Math.round(credits * 10) / 10;
  const [integerPart, decimalPart] = rounded.toFixed(1).split(".");
  const formattedInteger = Number(integerPart).toLocaleString("en-US");
  return decimalPart === "0" ? formattedInteger : `${formattedInteger}.${decimalPart}`;
}
