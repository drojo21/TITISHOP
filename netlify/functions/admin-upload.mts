// Product photo upload (password required).
//   POST   /api/admin/upload   body = image bytes, Content-Type image/jpeg|png|webp|gif -> { url }
//   DELETE /api/admin/upload?key=<key>
import type { Config } from "@netlify/functions";
import { randomBytes } from "node:crypto";
import { json, requireAdmin, imageStore, isImageKey } from "../lib/shop.mts";

const TYPES: Record<string, string> = { "image/jpeg": "jpg", "image/png": "png", "image/webp": "webp", "image/gif": "gif" };
const MAX_BYTES = 4 * 1024 * 1024;

export default async (req: Request) => {
  const denied = requireAdmin(req);
  if (denied) return denied;

  if (req.method === "DELETE") {
    const key = new URL(req.url).searchParams.get("key") || "";
    if (!isImageKey(key)) return json({ error: "Bad photo key." }, 400);
    await imageStore().delete(key);
    return json({ ok: true });
  }

  if (req.method === "POST") {
    const type = (req.headers.get("content-type") || "").split(";")[0].trim().toLowerCase();
    const ext = TYPES[type];
    if (!ext) return json({ error: "Please upload a JPG, PNG, WebP or GIF photo." }, 415);
    const data = await req.arrayBuffer();
    if (!data.byteLength) return json({ error: "The photo is empty." }, 400);
    if (data.byteLength > MAX_BYTES) return json({ error: "That photo is too large (max 4 MB)." }, 413);
    const key = `${Date.now().toString(36)}-${randomBytes(6).toString("hex")}.${ext}`;
    await imageStore().set(key, data, { metadata: { contentType: type } });
    return json({ ok: true, key, url: `/img/${key}` });
  }

  return json({ error: "Not allowed." }, 405);
};

export const config: Config = { path: "/api/admin/upload", method: ["POST", "DELETE"] };
