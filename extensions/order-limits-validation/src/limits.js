// @ts-check
// The limit check itself, kept free of Shopify types so it can be tested on
// its own and shared with the admin app's tests.

/**
 * @typedef {{ productId: string, title?: string, min?: number|null, max?: number|null, multiple?: number|null }} ProductRule
 * @typedef {{ minItems?: number|null, maxItems?: number|null, minSubtotal?: number|null }} CartRule
 * @typedef {{ version?: number, products?: ProductRule[], cart?: CartRule }} Rules
 */

/**
 * A whole number of at least 1, or null for "no limit".
 * @param {unknown} value
 * @returns {number | null}
 */
function limit(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 ? n : null;
}

/**
 * A positive amount, or null for "no limit".
 * @param {unknown} value
 * @returns {number | null}
 */
function amount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : null;
}

/** @param {number} n */
const units = (n) => `${n} ${n === 1 ? "unit" : "units"}`;

/**
 * Returns one message per broken limit; an empty list lets checkout continue.
 * Bad or missing rules never block checkout.
 *
 * Shopify also runs the check on every cart change (buyer journey step
 * CART_INTERACTION) and refuses the change if there is a message. There only
 * maximums apply: a minimum, a pack size or a minimum order value would stop
 * customers from adding their first item. Everything applies at checkout.
 *
 * @param {unknown} rawRules the JSON stored in the validation's metafield
 * @param {any} input the function input (cart lines, subtotal, currency rate)
 * @returns {string[]}
 */
export function checkLimits(rawRules, input) {
  if (!rawRules || typeof rawRules !== "object") return [];
  const rules = /** @type {Rules} */ (rawRules);
  const lines = Array.isArray(input?.cart?.lines) ? input.cart.lines : [];
  const inCart = input?.buyerJourney?.step === "CART_INTERACTION";
  /** @type {string[]} */
  const messages = [];

  // Quantity per product, all variants together.
  /** @type {Map<string, {quantity: number, title: string}>} */
  const byProduct = new Map();
  let totalItems = 0;
  for (const line of lines) {
    const quantity = Number(line?.quantity) || 0;
    totalItems += quantity;
    const product = line?.merchandise?.product;
    if (!product?.id) continue;
    const entry = byProduct.get(product.id) ?? { quantity: 0, title: product.title ?? "" };
    entry.quantity += quantity;
    byProduct.set(product.id, entry);
  }

  for (const rule of Array.isArray(rules.products) ? rules.products : []) {
    const entry = rule?.productId ? byProduct.get(rule.productId) : undefined;
    if (!entry || entry.quantity <= 0) continue; // limits only apply to products in the cart
    const name = entry.title || rule.title || "This product";
    const min = inCart ? null : limit(rule.min);
    const max = limit(rule.max);
    const multiple = inCart ? null : limit(rule.multiple);
    const have = entry.quantity;

    if (min !== null && have < min) {
      messages.push(`${name}: the minimum is ${units(min)}. Your cart has ${have}.`);
    } else if (max !== null && have > max) {
      messages.push(`${name}: the maximum is ${units(max)} per order. Your cart has ${have}.`);
    } else if (multiple !== null && multiple > 1 && have % multiple !== 0) {
      messages.push(`${name}: order in multiples of ${multiple} (for example ${multiple}, ${multiple * 2}). Your cart has ${have}.`);
    }
  }

  const cart = rules.cart ?? {};
  if (totalItems > 0) {
    const minItems = inCart ? null : limit(cart.minItems);
    const maxItems = limit(cart.maxItems);
    if (minItems !== null && totalItems < minItems) {
      messages.push(`Orders need at least ${units(minItems)}. Your cart has ${totalItems}.`);
    }
    if (maxItems !== null && totalItems > maxItems) {
      messages.push(`Orders can have at most ${units(maxItems)}. Your cart has ${totalItems}.`);
    }

    // The rule is in the shop's currency; the cart may be in the customer's.
    const minSubtotal = inCart ? null : amount(cart.minSubtotal);
    const subtotal = Number(input?.cart?.cost?.subtotalAmount?.amount);
    if (minSubtotal !== null && Number.isFinite(subtotal)) {
      const rate = Number(input?.presentmentCurrencyRate) || 1;
      const needed = minSubtotal * rate;
      if (subtotal + 0.005 < needed) {
        const currency = input?.cart?.cost?.subtotalAmount?.currencyCode ?? "";
        messages.push(
          `The minimum order is ${needed.toFixed(2)} ${currency}. Your cart is ${subtotal.toFixed(2)} ${currency}.`.replace(/ +\./g, "."),
        );
      }
    }
  }

  return messages;
}
