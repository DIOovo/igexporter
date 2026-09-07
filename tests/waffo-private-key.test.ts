import {
  createPrivateKey,
  generateKeyPairSync,
} from "node:crypto";
import { describe, expect, it } from "vitest";

import {
  normalizeWaffoPrivateKey,
  WaffoPrivateKeyError,
} from "@/lib/waffo/private-key";

const { privateKey: pkcs8Der } = generateKeyPairSync("rsa", {
  modulusLength: 2_048,
  privateKeyEncoding: { format: "der", type: "pkcs8" },
  publicKeyEncoding: { format: "pem", type: "spki" },
});

const pkcs8Pem = createPrivateKey({
  key: pkcs8Der,
  format: "der",
  type: "pkcs8",
}).export({
  format: "pem",
  type: "pkcs8",
}).toString();

function expectStandardRsaPkcs8Pem(value: string) {
  expect(value.startsWith("-----BEGIN PRIVATE KEY-----")).toBe(true);
  expect(value).toContain("-----END PRIVATE KEY-----");
  expect(createPrivateKey(value).asymmetricKeyType).toBe("rsa");
}

describe("normalizeWaffoPrivateKey", () => {
  it("converts raw Base64 PKCS#8 DER into standard PKCS#8 PEM", () => {
    const normalized = normalizeWaffoPrivateKey(pkcs8Der.toString("base64"));

    expectStandardRsaPkcs8Pem(normalized);
  });

  it("normalizes a standard PKCS#8 PEM private key", () => {
    expectStandardRsaPkcs8Pem(normalizeWaffoPrivateKey(pkcs8Pem));
  });

  it("normalizes a single-line PEM containing literal newline escapes", () => {
    const singleLinePem = pkcs8Pem.replaceAll("\n", "\\n");

    expectStandardRsaPkcs8Pem(normalizeWaffoPrivateKey(singleLinePem));
  });

  it("keeps PKCS#1 PEM input compatible and exports it as PKCS#8 PEM", () => {
    const pkcs1Pem = createPrivateKey(pkcs8Pem).export({
      format: "pem",
      type: "pkcs1",
    }).toString();

    expectStandardRsaPkcs8Pem(normalizeWaffoPrivateKey(pkcs1Pem));
  });

  it("rejects an empty value", () => {
    expect(() => normalizeWaffoPrivateKey("  ")).toThrow(WaffoPrivateKeyError);
  });

  it("rejects malformed Base64", () => {
    expect(() => normalizeWaffoPrivateKey("not-valid-base64!"))
      .toThrow(WaffoPrivateKeyError);
  });

  it("rejects Base64 that is not valid private-key material", () => {
    const invalidDer = Buffer.from("not a private key").toString("base64");

    expect(() => normalizeWaffoPrivateKey(invalidDer))
      .toThrow(WaffoPrivateKeyError);
  });

  it("does not include the original key material in errors", () => {
    const invalidKey = "sensitive-invalid-key-material";

    try {
      normalizeWaffoPrivateKey(invalidKey);
      throw new Error("Expected normalization to fail.");
    } catch (error) {
      expect(error).toBeInstanceOf(WaffoPrivateKeyError);
      expect(error instanceof Error ? error.message : "").not.toContain(invalidKey);
    }
  });
});
