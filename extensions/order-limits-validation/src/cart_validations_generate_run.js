// @ts-check
import { checkLimits } from "./limits";

/**
 * Shopify runs this at checkout. Every message returned blocks checkout until
 * the customer changes the cart.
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
