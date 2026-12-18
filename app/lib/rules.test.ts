import { describe, expect, it } from "vitest";
import {
  describeRule,
  emptyRules,
  hasCartRule,
  normalizeRules,
  parseCartRuleForm,
  parseProductRuleForm,
  productGid,
  removeProductRule,
  upsertProductRule,
} from "./rules";
import { canAddProductLimit, FREE_PRODUCT_LIMITS, isProTestShop } from "./plans";
// The checkout function, so the stored shape and the check stay in step.
import { checkLimits } from "../../extensions/order-limits-validation/src/limits.js";

const SOAP = "gid://shopify/Product/1";
const form = (fields: Record<string, string>) => {
  const data = new FormData();
  for (const [k, v] of Object.entries(fields)) data.set(k, v);
  return data;
};

describe("parseProductRuleForm", () => {
  it("accepts a product with any of the limits", () => {
    const parsed = parseProductRuleForm(form({ productId: SOAP, title: "Soap", min: "2", max: "10", multiple: "" }));
    expect(parsed).toEqual({
      ok: true,
      value: { productId: SOAP, title: "Soap", min: 2, max: 10, multiple: null },
    });
  });

  it("needs a product and at least one limit", () => {
    const parsed = parseProductRuleForm(form({ productId: "", min: "", max: "", multiple: "" }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.errors.product).toBeDefined();
      expect(parsed.errors.form).toBeDefined();
    }
  });

  it.each([
    [{ min: "0" }, "min"],
    [{ min: "1.5" }, "min"],
    [{ max: "-3" }, "max"],
    [{ min: "5", max: "2" }, "max"],
    [{ multiple: "1" }, "multiple"],
    [{ multiple: "6", max: "4" }, "max"],
    [{ max: "100001" }, "max"],
  ])("rejects %j", (fields, field) => {
    const parsed = parseProductRuleForm(form({ productId: SOAP, ...fields }));
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) expect(parsed.errors[field as "min"]).toBeDefined();
  });
});

describe("parseCartRuleForm", () => {
  it("allows all empty, which turns cart limits off", () => {
    const parsed = parseCartRuleForm(form({ minItems: "", maxItems: "", minSubtotal: "" }));
    expect(parsed).toEqual({ ok: true, value: { minItems: null, maxItems: null, minSubtotal: null } });
    if (parsed.ok) expect(hasCartRule(parsed.value)).toBe(false);
  });

  it("reads amounts with up to 2 decimals", () => {
    const parsed = parseCartRuleForm(form({ minSubtotal: "49.99" }));
    expect(parsed.ok && parsed.value.minSubtotal).toBe(49.99);
    expect(parseCartRuleForm(form({ minSubtotal: "4.999" })).ok).toBe(false);
    expect(parseCartRuleForm(form({ minSubtotal: "0" })).ok).toBe(false);
  });

  it("checks min against max", () => {
    expect(parseCartRuleForm(form({ minItems: "5", maxItems: "3" })).ok).toBe(false);
  });
});

describe("normalizeRules", () => {
  it("drops malformed and duplicate entries", () => {
    const rules = normalizeRules({
      products: [
        { productId: SOAP, title: "Soap", min: 2 },
        { productId: SOAP, title: "Again", min: 9 },
        { productId: "gid://shopify/Collection/5", min: 1 },
        { productId: "gid://shopify/Product/2", max: "x" },
      ],
      cart: { minItems: 3, maxItems: -1, minSubtotal: "12.345" },
    });
    expect(rules.products).toEqual([
      { productId: SOAP, title: "Soap", min: 2, max: null, multiple: null },
      { productId: "gid://shopify/Product/2", title: "", min: null, max: null, multiple: null },
    ]);
    expect(rules.cart).toEqual({ minItems: 3, maxItems: null, minSubtotal: 12.35 });
  });

  it("returns empty rules for nonsense", () => {
    expect(normalizeRules(null)).toEqual(emptyRules());
    expect(normalizeRules("text")).toEqual(emptyRules());
  });
});

describe("editing rules", () => {
  it("replaces the rule for the same product and removes it", () => {
    let rules = upsertProductRule(emptyRules(), { productId: SOAP, title: "Soap", min: 2, max: null, multiple: null });
    rules = upsertProductRule(rules, { productId: SOAP, title: "Soap", min: 3, max: null, multiple: null });
    expect(rules.products).toHaveLength(1);
    expect(rules.products[0].min).toBe(3);
    expect(removeProductRule(rules, SOAP).products).toEqual([]);
  });
});

describe("helpers", () => {
  it("turns ids into product gids", () => {
    expect(productGid("123")).toBe("gid://shopify/Product/123");
    expect(productGid(SOAP)).toBe(SOAP);
    expect(productGid("abc")).toBeNull();
    expect(productGid(undefined)).toBeNull();
  });

  it("describes a rule", () => {
    expect(describeRule({ min: 2, max: 10, multiple: 2 })).toBe("Min 2 · Max 10 · Multiples of 2");
    expect(describeRule({ min: null, max: null, multiple: null })).toBe("No limit");
  });

  it("limits Free shops", () => {
    expect(canAddProductLimit(false, FREE_PRODUCT_LIMITS - 1)).toBe(true);
    expect(canAddProductLimit(false, FREE_PRODUCT_LIMITS)).toBe(false);
    expect(canAddProductLimit(true, 1000)).toBe(true);
  });
});

describe("stored rules work with the checkout function", () => {
  it("blocks a cart that breaks a saved limit", () => {
    const rules = upsertProductRule(emptyRules(), { productId: SOAP, title: "Soap", min: 2, max: null, multiple: null });
    const stored = JSON.parse(JSON.stringify(rules));
    const messages = checkLimits(stored, {
      cart: {
        lines: [{ quantity: 1, merchandise: { product: { id: SOAP, title: "Soap" } } }],
        cost: { subtotalAmount: { amount: "5.00", currencyCode: "USD" } },
      },
      presentmentCurrencyRate: "1.0",
    });
    expect(messages).toEqual(["Soap: the minimum is 2 units. Your cart has 1."]);
  });
});

describe("isProTestShop", () => {
  it("matches listed shops, ignoring case and spaces", () => {
    expect(isProTestShop("Shop-A.myshopify.com", " shop-a.myshopify.com , shop-b.myshopify.com")).toBe(true);
    expect(isProTestShop("shop-b.myshopify.com", "shop-a.myshopify.com,shop-b.myshopify.com")).toBe(true);
  });

  it("is off when unset, empty or for other shops", () => {
    expect(isProTestShop("shop-a.myshopify.com", undefined)).toBe(false);
    expect(isProTestShop("shop-a.myshopify.com", "")).toBe(false);
    expect(isProTestShop("shop-a.myshopify.com", ",,")).toBe(false);
    expect(isProTestShop("shop-c.myshopify.com", "shop-a.myshopify.com")).toBe(false);
    expect(isProTestShop("shop-a.myshopify.com.evil.com", "shop-a.myshopify.com")).toBe(false);
  });
});
