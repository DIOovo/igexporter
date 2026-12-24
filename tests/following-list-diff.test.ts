import { describe, expect, it } from "vitest";

import { compareFollowingLists, parseFollowingList } from "@/lib/following-list-diff";

describe("following list comparison", () => {
  it("normalizes profile URLs and usernames, drops blanks and deduplicates case variants", () => {
    const parsed = parseFollowingList(" @NASA\r\n\r\nhttps://www.instagram.com/nasa/?hl=en\r\nNike\r\n");
    expect([...parsed.usernames]).toEqual(["nasa", "nike"]);
    expect(parsed.invalidLine).toBeNull();
  });

  it.each(["example.com/nike", "https://www.instagram.com/p/example", "nasa, nike"])("identifies the invalid line for %s", (line) => {
    expect(parseFollowingList(`instagram.com/nasa\n\n${line}`).invalidLine).toBe(3);
  });

  it("reports additions, removals and retained usernames from the supplied lists", () => {
    const earlier = parseFollowingList("@NASA\nold.one\nStay");
    const later = parseFollowingList("nasa\nnew.one\nstay");
    expect(compareFollowingLists(earlier.usernames, later.usernames)).toEqual({
      added: ["new.one"],
      gone: ["old.one"],
      stayed: ["nasa", "stay"],
    });
  });
});
