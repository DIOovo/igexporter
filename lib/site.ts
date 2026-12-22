const FALLBACK_SITE_URL = "https://ig-follower-export-tool.example";

function parseSiteUrl(value: string | undefined): URL {
  const configuredValue = value?.trim();
  const candidate = configuredValue || FALLBACK_SITE_URL;
  const url = new URL(candidate);

  if (
    process.env.IGEXPORTER_CLOUDFLARE === "1"
    && (!configuredValue || url.hostname.endsWith(".example") || url.hostname === "your-domain.com")
  ) {
    throw new Error("SITE_URL must be set to the production origin before deployment.");
  }

  url.pathname = "/";
  url.search = "";
  url.hash = "";
  return url;
}

export const siteUrl = parseSiteUrl(process.env.SITE_URL);
export const siteName = "IG Exporter";
export const siteTitle = "IG Follower Export Tool - Export Instagram Followers to CSV (Free)";
export const siteDescription = "Use this ig follower export tool to export Instagram followers to CSV with no login required. Check the profile first, review the export estimate, then start the export.";
