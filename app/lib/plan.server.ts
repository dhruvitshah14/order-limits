import { BILLING_IS_TEST } from "../shopify.server";
import { PRO_PLAN } from "./plans";

interface BillingChecker {
  check: (options: { plans: (typeof PRO_PLAN)[]; isTest: boolean }) => Promise<{
    hasActivePayment: boolean;
    appSubscriptions: { id: string; name: string }[];
  }>;
}

export interface ShopPlan {
  isPro: boolean;
  subscriptionId: string | null;
}

export async function getShopPlan(billing: BillingChecker): Promise<ShopPlan> {
  const check = await billing.check({ plans: [PRO_PLAN], isTest: BILLING_IS_TEST });
  const subscription = check.appSubscriptions.find((s) => s.name === PRO_PLAN);
  return { isPro: check.hasActivePayment, subscriptionId: subscription?.id ?? null };
}
