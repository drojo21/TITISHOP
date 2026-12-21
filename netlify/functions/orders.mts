// Public: the shop saves each order here so it shows up in the admin's Orders tab.
//   POST /api/orders  { orderNo, name, phone, email, fulfillment, notes, items: [{ id, name, qty, price }] }
import type { Config } from "@netlify/functions";
import { json, ordersStore, readCatalog, type Order, type OrderItem } from "../lib/shop.mts";

const str = (v: unknown, max: number) => String(v ?? "").trim().slice(0, max);

export default async (req: Request) => {
  if (Number(req.headers.get("content-length") || 0) > 30_000) return json({ error: "Order is too large." }, 413);
  let body: Record<string, unknown>;
  try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }
  if (str(body["bot-field"], 200)) return json({ ok: true }); // spam bot: pretend it worked

  const name = str(body.name, 120), phone = str(body.phone, 40);
  if (!name || !phone) return json({ error: "Name and phone are required." }, 400);
  if (!Array.isArray(body.items) || !body.items.length || body.items.length > 100) return json({ error: "The order has no items." }, 400);

  // Use the shop's own names and prices when the item is in the published inventory.
  const catalog = await readCatalog();
  const byId = new Map((catalog?.products ?? []).map((p) => [p.id, p]));
  const items: OrderItem[] = [];
  for (const raw of body.items as Record<string, unknown>[]) {
    const id = /^[a-z0-9-]{1,120}$/.test(String(raw?.id ?? "")) ? String(raw.id) : "";
    const qty = Math.floor(Number(raw?.qty));
    if (!Number.isFinite(qty) || qty < 1 || qty > 999) return json({ error: "An item has a bad quantity." }, 400);
    const p = id ? byId.get(id) : undefined;
    const price = p ? p.price : Number(raw?.price);
    const itemName = p ? p.name : str(raw?.name, 200);
    if (!itemName || !Number.isFinite(price) || price < 0 || price > 100000) return json({ error: "An item is not valid." }, 400);
    items.push({ id, name: itemName, qty, price });
  }

  const orderNo = /^T[A-Z0-9]{1,11}$/.test(String(body.orderNo ?? "")) ? String(body.orderNo) : "T" + Date.now().toString(36).toUpperCase().slice(-6);
  const key = `${Date.now()}-${orderNo}`;
  const order: Order = {
    key, orderNo, createdAt: new Date().toISOString(), status: "new",
    name, phone, email: str(body.email, 200), fulfillment: str(body.fulfillment, 60), notes: str(body.notes, 1000),
    items, total: Math.round(items.reduce((s, i) => s + i.price * i.qty, 0) * 100) / 100,
  };
  await ordersStore().setJSON(key, order);
  return json({ ok: true, orderNo });
};

export const config: Config = { path: "/api/orders", method: "POST" };
