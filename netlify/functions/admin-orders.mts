// Admin orders API (password required):
//   GET  /api/admin/orders                         -> newest orders first
//   POST /api/admin/orders { key, action }         -> action: complete | reopen | cancel | delete
// "complete" takes the items off Qty in the inventory; "reopen" and "cancel" put them back.
import type { Config } from "@netlify/functions";
import { adjustStock, isOrderKey, json, ordersStore, requireAdmin, type Order } from "../lib/shop.mts";

const MAX_LIST = 300;

export default async (req: Request) => {
  const denied = requireAdmin(req);
  if (denied) return denied;
  const store = ordersStore();

  if (req.method === "GET") {
    const { blobs } = await store.list();
    const keys = blobs.map((b) => b.key).filter(isOrderKey).sort().reverse().slice(0, MAX_LIST);
    const orders = (await Promise.all(keys.map((k) => store.get(k, { type: "json" }) as Promise<Order | null>))).filter(Boolean);
    return json({ orders });
  }

  let body: { key?: string; action?: string };
  try { body = await req.json(); } catch { return json({ error: "Bad request." }, 400); }
  const key = String(body.key ?? "");
  if (!isOrderKey(key)) return json({ error: "Unknown order." }, 400);
  const got = await store.getWithMetadata(key, { type: "json" });
  const order = got?.data as Order | null;
  if (!order) return json({ error: "That order no longer exists." }, 404);
  const action = body.action;

  if (action === "delete") {
    if (order.status !== "cancelled") return json({ error: "Cancel the order before deleting it." }, 400);
    await store.delete(key);
    return json({ ok: true, deleted: key });
  }

  let stock = null;
  if (action === "complete") {
    if (order.status === "completed") return json({ error: "This order is already completed." }, 409);
    const delta = new Map<string, number>();
    order.items.forEach((i) => { if (i.id) delta.set(i.id, (delta.get(i.id) || 0) - i.qty); });
    stock = await adjustStock(delta);
    order.status = "completed";
    order.completedAt = new Date().toISOString();
    order.stock = stock.changes;
    order.untracked = order.items.filter((i) => !i.id || stock!.skipped.includes(i.id)).map((i) => i.name);
  } else if (action === "reopen" || action === "cancel") {
    if (action === "reopen" && order.status === "new") return json({ error: "This order is already open." }, 409);
    if (action === "cancel" && order.status === "cancelled") return json({ error: "This order is already cancelled." }, 409);
    if (order.status === "completed" && order.stock?.length) {
      const delta = new Map<string, number>();
      order.stock.forEach((c) => delta.set(c.id, (delta.get(c.id) || 0) + c.qty));
      stock = await adjustStock(delta);
    }
    order.status = action === "reopen" ? "new" : "cancelled";
    order.completedAt = null;
    order.stock = [];
    order.untracked = [];
  } else {
    return json({ error: "Unknown action." }, 400);
  }

  const res = await store.setJSON(key, order, got?.etag ? { onlyIfMatch: got.etag } : {});
  if (res.modified === false && stock?.changes.length) {
    // Someone else changed this order at the same moment: undo our stock change so nothing is counted twice.
    const back = new Map(stock.changes.map((c) => [c.id, action === "complete" ? c.qty : -c.qty]));
    await adjustStock(back);
    return json({ error: "This order was just changed somewhere else. Refresh and try again." }, 409);
  }
  return json({
    ok: true, order,
    stock: stock ? { changes: stock.changes.map((c) => ({ id: c.id, qty: c.after })), prevUpdatedAt: stock.prevUpdatedAt, updatedAt: stock.updatedAt } : null,
  });
};

export const config: Config = { path: "/api/admin/orders", method: ["GET", "POST"] };
