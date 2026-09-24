import { describe, expect, it } from "vitest";

import { POST as legacyPost } from "@/app/api/instagram/export/route";
import { POST as createJobPost } from "@/app/api/instagram/export-jobs/route";

describe("legacy export entitlement boundary", () => {
  it("cannot retain a separate reservation or entitlement path", () => {
    expect(legacyPost).toBe(createJobPost);
  });
});
