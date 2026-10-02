import type { MetadataRoute } from "next";

import { siteUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    { path: "/", changeFrequency: "weekly" as const, priority: 1 },
    { path: "/pricing", changeFrequency: "weekly" as const, priority: 0.9 },
    { path: "/follower-tracker", changeFrequency: "weekly" as const, priority: 0.8 },
    { path: "/unfollower-tracker", changeFrequency: "weekly" as const, priority: 0.8 },
    { path: "/following-viewer", changeFrequency: "daily" as const, priority: 0.8 },
    { path: "/terms", changeFrequency: "monthly" as const, priority: 0.3 },
    { path: "/privacy", changeFrequency: "monthly" as const, priority: 0.3 },
  ];

  return routes.map((route) => (
    {
      url: new URL(route.path, siteUrl).href,
      lastModified: new Date(),
      changeFrequency: route.changeFrequency,
      priority: route.priority,
    }
  ));
}
