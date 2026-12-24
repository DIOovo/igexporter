import type { MetadataRoute } from "next";

import { blogGuides, guidePath } from "@/lib/blog";
import { siteUrl } from "@/lib/site";

export default function sitemap(): MetadataRoute.Sitemap {
  const routes = [
    { path: "/", changeFrequency: "weekly" as const, priority: 1 },
    { path: "/pricing", changeFrequency: "weekly" as const, priority: 0.9 },
    { path: "/follower-tracker", changeFrequency: "weekly" as const, priority: 0.8 },
    { path: "/unfollower-tracker", changeFrequency: "weekly" as const, priority: 0.8 },
    { path: "/following-viewer", changeFrequency: "daily" as const, priority: 0.8 },
    { path: "/follower-viewer", changeFrequency: "weekly" as const, priority: 0.8 },
    { path: "/terms", changeFrequency: "monthly" as const, priority: 0.3 },
    { path: "/privacy", changeFrequency: "monthly" as const, priority: 0.3 },
    { path: "/blog", changeFrequency: "weekly" as const, priority: 0.6 },
    ...blogGuides.map(({ slug }) => ({
      path: guidePath(slug),
      changeFrequency: "monthly" as const,
      priority: 0.5,
    })),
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
