import "server-only";

import { createPrivateKey, type KeyObject } from "node:crypto";

const PRIVATE_KEY_HEADER_PATTERN = /-----BEGIN (?:RSA )?PRIVATE KEY-----/;
const STRICT_BASE64_PATTERN = /^[A-Za-z0-9+/]+={0,2}$/;

export class WaffoPrivateKeyError extends Error {
  constructor() {
    super("WAFFO_PRIVATE_KEY_INVALID");
    this.name = "WaffoPrivateKeyError";
  }
}

function parseBase64Pkcs8Der(value: string): KeyObject {
  if (
    !STRICT_BASE64_PATTERN.test(value)
    || value.length % 4 !== 0
  ) {
    throw new WaffoPrivateKeyError();
  }

  const der = Buffer.from(value, "base64");
  if (der.length === 0 || der.toString("base64") !== value) {
    throw new WaffoPrivateKeyError();
  }

  return createPrivateKey({
    key: der,
    format: "der",
    type: "pkcs8",
  });
}

export function normalizeWaffoPrivateKey(raw: string): string {
  const value = raw.trim();
  if (!value) throw new WaffoPrivateKeyError();

  try {
    const keyObject = PRIVATE_KEY_HEADER_PATTERN.test(value)
      ? createPrivateKey(value.replaceAll("\\n", "\n"))
      : parseBase64Pkcs8Der(value);

    if (keyObject.type !== "private" || keyObject.asymmetricKeyType !== "rsa") {
      throw new WaffoPrivateKeyError();
    }

    return keyObject.export({
      format: "pem",
      type: "pkcs8",
    }).toString();
  } catch {
    throw new WaffoPrivateKeyError();
  }
}
