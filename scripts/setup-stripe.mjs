// Creates the two prices in your Stripe sandbox and prints the lines to add to .env.local.
// Run:  node --env-file=.env.local scripts/setup-stripe.mjs
import Stripe from "stripe";

const key = process.env.STRIPE_SECRET_KEY;
if (!key) { console.error("Add STRIPE_SECRET_KEY to .env.local first."); process.exit(1); }
if (!key.includes("_test_")) { console.error("This script only runs with a sandbox (test) key."); process.exit(1); }
const stripe = new Stripe(key);

async function price(lookupKey, productName, params) {
  const found = await stripe.prices.list({ lookup_keys: [lookupKey], limit: 1 });
  if (found.data[0]) return found.data[0].id;
  const product = await stripe.products.create({ name: productName });
  const created = await stripe.prices.create({ product: product.id, currency: "usd", lookup_key: lookupKey, ...params });
  return created.id;
}

// Change the amounts here (in cents) before the first run.
const monthly = await price("caseroom_monthly", "Case Room Pro", { unit_amount: 1200, recurring: { interval: "month" } });
const pack = await price("caseroom_pack5", "Case Room 5-case pack", { unit_amount: 500 });

console.log(`\nSTRIPE_PRICE_MONTHLY=${monthly}\nSTRIPE_PRICE_PACK=${pack}`);
