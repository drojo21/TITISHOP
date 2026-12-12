// Admin inventory API (password required):
//   GET  /api/admin/products            -> full list, hidden items included
//   PUT  /api/admin/products            -> replace the whole list { products, baseUpdatedAt }
//   POST /api/admin/products?action=restore -> undo the last save
import type { Config } from "@netlify/functions";
import {
  json, requireAdmin, readCatalog, shopStore, validateProducts,
  PRODUCTS_KEY, PREVIOUS_KEY, type Catalog,
} from "../lib/shop.mts";

export default async (req: Request) => {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const store = shopStore();

  if (req.method === "GET") {
    const catalog = await readCatalog();
    const prev = await store.getMetadata(PREVIOUS_KEY);
    return json({ products: catalog?.products ?? null, updatedAt: catalog?.updatedAt ?? null, hasPrevious: !!prev });
  }

  if (req.method === "PUT") {
    let body: { products?: unknown; baseUpdatedAt?: string | null };
    try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }
    let products;
    try { products = validateProducts(body.products); } catch (e) { return json({ error: (e as Error).message }, 400); }

    const current = await readCatalog();
    // Stop two open admin pages from overwriting each other's changes.
    if (current && body.baseUpdatedAt !== undefined && body.baseUpdatedAt !== current.updatedAt) {
      return json({ error: "The inventory was changed somewhere else since you loaded it. Reload the page, then make your changes again." }, 409);
    }
    if (current) await store.setJSON(PREVIOUS_KEY, current);
    const next: Catalog = { updatedAt: new Date().toISOString(), products };
    await store.setJSON(PRODUCTS_KEY, next);
    return json({ ok: true, updatedAt: next.updatedAt, count: products.length, hasPrevious: !!current });
  }

  if (req.method === "POST" && new URL(req.url).searchParams.get("action") === "restore") {
    const prev = (await store.get(PREVIOUS_KEY, { type: "json" })) as Catalog | null;
    if (!prev) return json({ error: "There is no earlier save to go back to." }, 404);
    const current = await readCatalog();
    const restored: Catalog = { updatedAt: new Date().toISOString(), products: prev.products };
    await store.setJSON(PRODUCTS_KEY, restored);
    if (current) await store.setJSON(PREVIOUS_KEY, current);
    else await store.delete(PREVIOUS_KEY);
    return json({ ok: true, updatedAt: restored.updatedAt, products: restored.products, hasPrevious: !!current });
  }

  return json({ error: "Not allowed." }, 405);
};

export const config: Config = { path: "/api/admin/products", method: ["GET", "PUT", "POST"] };
