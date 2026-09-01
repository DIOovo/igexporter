import { describe, expect, it } from "vitest";

import { normalizeInstagramHandle } from "@/lib/instagram/normalize-handle";

describe("normalizeInstagramHandle", () => {
  it.each([
    ["instagram", "instagram"],
    ["@instagram", "instagram"],
    ["  @@instagram  ", "instagram"],
    ["https://instagram.com/instagram", "instagram"],
    ["https://www.instagram.com/instagram/", "instagram"],
    ["https://instagram.com/instagram?utm_source=test#bio", "instagram"],
    ["instagram.com/instagram", "instagram"],
  ])("normalizes %s", (input, expected) => {
    expect(normalizeInstagramHandle(input)).toBe(expected);
  });

  it.each([
    "",
    "   ",
    "https://example.com/instagram",
    "https://instagram.com/reel/abc",
    "https://instagram.com/p/abc",
    "https://instagram.com/stories/instagram/1",
    "not a username",
  ])("rejects %s", (input) => {
    expect(() => normalizeInstagramHandle(input)).toThrow();
  });
});
