import "server-only";

import { getBillingStore } from "@/lib/billing/store";
import { FollowingViewerService } from "@/lib/following-viewer/service";
import { SupabaseFollowingViewerStore } from "@/lib/following-viewer/store";

export function getFollowingViewerService() {
  return new FollowingViewerService({
    store: new SupabaseFollowingViewerStore(),
    billing: getBillingStore(),
  });
}
