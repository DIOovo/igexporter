import { describe, expect, it } from "vitest";

import { generateFollowersCsv } from "@/lib/csv/generate-followers-csv";

describe("generateFollowersCsv", () => {
  it("escapes comma, quote, newline and formula prefixes", () => {
    const csv = generateFollowersCsv([
      {
        username: "=IMPORTXML(A1)",
        fullName: "Ada, \"Ace\"\nLovelace",
        profileUrl: "https://www.instagram.com/ada/",
        avatarUrl: "+cmd",
        verified: true,
      },
    ]);

    expect(csv).toContain("'=IMPORTXML(A1)");
    expect(csv).toContain('"Ada, ""Ace""\nLovelace"');
    expect(csv).toContain("'+cmd");
  });

  it("keeps missing optional fields empty with a stable schema", () => {
    const csv = generateFollowersCsv([{ username: "only_username" }]);
    const lines = csv.trim().split("\r\n");

    expect(lines[0].replace(/^\uFEFF/, "")).toBe("username,full_name,followers_count,profile_url,avatar_url,verified,instagram_user_id,is_private");
    expect(lines[1]).toBe("only_username,,,,,,,");
  });

  it("writes the full account ID and explicit public/private status", () => {
    const csv = generateFollowersCsv([
      { username: "public_member", instagramUserId: "90071992547409931", isPrivate: false },
      { username: "private_member", instagramUserId: "2", isPrivate: true },
    ]);
    expect(csv.split("\r\n").slice(1, 3)).toEqual([
      "public_member,,,,,,90071992547409931,false",
      "private_member,,,,,,2,true",
    ]);
  });
});
