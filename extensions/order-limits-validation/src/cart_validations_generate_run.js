// @ts-check
import { checkLimits } from "./limits";

/**
 * Shopify runs this on cart changes and at checkout. A message returned blocks
 * the cart change, or checkout until the customer changes the cart.
 *
 * @param {any} input the result of cart_validations_generate_run.graphql
 */
export function cartValidationsGenerateRun(input) {
  const messages = checkLimits(input?.validation?.metafield?.jsonValue, input);
  return {
    operations: [
      {
        validationAdd: {
          errors: messages.map((message) => ({ message, target: "$.cart" })),
        },
      },
    ],
  };
}
