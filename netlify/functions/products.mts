// Public product list for the storefront: GET /api/products
import type { Config } from "@netlify/functions";
import { json, readCatalog } from "../lib/shop.mts";

export default async () => {
  const catalog = await readCatalog();
  // No saved inventory yet: the shop falls back to the Google Sheet / products.csv.
  if (!catalog) return json({ products: null }, 404);
  const products = catalog.products
    .filter((p) => p.visible)
    .map(({ id, name, price, retail, category, qty, image }) => ({ id, name, price, retail, category, qty, image }));
  return json({ updatedAt: catalog.updatedAt, products }, 200, { "cache-control": "public, max-age=0, must-revalidate" });
};

export const config: Config = { path: "/api/products", method: "GET" };
