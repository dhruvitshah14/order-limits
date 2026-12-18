import { useState } from "react";
import type {
  ActionFunctionArgs,
  HeadersFunction,
  LoaderFunctionArgs,
} from "react-router";
import { redirect, useActionData, useLoaderData, useNavigation, useSubmit } from "react-router";
import { boundary } from "@shopify/shopify-app-react-router/server";
import { useAppBridge } from "@shopify/app-bridge-react";
import { authenticate } from "../shopify.server";
import { getShopPlan } from "../lib/plan.server";
import { UPGRADE_FOR_MORE, canAddProductLimit } from "../lib/plans";
import {
  MAX_PRODUCT_RULES,
  parseProductRuleForm,
  productGid,
  removeProductRule,
  upsertProductRule,
  type FieldErrors,
} from "../lib/rules";
import { getLimitsState, saveRules } from "../lib/validation.server";

// /app/limits/new adds a limit; /app/limits/<product id> edits one.
export const loader = async ({ request, params }: LoaderFunctionArgs) => {
  const { admin } = await authenticate.admin(request);
  if (params.id === "new") return { rule: null };

  const gid = productGid(params.id);
  const state = await getLimitsState(admin);
  const rule = gid ? state.rules.products.find((p) => p.productId === gid) : undefined;
  if (!rule) throw redirect("/app");
  return { rule };
};

export const action = async ({ request, params }: ActionFunctionArgs): Promise<{ errors: FieldErrors }> => {
  const { admin, billing, session } = await authenticate.admin(request);
  const form = await request.formData();

  try {
    const state = await getLimitsState(admin);

    if (form.get("intent") === "delete") {
      const gid = productGid(params.id);
      if (gid) await saveRules(admin, state.validationId, removeProductRule(state.rules, gid));
      throw redirect("/app");
    }

    const parsed = parseProductRuleForm(form);
    if (!parsed.ok) return { errors: parsed.errors };

    const isNew = !state.rules.products.some((p) => p.productId === parsed.value.productId);
    if (isNew) {
      const plan = await getShopPlan(billing, session.shop);
      if (!canAddProductLimit(plan.isPro, state.rules.products.length)) {
        return { errors: { form: UPGRADE_FOR_MORE } };
      }
      if (state.rules.products.length >= MAX_PRODUCT_RULES) {
        return { errors: { form: `You can have up to ${MAX_PRODUCT_RULES} product limits.` } };
      }
    }

    await saveRules(admin, state.validationId, upsertProductRule(state.rules, parsed.value));
  } catch (error) {
    if (error instanceof Response) throw error;
    console.error(`Saving a product limit failed for ${session.shop}`, error);
    return { errors: { form: "Could not save. Try again." } };
  }
  throw redirect("/app");
};

interface Picked {
  productId: string;
  title: string;
}

const text = (n: number | null | undefined) => (n === null || n === undefined ? "" : String(n));

export default function ProductLimit() {
  const { rule } = useLoaderData<typeof loader>();
  const errors = useActionData<typeof action>()?.errors ?? {};
  const submit = useSubmit();
  const navigation = useNavigation();
  const shopify = useAppBridge();
  const busyIntent = navigation.state === "submitting" ? navigation.formData?.get("intent") : null;

  const [picked, setPicked] = useState<Picked | null>(
    rule ? { productId: rule.productId, title: rule.title } : null,
  );
  const [min, setMin] = useState(text(rule?.min));
  const [max, setMax] = useState(text(rule?.max));
  const [multiple, setMultiple] = useState(text(rule?.multiple));

  const pickProduct = async () => {
    try {
      const selection = await shopify.resourcePicker({ type: "product", multiple: false });
      const product = selection?.[0];
      if (product?.id) setPicked({ productId: product.id, title: product.title });
    } catch {
      shopify.toast.show("Could not open the product picker", { isError: true });
    }
  };

  const send = (intent: "save" | "delete") => {
    const form = new FormData();
    form.set("intent", intent);
    form.set("productId", picked?.productId ?? "");
    form.set("title", picked?.title ?? "");
    form.set("min", min);
    form.set("max", max);
    form.set("multiple", multiple);
    submit(form, { method: "post" });
  };

  return (
    <s-page heading={rule ? rule.title || "Product limit" : "Add product limit"} inlineSize="small">
      <s-link slot="breadcrumb-actions" href="/app">
        Limits
      </s-link>
      <s-button
        slot="primary-action"
        variant="primary"
        onClick={() => send("save")}
        {...(busyIntent === "save" ? { loading: true } : {})}
      >
        Save
      </s-button>
      {rule && (
        <s-button slot="secondary-actions" tone="critical" commandFor="delete-modal" command="--show">
          Delete limit
        </s-button>
      )}

      {errors.form && (
        <s-banner tone="critical" heading="Not saved">
          {errors.form}{" "}
          {errors.form.includes("Upgrade") && <s-link href="/app/billing">See plans</s-link>}
        </s-banner>
      )}

      <s-section heading="Product">
        <s-stack direction="block" gap="base">
          {picked ? (
            <s-paragraph>
              <s-text type="strong">{picked.title}</s-text>
            </s-paragraph>
          ) : (
            <s-paragraph>No product chosen.</s-paragraph>
          )}
          {errors.product && !picked && <s-text tone="critical">{errors.product}</s-text>}
          {!rule && (
            <s-button onClick={pickProduct}>{picked ? "Change product" : "Choose product"}</s-button>
          )}
        </s-stack>
      </s-section>

      <s-section heading="Limits">
        <s-stack direction="block" gap="base">
          <s-paragraph>
            Counted per order, all variants of the product together. Leave a
            box empty for no limit.
          </s-paragraph>
          <s-number-field
            label="Minimum quantity"
            value={min}
            min={1}
            step={1}
            error={errors.min}
            onInput={(e) => setMin(e.currentTarget.value)}
          />
          <s-number-field
            label="Maximum quantity"
            value={max}
            min={1}
            step={1}
            error={errors.max}
            details="For example 2 to stop resellers buying a limited drop."
            onInput={(e) => setMax(e.currentTarget.value)}
          />
          <s-number-field
            label="Sell in multiples of"
            value={multiple}
            min={2}
            step={1}
            error={errors.multiple}
            details="For example 6 for six-packs: 6, 12 and 18 are allowed, 8 is not."
            onInput={(e) => setMultiple(e.currentTarget.value)}
          />
        </s-stack>
      </s-section>

      {rule && (
        <s-modal id="delete-modal" heading="Delete this limit?">
          <s-paragraph>
            Customers will be able to order any amount of {rule.title || "this product"}.
          </s-paragraph>
          <s-button
            slot="primary-action"
            tone="critical"
            variant="primary"
            commandFor="delete-modal"
            command="--hide"
            onClick={() => send("delete")}
          >
            Delete
          </s-button>
          <s-button slot="secondary-actions" commandFor="delete-modal" command="--hide">
            Cancel
          </s-button>
        </s-modal>
      )}
    </s-page>
  );
}

export const headers: HeadersFunction = (headersArgs) => {
  return boundary.headers(headersArgs);
};
