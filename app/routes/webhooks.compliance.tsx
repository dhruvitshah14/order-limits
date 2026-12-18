import type { ActionFunctionArgs } from "react-router";
import { authenticate } from "../shopify.server";

// Mandatory privacy webhooks for App Store apps. The app keeps no customer
// data and no shop data of its own: the limit rules are stored in the shop's
// own Shopify metafield, which Shopify removes with the shop. So there is
// nothing to return or delete; authenticate.webhook checks the signature.
export const action = async ({ request }: ActionFunctionArgs) => {
  const { shop, topic } = await authenticate.webhook(request);
  console.log(`Received ${topic} webhook for ${shop}`);
  return new Response();
};
