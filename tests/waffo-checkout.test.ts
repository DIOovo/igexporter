import { generateKeyPairSync } from "node:crypto";
import { describe, expect, it, vi } from "vitest";

import {
  createWaffoCheckout,
  type CheckoutClient,
} from "@/lib/waffo/checkout";
import {
  getWaffoConfig,
  WaffoConfigurationError,
  WaffoPlanUnavailableError,
} from "@/lib/waffo/config";

const productIds = {
  starter: "PROD_starter_configured",
  scale: "PROD_scale_configured",
  scale_pack: "PROD_scale_pack_configured",
  subscription: "PROD_subscription_config",
  pro_49: "PROD_pro_49_configured",
  tracking_weekly: "PROD_5l8qA3gdr5pLYY85RBQt2Q",
  tracking_pro: "PROD_0RTVCgriKaRM3CkwWq0tOU",
  tracking_plus: "PROD_15qbauFtPeAcMm7MiyX0X3",
  tracking_yearly: "PROD_3ECYFOjf8hXJv9Gdmm22ae",
} as const;

const { privateKey: fixturePrivateKey } = generateKeyPairSync("rsa", {
  modulusLength: 2_048,
  privateKeyEncoding: { format: "pem", type: "pkcs8" },
  publicKeyEncoding: { format: "pem", type: "spki" },
});

function productionEnvironment(overrides: Record<string, string> = {}) {
  return {
    WAFFO_ENVIRONMENT: "prod",
    WAFFO_MERCHANT_ID: "MER_production",
    WAFFO_PRIVATE_KEY: fixturePrivateKey.replaceAll("\n", "\\n"),
    WAFFO_PRODUCT_ID_19: productIds.starter,
    WAFFO_PRODUCT_ID_39: productIds.scale,
    WAFFO_PRODUCT_ID_SCALE_149: productIds.scale_pack,
    WAFFO_PRODUCT_ID_SUBSCRIPTION_29: productIds.subscription,
    WAFFO_PRODUCT_ID_PRO_49: productIds.pro_49,
    WAFFO_PRODUCT_ID_TRACKING_WEEKLY: productIds.tracking_weekly,
    WAFFO_PRODUCT_ID_TRACKING_PRO: productIds.tracking_pro,
    WAFFO_PRODUCT_ID_TRACKING_PLUS: productIds.tracking_plus,
    WAFFO_PRODUCT_ID_TRACKING_YEARLY: productIds.tracking_yearly,
    SITE_URL: "https://igfollowerexporter.com",
    ...overrides,
  };
}

function checkoutClient() {
  const create = vi.fn().mockResolvedValue({
    sessionId: "session-production",
    checkoutUrl: "https://pay.waffo.ai/production-session",
    expiresAt: "2026-09-02T12:00:00.000Z",
  });
  const client: CheckoutClient = {
    checkout: { anonymous: { create } },
  };
  return { client, create };
}

describe("Waffo checkout", () => {
  it.each([
    ["starter", productIds.starter],
    ["scale", productIds.scale],
    ["scale_pack", productIds.scale_pack],
    ["subscription", productIds.subscription],
    ["pro_49", productIds.pro_49],
    ["tracking_weekly", productIds.tracking_weekly],
    ["tracking_pro", productIds.tracking_pro],
    ["tracking_plus", productIds.tracking_plus],
    ["tracking_yearly", productIds.tracking_yearly],
  ] as const)("maps %s to its server-only Product ID", async (plan, productId) => {
    const { client, create } = checkoutClient();

    await createWaffoCheckout(plan, "checkout-reference-1", {
      client,
      environment: productionEnvironment(),
    });

    expect(create).toHaveBeenCalledWith({
      productId,
      currency: "USD",
      successUrl: "https://igfollowerexporter.com/payment/success",
      orderMerchantExternalId: "checkout-reference-1",
      metadata: {
        checkoutRef: "checkout-reference-1",
        environment: "prod",
        integration: "igfollowerexporter",
        plan,
        productId,
        ...(plan === "starter" || plan === "scale" || plan === "scale_pack"
          ? { oneTimeExpiryPolicy: "12m-v1" }
          : {}),
      },
    }, { idempotencyKey: "checkout-checkout-reference-1" });
  });

  it("rejects the local test plan in Production", async () => {
    const { client, create } = checkoutClient();

    await expect(createWaffoCheckout("test", "checkout-reference-1", {
      client,
      environment: productionEnvironment({ WAFFO_PRODUCT_ID_test: "PROD_local_test" }),
    })).rejects.toBeInstanceOf(WaffoPlanUnavailableError);
    expect(create).not.toHaveBeenCalled();
  });

  it("fails before calling the SDK when a selected Product ID is missing", async () => {
    const { client, create } = checkoutClient();

    await expect(createWaffoCheckout("scale", "checkout-reference-1", {
      client,
      environment: productionEnvironment({ WAFFO_PRODUCT_ID_39: "" }),
    })).rejects.toBeInstanceOf(WaffoConfigurationError);
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects a Scale Product ID that collides with legacy Advanced", async () => {
    const { client, create } = checkoutClient();
    await expect(createWaffoCheckout("scale_pack", "checkout-reference-1", {
      client,
      environment: productionEnvironment({ WAFFO_PRODUCT_ID_SCALE_149: productIds.scale }),
    })).rejects.toBeInstanceOf(WaffoConfigurationError);
    expect(create).not.toHaveBeenCalled();
  });

  it("rejects a new Pro Product ID that collides with Legacy Pro", async () => {
    const { client, create } = checkoutClient();
    await expect(createWaffoCheckout("pro_49", "checkout-reference-1", {
      client,
      environment: productionEnvironment({ WAFFO_PRODUCT_ID_PRO_49: productIds.subscription }),
    })).rejects.toBeInstanceOf(WaffoConfigurationError);
    expect(create).not.toHaveBeenCalled();
  });

  it("requires an explicit environment and normalizes escaped key newlines", () => {
    const config = getWaffoConfig({
      WAFFO_ENVIRONMENT: "prod",
      WAFFO_MERCHANT_ID: "MER_production",
      WAFFO_PRIVATE_KEY: fixturePrivateKey.replaceAll("\n", "\\n"),
    });

    expect(config).toMatchObject({
      merchantId: "MER_production",
      environment: "prod",
    });
    expect(config.privateKey).toMatch(/^-----BEGIN PRIVATE KEY-----/);
    expect(config.privateKey).toContain("-----END PRIVATE KEY-----");

    expect(() => getWaffoConfig({
      WAFFO_MERCHANT_ID: "MER_unknown",
      WAFFO_PRIVATE_KEY: "key",
    })).toThrow(WaffoConfigurationError);
  });
});
