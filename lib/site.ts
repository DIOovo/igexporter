const FALLBACK_SITE_URL = "https://ig-follower-export-tool.example";

function parseSiteUrl(value: string | undefined): URL {
  const candidate = value?.trim() || FALLBACK_SITE_URL;
  const url = new URL(candidate);
  url.pathname = "/";
  url.search = "";
  url.hash = "";
  return url;
}

export const siteUrl = parseSiteUrl(process.env.SITE_URL);
export const siteName = "IG Exporter";
export const siteTitle = "IG Follower Export Tool - Export Instagram Followers to CSV (Free)";
export const siteDescription = "Use this ig follower export tool to export Instagram followers to CSV with no login required. Check the profile first, review estimated credits, then start the export.";
