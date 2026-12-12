// Serves uploaded product photos: GET /img/<key>
import type { Config, Context } from "@netlify/functions";
import { imageStore, isImageKey } from "../lib/shop.mts";

export default async (_req: Request, context: Context) => {
  const key = context.params.key || "";
  if (!isImageKey(key)) return new Response("Not found", { status: 404 });
  const entry = await imageStore().getWithMetadata(key, { type: "arrayBuffer" });
  if (!entry) return new Response("Not found", { status: 404 });
  const type = String((entry.metadata as { contentType?: string }).contentType || "application/octet-stream");
  return new Response(entry.data as ArrayBuffer, {
    headers: {
      "content-type": type,
      // Keys are unique per upload, so the photo never changes.
      "cache-control": "public, max-age=31536000, immutable",
      "x-content-type-options": "nosniff",
    },
  });
};

export const config: Config = { path: "/img/:key", method: "GET" };
