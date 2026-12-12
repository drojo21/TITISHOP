// Fetches a Google Sheet as CSV for the admin's "Import from Google Sheet" (password required).
//   POST /api/admin/sheet  { url: "https://docs.google.com/spreadsheets/d/<id>/edit#gid=<gid>" } -> { csv }
import type { Config } from "@netlify/functions";
import { json, requireAdmin } from "../lib/shop.mts";

export default async (req: Request) => {
  const denied = requireAdmin(req);
  if (denied) return denied;

  let url = "";
  try { url = String((await req.json()).url || ""); } catch { return json({ error: "Bad request." }, 400); }

  let parsed: URL;
  try { parsed = new URL(url); } catch { return json({ error: "That doesn't look like a Google Sheets link." }, 400); }
  const m = parsed.pathname.match(/^\/spreadsheets\/d\/([a-zA-Z0-9_-]{20,})/);
  if (parsed.hostname !== "docs.google.com" || !m) {
    return json({ error: "Paste the link of a Google Sheet (docs.google.com/spreadsheets/...)." }, 400);
  }
  const gid = (parsed.hash.match(/gid=(\d+)/) || parsed.search.match(/gid=(\d+)/) || [])[1];
  const exportUrl = `https://docs.google.com/spreadsheets/d/${m[1]}/export?format=csv${gid ? `&gid=${gid}` : ""}`;

  let res: Response;
  try { res = await fetch(exportUrl, { redirect: "follow" }); }
  catch { return json({ error: "Couldn't reach Google Sheets. Try again in a minute." }, 502); }
  const text = await res.text();
  if (!res.ok || /^\s*</.test(text)) {
    return json({ error: 'Google wouldn\'t share that sheet. In Google Sheets click Share, set "Anyone with the link" to Viewer, then try again.' }, 400);
  }
  if (text.length > 2_000_000) return json({ error: "That sheet is too large to import." }, 413);
  return json({ csv: text });
};

export const config: Config = { path: "/api/admin/sheet", method: "POST" };
