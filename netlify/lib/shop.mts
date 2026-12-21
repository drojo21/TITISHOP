// Shared helpers for the Titi Shop functions: storage, admin auth, validation.
import { getStore } from "@netlify/blobs";
import { createHash, timingSafeEqual } from "node:crypto";

export const PRODUCTS_KEY = "products";
export const PREVIOUS_KEY = "products-previous";
export const MAX_PRODUCTS = 3000;

// Strong consistency so the shop sees a save right away.
export const shopStore = () => getStore({ name: "shop", consistency: "strong" });
export const imageStore = () => getStore({ name: "product-images" });

export type Product = {
  id: string;
  name: string;
  price: number;
  retail: number | null;
  category: string;
  qty: number | null; // null = not tracked (always available), 0 = sold out
  image: string; // "" or "/img/<key>" or an https URL
  visible: boolean;
};

export type Catalog = { updatedAt: string; products: Product[] };

export const json = (data: unknown, status = 200, headers: Record<string, string> = {}) =>
  new Response(JSON.stringify(data), {
    status,
    headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", ...headers },
  });

const sha = (s: string) => createHash("sha256").update(s).digest();

/** Returns an error Response when the request is not from the admin, otherwise null. */
export function requireAdmin(req: Request): Response | null {
  const expected = Netlify.env.get("ADMIN_PASSWORD");
  if (!expected) return json({ error: "Admin password is not set up on the server." }, 503);
  const header = req.headers.get("authorization") || "";
  const given = header.startsWith("Bearer ") ? header.slice(7) : "";
  if (!given || !timingSafeEqual(sha(given), sha(expected))) {
    return json({ error: "Wrong password." }, 401);
  }
  return null;
}

export async function readCatalog(): Promise<Catalog | null> {
  const data = (await shopStore().get(PRODUCTS_KEY, { type: "json" })) as Catalog | null;
  return data && Array.isArray(data.products) ? data : null;
}

export const slugify = (s: string) =>
  s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100) || "item";

const IMAGE_KEY_RE = /^[a-z0-9-]{8,80}\.(jpg|png|webp|gif)$/;
export const isImageKey = (k: string) => IMAGE_KEY_RE.test(k);

function cleanImage(v: unknown): string {
  const s = String(v ?? "").trim();
  if (!s) return "";
  if (s.startsWith("/img/") && isImageKey(s.slice(5))) return s;
  if (/^https:\/\/[^\s"'<>]{4,500}$/.test(s)) return s;
  return "";
}

const toNum = (v: unknown): number | null => {
  if (v === null || v === undefined || v === "") return null;
  const n = typeof v === "number" ? v : parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
  return Number.isFinite(n) ? n : null;
};

/** Cleans a list of products sent by the admin page. Throws with a readable message on bad input. */
export function validateProducts(input: unknown): Product[] {
  if (!Array.isArray(input)) throw new Error("Products must be a list.");
  if (input.length > MAX_PRODUCTS) throw new Error(`Too many products (max ${MAX_PRODUCTS}).`);
  const seen = new Set<string>();
  return input.map((raw, i) => {
    const r = (raw ?? {}) as Record<string, unknown>;
    const name = String(r.name ?? "").trim().slice(0, 200);
    if (!name) throw new Error(`Row ${i + 1} has no product name.`);
    const price = toNum(r.price);
    if (price === null || price < 0 || price > 100000) throw new Error(`"${name}" needs a valid price.`);
    const retail = toNum(r.retail);
    const qtyNum = toNum(r.qty);
    let id = /^[a-z0-9-]{1,120}$/.test(String(r.id ?? "")) ? String(r.id) : slugify(name);
    const base = id;
    let n = 2;
    while (seen.has(id)) id = `${base}-${n++}`;
    seen.add(id);
    return {
      id,
      name,
      price: Math.round(price * 100) / 100,
      retail: retail !== null && retail > 0 ? Math.round(retail * 100) / 100 : null,
      category: String(r.category ?? "").trim().slice(0, 60) || "Other",
      qty: qtyNum === null ? null : Math.max(0, Math.min(1_000_000, Math.floor(qtyNum))),
      image: cleanImage(r.image),
      visible: r.visible !== false,
    };
  });
}

// ---- Orders -------------------------------------------------------------
// Each order is one blob, keyed "<13-digit ms timestamp>-<order no>" so keys sort by time.
export const ordersStore = () => getStore({ name: "orders", consistency: "strong" });

export type OrderItem = { id: string; name: string; qty: number; price: number };
export type StockChange = { id: string; name: string; qty: number; before: number; after: number };
export type Order = {
  key: string;
  orderNo: string;
  createdAt: string;
  status: "new" | "completed" | "cancelled";
  name: string;
  phone: string;
  email: string;
  fulfillment: string;
  notes: string;
  items: OrderItem[];
  total: number;
  completedAt?: string | null;
  stock?: StockChange[]; // what "Mark completed" took off Qty, so it can be put back exactly
  untracked?: string[];  // items whose Qty is blank (no limit) or no longer in the inventory
};

const ORDER_KEY_RE = /^\d{13}-[A-Z0-9]{1,12}$/;
export const isOrderKey = (k: string) => ORDER_KEY_RE.test(k);

/**
 * Changes Qty in the published inventory by delta[id] (negative = take off stock), never below 0.
 * Products with a blank Qty, or no longer listed, are left alone. Retries if another save lands first.
 */
export async function adjustStock(delta: Map<string, number>) {
  const store = shopStore();
  for (let attempt = 0; attempt < 5; attempt++) {
    const got = await store.getWithMetadata(PRODUCTS_KEY, { type: "json" });
    const catalog = got?.data as Catalog | null;
    if (!catalog || !Array.isArray(catalog.products)) return { changes: [] as StockChange[], skipped: [...delta.keys()], prevUpdatedAt: null, updatedAt: null };
    const changes: StockChange[] = [];
    const skipped: string[] = [];
    const byId = new Map(catalog.products.map((p) => [p.id, p]));
    for (const [id, d] of delta) {
      const p = byId.get(id);
      if (!p || p.qty === null || p.qty === undefined) { skipped.push(id); continue; }
      const before = p.qty;
      const after = Math.max(0, Math.min(1_000_000, before + d));
      p.qty = after;
      changes.push({ id, name: p.name, qty: Math.abs(after - before), before, after });
    }
    if (!changes.length) return { changes, skipped, prevUpdatedAt: catalog.updatedAt, updatedAt: catalog.updatedAt };
    const prevUpdatedAt = catalog.updatedAt;
    const next: Catalog = { updatedAt: new Date().toISOString(), products: catalog.products };
    const res = await store.setJSON(PRODUCTS_KEY, next, got?.etag ? { onlyIfMatch: got.etag } : {});
    if (res.modified !== false) return { changes, skipped, prevUpdatedAt, updatedAt: next.updatedAt };
  }
  throw new Error("The inventory is busy right now. Please try again.");
}
