import { useEffect, useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { useActionData, useLoaderData, useNavigate, useNavigation, useSubmit } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { getShopPlan } from "../lib/plan.server";
import { FREE_PRODUCT_LIMITS, UPGRADE_FOR_MORE, canAddProductLimit } from "../lib/plans";
import {
  describeRule,
  hasCartRule,
  parseCartRuleForm,
  productNumericId,
  type FieldErrors,
} from "../lib/rules";
import { enableValidation, getLimitsState, saveRules } from "../lib/validation.server";

export const loader = async ({ request }: LoaderFunctionArgs) => {
  const { admin, billing, session } = await authenticate.admin(request);
  const [state, plan] = await Promise.all([
    getLimitsState(admin),
    getShopPlan(billing, session.shop),
  ]);
  return {
    ...state,
    isPro: plan.isPro,
    canAdd: canAddProductLimit(plan.isPro, state.rules.products.length),
  };
};

type ActionResult = { ok: true; message: string } | { ok: false; errors: FieldErrors };

export const action = async ({ request }: ActionFunctionArgs): Promise<ActionResult> => {
  const { admin, billing, session } = await authenticate.admin(request);
  const form = await request.formData();
  const intent = String(form.get("intent"));

  try {
    const state = await getLimitsState(admin);

    if (intent === "enable" && state.validationId) {
      await enableValidation(admin, state.validationId);
      return { ok: true, message: "Limits are on at checkout" };
    }

    if (intent === "cart") {
      const parsed = parseCartRuleForm(form);
      if (!parsed.ok) return { ok: false, errors: parsed.errors };
      const plan = await getShopPlan(billing, session.shop);
      if (!plan.isPro && hasCartRule(parsed.value)) {
        return { ok: false, errors: { form: "Cart-wide limits are part of Pro." } };
      }
      await saveRules(admin, state.validationId, { ...state.rules, cart: parsed.value });
      return { ok: true, message: "Cart limits saved" };
    }
  } catch (error) {
    console.error(`Saving limits failed for ${session.shop}`, error);
    return { ok: false, errors: { form: "Could not save. Try again." } };
  }
  return { ok: false, errors: { form: "Unknown action." } };
};

const text = (n: number | null) => (n === null ? "" : String(n));

export default function Limits() {
  const data = useLoaderData<typeof loader>();
  const result = useActionData<typeof action>();
  const navigate = useNavigate();
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();
  const busyIntent = navigation.state === "submitting" ? navigation.formData?.get("intent") : null;
  const errors = result && !result.ok ? result.errors : {};

  const [minItems, setMinItems] = useState(text(data.rules.cart.minItems));
  const [maxItems, setMaxItems] = useState(text(data.rules.cart.maxItems));
  const [minSubtotal, setMinSubtotal] = useState(text(data.rules.cart.minSubtotal));

  useEffect(() => {
    if (result?.ok) shopify.toast.show(result.message);
  }, [result, shopify]);

  const send = (fields: Record<string, string>) => {
    const form = new FormData();
    for (const [k, v] of Object.entries(fields)) form.set(k, v);
    submit(form, { method: "post" });
  };

  const products = [...data.rules.products].sort((a, b) => a.title.localeCompare(b.title));

  return (
    <s-page heading="Order limits">
      <s-button
        slot="primary-action"
        variant="primary"
        onClick={() => navigate("/app/limits/new")}
        {...(data.canAdd ? {} : { disabled: true })}
      >
        Add product limit
      </s-button>

      {data.validationId && !data.enabled && (
        <s-banner tone="warning" heading="Limits are off at checkout">
          The checkout rule was turned off, so customers can order any amount.{" "}
          <s-button onClick={() => send({ intent: "enable" })} {...(busyIntent === "enable" ? { loading: true } : {})}>
            Turn on
          </s-button>
        </s-banner>
      )}
      {!data.validationId && (
        <s-banner tone="info" heading="Get started">
          Add your first product limit. It starts working at checkout as soon
          as you save it.
        </s-banner>
      )}
      {errors.form && (
        <s-banner tone="critical" heading="Not saved">
          {errors.form}
        </s-banner>
      )}

      <s-section heading="Product limits" padding="none">
        {products.length === 0 ? (
          <s-box padding="base">
            <s-paragraph>No product limits yet.</s-paragraph>
          </s-box>
        ) : (
          <s-table>
            <s-table-header-row>
              <s-table-header listSlot="primary">Product</s-table-header>
              <s-table-header>Limit</s-table-header>
            </s-table-header-row>
            <s-table-body>
              {products.map((rule) => (
                <s-table-row key={rule.productId}>
                  <s-table-cell>
                    <s-link href={`/app/limits/${productNumericId(rule.productId)}`}>
                      {rule.title || "Untitled product"}
                    </s-link>
                  </s-table-cell>
                  <s-table-cell>{describeRule(rule)}</s-table-cell>
                </s-table-row>
              ))}
            </s-table-body>
          </s-table>
        )}
        {!data.isPro && (
          <s-box padding="base">
            <s-text color="subdued">
              {products.length} of {FREE_PRODUCT_LIMITS} product limits used on the Free plan.
              {!data.canAdd && " "}
              {!data.canAdd && <s-link href="/app/billing">Upgrade for unlimited</s-link>}
            </s-text>
          </s-box>
        )}
      </s-section>

      <s-section heading="Cart-wide limits">
        <s-stack direction="block" gap="base">
          <s-paragraph>
            Apply to the whole cart. Leave a box empty for no limit.
          </s-paragraph>
          {!data.isPro && (
            <s-banner tone="info">
              {UPGRADE_FOR_MORE} <s-link href="/app/billing">See plans</s-link>
            </s-banner>
          )}
          <s-number-field
            label="Minimum items per order"
            value={minItems}
            min={1}
            step={1}
            error={errors.minItems}
            {...(data.isPro ? {} : { disabled: true })}
            onInput={(e) => setMinItems(e.currentTarget.value)}
          />
          <s-number-field
            label="Maximum items per order"
            value={maxItems}
            min={1}
            step={1}
            error={errors.maxItems}
            {...(data.isPro ? {} : { disabled: true })}
            onInput={(e) => setMaxItems(e.currentTarget.value)}
          />
          <s-money-field
            label={`Minimum order value (${data.currencyCode})`}
            value={minSubtotal}
            error={errors.minSubtotal}
            details="Before shipping and taxes. Customers paying in another currency see the converted amount."
            {...(data.isPro ? {} : { disabled: true })}
            onInput={(e) => setMinSubtotal(e.currentTarget.value)}
          />
          {data.isPro && (
            <s-stack direction="inline" gap="base">
              <s-button
                onClick={() => send({ intent: "cart", minItems, maxItems, minSubtotal })}
                {...(busyIntent === "cart" ? { loading: true } : {})}
              >
                Save cart limits
              </s-button>
            </s-stack>
          )}
        </s-stack>
      </s-section>

      <s-section slot="aside" heading="How it works">
        <s-paragraph>
          Limits are checked by Shopify at checkout, including Shop Pay and
          other express checkouts. If a cart breaks a limit, checkout shows the
          reason and won&apos;t continue until the customer changes the cart.
        </s-paragraph>
      </s-section>
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
