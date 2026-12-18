import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useActionData, useLoaderData, useNavigation, useSubmit } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { authenticate, BILLING_IS_TEST } from "../shopify.server";
import { getShopPlan } from "../lib/plan.server";
import { emptyRules, hasCartRule } from "../lib/rules";
import { getLimitsState, saveRules } from "../lib/validation.server";
import {
  FREE_PRODUCT_LIMITS,
  PRO_PLAN,
  PRO_PRICE_USD,
  PRO_TRIAL_DAYS,
} from "../lib/plans";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { billing, session } = await authenticate.admin(request);
  const plan = await getShopPlan(billing, session.shop);
  return { ...plan, isTest: BILLING_IS_TEST };
};

export const action = async ({ request }: ActionFunctionArgs) => {
  const { admin, billing, session } = await authenticate.admin(request);
  const intent = String((await request.formData()).get("intent"));

  if (intent === "upgrade") {
    try {
      // Redirects the merchant to Shopify's approval page by throwing a
      // Response; never returns normally.
      await billing.request({ plan: PRO_PLAN, isTest: BILLING_IS_TEST });
    } catch (error) {
      if (error instanceof Response) throw error;
      console.error(`Billing request failed for ${session.shop}`, error);
      return {
        error: "Could not start the upgrade. Shopify refused the charge; try again later.",
      };
    }
  }

  if (intent === "cancel") {
    try {
      const plan = await getShopPlan(billing, session.shop);
      if (plan.subscriptionId) {
        await billing.cancel({
          subscriptionId: plan.subscriptionId,
          isTest: BILLING_IS_TEST,
          prorate: true,
        });
      }
      // Cart-wide limits are Pro only; remove them so Free shops are not
      // left with limits they cannot change.
      const state = await getLimitsState(admin);
      if (hasCartRule(state.rules.cart)) {
        await saveRules(admin, state.validationId, { ...state.rules, cart: emptyRules().cart });
      }
      return { message: "Pro is cancelled. You are on the Free plan." };
    } catch {
      return { error: "Could not cancel the plan. Try again." };
    }
  }

  return { error: "Unknown action." };
};

export default function Billing() {
  const plan = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const submit = useSubmit();
  const navigation = useNavigation();
  const busy = navigation.state !== "idle";
  const send = (intent: string) => submit({ intent }, { method: "post" });

  return (
    <s-page heading="Plan" inlineSize="small">
      {result && "message" in result && (
        <s-banner tone="success">{result.message}</s-banner>
      )}
      {result && "error" in result && (
        <s-banner tone="critical">{result.error}</s-banner>
      )}
      {plan.isTestPro && (
        <s-banner tone="warning" heading="Pro test switch is on">
          This store has Pro through the PRO_TEST_SHOPS setting, without a
          subscription. Remove that setting before launch.
        </s-banner>
      )}
      {plan.isTest && (
        <s-banner tone="info">
          Test mode: charges here are test charges and are never billed.
        </s-banner>
      )}

      <s-section heading={plan.isPro ? "You are on Pro" : "You are on Free"}>
        <s-stack direction="block" gap="base">
          <s-paragraph>
            {plan.isPro
              ? "Unlimited product limits and cart-wide limits."
              : `Up to ${FREE_PRODUCT_LIMITS} product limits.`}
          </s-paragraph>
          {plan.isTestPro ? null : plan.isPro ? (
            <s-button
              tone="critical"
              commandFor="cancel-modal"
              command="--show"
            >
              Cancel Pro
            </s-button>
          ) : (
            <s-button
              variant="primary"
              onClick={() => send("upgrade")}
              {...(busy ? { loading: true } : {})}
            >
              Upgrade to Pro – ${PRO_PRICE_USD}/month
            </s-button>
          )}
        </s-stack>
      </s-section>

      <s-section heading="Plans">
        <s-table>
          <s-table-header-row>
            <s-table-header listSlot="primary">Plan</s-table-header>
            <s-table-header>Price</s-table-header>
            <s-table-header>Includes</s-table-header>
          </s-table-header-row>
          <s-table-body>
            <s-table-row>
              <s-table-cell>Free</s-table-cell>
              <s-table-cell>$0</s-table-cell>
              <s-table-cell>{FREE_PRODUCT_LIMITS} product limits</s-table-cell>
            </s-table-row>
            <s-table-row>
              <s-table-cell>Pro</s-table-cell>
              <s-table-cell>
                ${PRO_PRICE_USD}/month, {PRO_TRIAL_DAYS}-day free trial
              </s-table-cell>
              <s-table-cell>Unlimited product limits, cart-wide minimums and maximums, minimum order value</s-table-cell>
            </s-table-row>
          </s-table-body>
        </s-table>
      </s-section>

      <s-modal id="cancel-modal" heading="Cancel Pro?">
        <s-paragraph>
          You will move to the Free plan. Your limits keep working at
          checkout, but you can only add new product limits while you have
          fewer than {FREE_PRODUCT_LIMITS}. Cart-wide limits are removed.
        </s-paragraph>
        <s-button
          slot="primary-action"
          tone="critical"
          variant="primary"
          commandFor="cancel-modal"
          command="--hide"
          onClick={() => send("cancel")}
        >
          Cancel Pro
        </s-button>
        <s-button slot="secondary-actions" commandFor="cancel-modal" command="--hide">
          Keep Pro
        </s-button>
      </s-modal>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
