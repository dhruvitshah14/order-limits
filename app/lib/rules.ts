// The limit rules: stored as JSON in the validation's metafield and read by
// the checkout function (extensions/order-limits-validation/src/limits.js).
// No database or Shopify calls here.

export const RULES_NAMESPACE = "$app:order-limits";
export const RULES_KEY = "rules";
export const FUNCTION_HANDLE = "order-limits-validation";

/** Highest quantity a limit may use; keeps typos like 1e9 out. */
export const MAX_QUANTITY = 100_000;
/** Shopify metafields hold up to about 128 KB; this keeps well under it. */
export const MAX_PRODUCT_RULES = 500;

export interface ProductRule {
  productId: string; // gid://shopify/Product/123
  title: string;
  min: number | null;
  max: number | null;
  multiple: number | null;
}

export interface CartRule {
  minItems: number | null;
  maxItems: number | null;
  minSubtotal: number | null; // in the shop's currency
}

export interface Rules {
  version: 1;
  products: ProductRule[];
  cart: CartRule;
}

export const emptyRules = (): Rules => ({
  version: 1,
  products: [],
  cart: { minItems: null, maxItems: null, minSubtotal: null },
});

const wholeOrNull = (value: unknown): number | null => {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= MAX_QUANTITY ? n : null;
};

const amountOrNull = (value: unknown): number | null => {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? Math.round(n * 100) / 100 : null;
};

/** Reads whatever is stored, dropping anything malformed. */
export function normalizeRules(raw: unknown): Rules {
  const rules = emptyRules();
  if (!raw || typeof raw !== "object") return rules;
  const value = raw as { products?: unknown; cart?: Record<string, unknown> };

  if (Array.isArray(value.products)) {
    const seen = new Set<string>();
    for (const item of value.products as Record<string, unknown>[]) {
      const productId = typeof item?.productId === "string" ? item.productId : "";
      if (!productId.startsWith("gid://shopify/Product/") || seen.has(productId)) continue;
      seen.add(productId);
      rules.products.push({
        productId,
        title: typeof item.title === "string" ? item.title.slice(0, 255) : "",
        min: wholeOrNull(item.min),
        max: wholeOrNull(item.max),
        multiple: wholeOrNull(item.multiple),
      });
    }
  }
  if (value.cart && typeof value.cart === "object") {
    rules.cart = {
      minItems: wholeOrNull(value.cart.minItems),
      maxItems: wholeOrNull(value.cart.maxItems),
      minSubtotal: amountOrNull(value.cart.minSubtotal),
    };
  }
  return rules;
}

export type FieldErrors = Partial<Record<"product" | "min" | "max" | "multiple" | "minItems" | "maxItems" | "minSubtotal" | "form", string>>;

type Parsed<T> = { ok: true; value: T } | { ok: false; errors: FieldErrors };

/** "" means no limit; anything else must be a whole number in range. */
function parseQuantity(
  text: FormDataEntryValue | null,
  field: keyof FieldErrors,
  errors: FieldErrors,
): number | null {
  const value = String(text ?? "").trim();
  if (value === "") return null;
  if (!/^\d+$/.test(value) || Number(value) < 1 || Number(value) > MAX_QUANTITY) {
    errors[field] = `Enter a whole number from 1 to ${MAX_QUANTITY.toLocaleString("en-US")}, or leave it empty.`;
    return null;
  }
  return Number(value);
}

export function parseProductRuleForm(form: FormData): Parsed<ProductRule> {
  const errors: FieldErrors = {};
  const productId = String(form.get("productId") ?? "");
  const title = String(form.get("title") ?? "").trim().slice(0, 255);
  if (!productId.startsWith("gid://shopify/Product/")) errors.product = "Choose a product.";

  const min = parseQuantity(form.get("min"), "min", errors);
  const max = parseQuantity(form.get("max"), "max", errors);
  const multiple = parseQuantity(form.get("multiple"), "multiple", errors);

  if (min !== null && max !== null && min > max) {
    errors.max = "The maximum must be at least the minimum.";
  }
  if (multiple !== null && multiple < 2) {
    errors.multiple = "Use 2 or more, or leave it empty.";
  }
  if (multiple !== null && max !== null && max < multiple && !errors.max) {
    errors.max = `With multiples of ${multiple}, the maximum must be at least ${multiple}.`;
  }
  if (!errors.min && !errors.max && !errors.multiple && min === null && max === null && multiple === null) {
    errors.form = "Set at least one limit: minimum, maximum or multiple.";
  }

  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { productId, title, min, max, multiple } };
}

export function parseCartRuleForm(form: FormData): Parsed<CartRule> {
  const errors: FieldErrors = {};
  const minItems = parseQuantity(form.get("minItems"), "minItems", errors);
  const maxItems = parseQuantity(form.get("maxItems"), "maxItems", errors);
  const subtotalText = String(form.get("minSubtotal") ?? "").trim();
  let minSubtotal: number | null = null;
  if (subtotalText !== "") {
    if (!/^\d+(\.\d{1,2})?$/.test(subtotalText) || Number(subtotalText) <= 0) {
      errors.minSubtotal = "Enter an amount like 50 or 49.99, or leave it empty.";
    } else {
      minSubtotal = Number(subtotalText);
    }
  }
  if (minItems !== null && maxItems !== null && minItems > maxItems) {
    errors.maxItems = "The maximum must be at least the minimum.";
  }
  if (Object.keys(errors).length) return { ok: false, errors };
  return { ok: true, value: { minItems, maxItems, minSubtotal } };
}

/** Adds the rule, or replaces the one for the same product. */
export function upsertProductRule(rules: Rules, rule: ProductRule): Rules {
  const products = rules.products.filter((p) => p.productId !== rule.productId);
  return { ...rules, products: [...products, rule] };
}

export function removeProductRule(rules: Rules, productId: string): Rules {
  return { ...rules, products: rules.products.filter((p) => p.productId !== productId) };
}

export const hasCartRule = (cart: CartRule) =>
  cart.minItems !== null || cart.maxItems !== null || cart.minSubtotal !== null;

/** "123" or a product gid -> the gid. Anything else -> null. */
export function productGid(value: string | undefined): string | null {
  if (!value) return null;
  if (/^\d+$/.test(value)) return `gid://shopify/Product/${value}`;
  return /^gid:\/\/shopify\/Product\/\d+$/.test(value) ? value : null;
}

export const productNumericId = (gid: string) => gid.slice(gid.lastIndexOf("/") + 1);

/** Short text for the rules list, e.g. "Min 2 · Max 10 · Multiples of 2". */
export function describeRule(rule: Pick<ProductRule, "min" | "max" | "multiple">): string {
  const parts: string[] = [];
  if (rule.min !== null) parts.push(`Min ${rule.min}`);
  if (rule.max !== null) parts.push(`Max ${rule.max}`);
  if (rule.multiple !== null) parts.push(`Multiples of ${rule.multiple}`);
  return parts.join(" · ") || "No limit";
}
