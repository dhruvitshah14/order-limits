// Reads and saves the limit rules. They live in a metafield on this app's
// checkout validation, which is what the checkout function reads.
import {
  FUNCTION_HANDLE,
  RULES_KEY,
  RULES_NAMESPACE,
  normalizeRules,
  type Rules,
} from "./rules";

interface AdminGraphql {
  graphql: (query: string, options?: { variables?: Record<string, unknown> }) => Promise<Response>;
}

export interface LimitsState {
  validationId: string | null;
  /** The checkout rule is switched on in Settings > Checkout. */
  enabled: boolean;
  rules: Rules;
  /** The shop's currency, for the minimum order value. */
  currencyCode: string;
}

interface GraphqlResult<T> {
  data?: T;
  errors?: { message: string }[];
}

async function run<T>(
  admin: AdminGraphql,
  query: string,
  variables?: Record<string, unknown>,
): Promise<T> {
  const response = await admin.graphql(query, variables ? { variables } : undefined);
  const json = (await response.json()) as GraphqlResult<T>;
  if (json.errors?.length || !json.data) {
    throw new Error(json.errors?.map((e) => e.message).join("; ") || "Empty GraphQL response");
  }
  return json.data;
}

function throwOnUserErrors(errors: { message: string }[] | undefined) {
  if (errors?.length) throw new Error(errors.map((e) => e.message).join("; "));
}

/** This app's validation (there is at most one), with its rules. */
export async function getLimitsState(admin: AdminGraphql): Promise<LimitsState> {
  const apiKey = process.env.SHOPIFY_API_KEY;
  const data = await run<{
    shop: { currencyCode: string };
    validations: {
      nodes: {
        id: string;
        enabled: boolean;
        shopifyFunction: { appKey: string | null } | null;
        metafield: { jsonValue: unknown } | null;
      }[];
    };
  }>(
    admin,
    `#graphql
    query OrderLimitsState($namespace: String!, $key: String!) {
      shop { currencyCode }
      validations(first: 25) {
        nodes {
          id
          enabled
          shopifyFunction { appKey }
          metafield(namespace: $namespace, key: $key) { jsonValue }
        }
      }
    }`,
    { namespace: RULES_NAMESPACE, key: RULES_KEY },
  );
  const ours = data.validations.nodes.find((v) => v.shopifyFunction?.appKey === apiKey);
  return {
    validationId: ours?.id ?? null,
    enabled: ours?.enabled ?? false,
    rules: normalizeRules(ours?.metafield?.jsonValue),
    currencyCode: data.shop.currencyCode,
  };
}

const rulesMetafield = (rules: Rules) => ({
  namespace: RULES_NAMESPACE,
  key: RULES_KEY,
  type: "json",
  value: JSON.stringify(rules),
});

/**
 * Saves the rules. The first save creates the checkout validation and turns
 * it on, so limits work without the merchant visiting Settings > Checkout.
 */
export async function saveRules(
  admin: AdminGraphql,
  validationId: string | null,
  rules: Rules,
): Promise<void> {
  if (!validationId) {
    const data = await run<{
      validationCreate: { userErrors: { message: string }[] };
    }>(
      admin,
      `#graphql
      mutation CreateOrderLimits($validation: ValidationCreateInput!) {
        validationCreate(validation: $validation) {
          validation { id }
          userErrors { field message }
        }
      }`,
      {
        validation: {
          functionHandle: FUNCTION_HANDLE,
          title: "Order Limits",
          enable: true,
          // If the function ever fails, let checkout continue rather than
          // blocking every order.
          blockOnFailure: false,
          metafields: [rulesMetafield(rules)],
        },
      },
    );
    throwOnUserErrors(data.validationCreate.userErrors);
    return;
  }

  const data = await run<{ metafieldsSet: { userErrors: { message: string }[] } }>(
    admin,
    `#graphql
    mutation SaveOrderLimits($metafields: [MetafieldsSetInput!]!) {
      metafieldsSet(metafields: $metafields) {
        userErrors { field message }
      }
    }`,
    { metafields: [{ ownerId: validationId, ...rulesMetafield(rules) }] },
  );
  throwOnUserErrors(data.metafieldsSet.userErrors);
}

/** Switches the checkout rule on, e.g. after a merchant turned it off. */
export async function enableValidation(admin: AdminGraphql, validationId: string): Promise<void> {
  const data = await run<{ validationUpdate: { userErrors: { message: string }[] } }>(
    admin,
    `#graphql
    mutation EnableOrderLimits($id: ID!) {
      validationUpdate(id: $id, validation: { enable: true }) {
        userErrors { field message }
      }
    }`,
    { id: validationId },
  );
  throwOnUserErrors(data.validationUpdate.userErrors);
}
