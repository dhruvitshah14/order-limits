# Order Limits

A Shopify app for minimum, maximum and multiple-of order quantity limits,
enforced by Shopify at checkout (including Shop Pay and other express
checkouts).

- **Product limits:** minimum, maximum and pack size (multiples of) per product, all variants counted together.
- **Cart-wide limits (Pro):** minimum and maximum items per order, minimum order value.
- **Plans:** Free with 3 product limits; Pro $4.99/month with a 7-day trial, unlimited.

## How it works

- `extensions/order-limits-validation` is a Shopify Function (cart and checkout validation). Shopify runs it at checkout; it reads the rules and returns a message for each broken limit, which blocks checkout.
- The rules are JSON in a metafield on the app's checkout validation (`$app:order-limits.rules`). The first save creates the validation and turns it on.
- **No database.** Sessions are kept in memory; after a restart the embedded app gets a new token from Shopify on the next request.

## Requirements

Node.js 22.12 or newer.

## Checks

```sh
npm run typecheck
npm run lint
npm test            # app and function tests
npm run build
```

## Deploy

1. Create the app in the Shopify Dev Dashboard and put its Client ID in `shopify.app.toml`.
2. Host the web app (Render free web service from `render.yaml`); set `SHOPIFY_API_KEY`, `SHOPIFY_API_SECRET` and `SHOPIFY_APP_URL`.
3. `npm run deploy` (Shopify CLI) uploads the app configuration and the checkout function. It asks you to log in to Shopify the first time.

## Testing Pro before launch

Shopify only allows charges (even test charges) for apps with Public
distribution. Until then, set `PRO_TEST_SHOPS` on the server to a
comma-separated list of your own development stores (for example
`my-dev-store.myshopify.com`); they get Pro without a charge, and the Plan page
says so. Remove the setting before launch.
