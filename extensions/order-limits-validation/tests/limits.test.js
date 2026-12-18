import { describe, expect, it } from "vitest";
import { checkLimits } from "../src/limits";
import { cartValidationsGenerateRun } from "../src/cart_validations_generate_run";

const SOAP = "gid://shopify/Product/1";
const TEA = "gid://shopify/Product/2";

const line = (productId, title, quantity) => ({
  quantity,
  merchandise: { __typename: "ProductVariant", product: { id: productId, title } },
});

const input = (lines, subtotal = "100.00", rate = "1.0", currency = "USD") => ({
  cart: { lines, cost: { subtotalAmount: { amount: subtotal, currencyCode: currency } } },
  presentmentCurrencyRate: rate,
});

describe("product limits", () => {
  const rules = { products: [{ productId: SOAP, title: "Soap", min: 2, max: 5, multiple: null }] };

  it("passes inside the limits", () => {
    expect(checkLimits(rules, input([line(SOAP, "Soap", 3)]))).toEqual([]);
  });

  it("blocks below the minimum", () => {
    expect(checkLimits(rules, input([line(SOAP, "Soap", 1)]))).toEqual([
      "Soap: the minimum is 2 units. Your cart has 1.",
    ]);
  });

  it("blocks above the maximum", () => {
    expect(checkLimits(rules, input([line(SOAP, "Soap", 6)]))).toEqual([
      "Soap: the maximum is 5 units per order. Your cart has 6.",
    ]);
  });

  it("adds up all variants of a product", () => {
    const cart = input([line(SOAP, "Soap", 3), line(SOAP, "Soap", 3)]);
    expect(checkLimits(rules, cart)).toHaveLength(1);
  });

  it("checks multiples", () => {
    const packs = { products: [{ productId: TEA, multiple: 6 }] };
    expect(checkLimits(packs, input([line(TEA, "Tea", 12)]))).toEqual([]);
    expect(checkLimits(packs, input([line(TEA, "Tea", 8)]))[0]).toContain("multiples of 6");
  });

  it("ignores products that are not in the cart", () => {
    expect(checkLimits(rules, input([line(TEA, "Tea", 1)]))).toEqual([]);
  });

  it("says unit for one", () => {
    const one = { products: [{ productId: SOAP, max: 1 }] };
    expect(checkLimits(one, input([line(SOAP, "Soap", 2)]))[0]).toContain("maximum is 1 unit per");
  });
});

describe("cart limits", () => {
  it("checks the total number of items", () => {
    const rules = { cart: { minItems: 3, maxItems: 10 } };
    expect(checkLimits(rules, input([line(SOAP, "Soap", 2)]))[0]).toContain("at least 3 units");
    expect(checkLimits(rules, input([line(SOAP, "Soap", 11)]))[0]).toContain("at most 10 units");
    expect(checkLimits(rules, input([line(SOAP, "Soap", 5)]))).toEqual([]);
  });

  it("converts the minimum order value to the customer's currency", () => {
    const rules = { cart: { minSubtotal: 50 } };
    // Shop currency USD, customer pays in INR at 85.
    expect(checkLimits(rules, input([line(SOAP, "Soap", 1)], "4000.00", "85", "INR"))).toEqual([
      "The minimum order is 4250.00 INR. Your cart is 4000.00 INR.",
    ]);
    expect(checkLimits(rules, input([line(SOAP, "Soap", 1)], "4250.00", "85", "INR"))).toEqual([]);
  });

  it("does nothing for an empty cart", () => {
    expect(checkLimits({ cart: { minItems: 3, minSubtotal: 50 } }, input([], "0"))).toEqual([]);
  });
});

describe("bad rules never block checkout", () => {
  it.each([null, undefined, "text", 42, {}, { products: "x" }, { products: [{ min: 3 }] }])(
    "%j",
    (rules) => {
      expect(checkLimits(rules, input([line(SOAP, "Soap", 1)]))).toEqual([]);
    },
  );

  it("treats zero, negative and decimals as no limit", () => {
    const rules = { products: [{ productId: SOAP, min: 0, max: -1, multiple: 2.5 }] };
    expect(checkLimits(rules, input([line(SOAP, "Soap", 3)]))).toEqual([]);
  });
});

describe("cartValidationsGenerateRun", () => {
  it("returns one validationAdd with cart-level errors", () => {
    const result = cartValidationsGenerateRun({
      ...input([line(SOAP, "Soap", 1)]),
      validation: { metafield: { jsonValue: { products: [{ productId: SOAP, min: 2 }] } } },
    });
    expect(result).toEqual({
      operations: [
        {
          validationAdd: {
            errors: [{ message: "Soap: the minimum is 2 units. Your cart has 1.", target: "$.cart" }],
          },
        },
      ],
    });
  });

  it("passes when no rules are saved yet", () => {
    const result = cartValidationsGenerateRun({ ...input([line(SOAP, "Soap", 1)]), validation: { metafield: null } });
    expect(result.operations[0].validationAdd.errors).toEqual([]);
  });
});

describe("while the customer changes the cart", () => {
  const inCart = (lines, subtotal = "10.00") => ({
    ...input(lines, subtotal),
    buyerJourney: { step: "CART_INTERACTION" },
  });
  const atCheckout = (lines, subtotal = "10.00") => ({
    ...input(lines, subtotal),
    buyerJourney: { step: "CHECKOUT_COMPLETION" },
  });
  const rules = {
    products: [
      { productId: SOAP, title: "Soap", min: 2, max: 5, multiple: null },
      { productId: TEA, title: "Tea", min: null, max: null, multiple: 6 },
    ],
    cart: { minItems: 3, maxItems: 8, minSubtotal: 50 },
  };

  it("lets the first item in, however small the cart", () => {
    expect(checkLimits(rules, inCart([line(SOAP, "Soap", 1)]))).toEqual([]);
    expect(checkLimits(rules, inCart([line(TEA, "Tea", 1)]))).toEqual([]);
  });

  it("still blocks going over a maximum", () => {
    expect(checkLimits(rules, inCart([line(SOAP, "Soap", 6)]))).toEqual([
      "Soap: the maximum is 5 units per order. Your cart has 6.",
    ]);
    expect(checkLimits(rules, inCart([line(SOAP, "Soap", 4), line(TEA, "Tea", 6)]))).toEqual([
      "Orders can have at most 8 units. Your cart has 10.",
    ]);
  });

  it("applies minimums, pack sizes and order value at checkout", () => {
    expect(checkLimits(rules, atCheckout([line(SOAP, "Soap", 1), line(TEA, "Tea", 1)]))).toEqual([
      "Soap: the minimum is 2 units. Your cart has 1.",
      "Tea: order in multiples of 6 (for example 6, 12). Your cart has 1.",
      "Orders need at least 3 units. Your cart has 2.",
      "The minimum order is 50.00 USD. Your cart is 10.00 USD.",
    ]);
  });
});
