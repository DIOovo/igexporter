import "server-only";

import { WaffoPancake } from "@waffo/pancake-ts";

import { getWaffoConfig } from "@/lib/waffo/config";

export function createWaffoClient(): WaffoPancake {
  return new WaffoPancake(getWaffoConfig());
}
