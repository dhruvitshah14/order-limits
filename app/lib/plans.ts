// Plans: Free with a few product limits, Pro unlimited plus cart-wide limits.

export const PRO_PLAN = "Pro";
export const PRO_PRICE_USD = 4.99;
export const PRO_TRIAL_DAYS = 7;

/** Product limits a Free shop may have. */
export const FREE_PRODUCT_LIMITS = 3;

/** Can a shop add another product limit when it already has `count`? */
export function canAddProductLimit(isPro: boolean, count: number): boolean {
  return isPro || count < FREE_PRODUCT_LIMITS;
}

export const UPGRADE_FOR_MORE = `The Free plan includes ${FREE_PRODUCT_LIMITS} product limits. Upgrade to Pro for unlimited product limits and cart-wide limits.`;

/**
 * Shops listed in PRO_TEST_SHOPS (comma-separated myshopify domains) get Pro
 * without a charge. Only for testing on your own development store before the
 * app can use Shopify Billing; remove the setting before launch.
 */
export function isProTestShop(shop: string, list: string | undefined): boolean {
  if (!list) return false;
  const wanted = shop.trim().toLowerCase();
  return list
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .some((s) => s !== "" && s === wanted);
}
