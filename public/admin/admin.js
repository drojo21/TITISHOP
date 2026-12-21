/* Titi Shop admin: edit inventory, upload photos, import CSV / Google Sheet, publish. */
(() => {
  "use strict";

  const PW_KEY = "titishop-admin-pw";
  const DEFAULT_SHEET = "https://docs.google.com/spreadsheets/d/17m9mPplkIkty7akqtcIPOC9-Is3i0SplvB14iPGbSMk/edit#gid=1548354316";

  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const money = (n) => (n === null || n === undefined || n === "" ? "" : "$" + Number(n).toFixed(2));
  const slug = (s) => String(s).toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 100) || "item";
  const num = (v) => {
    if (v === null || v === undefined || String(v).trim() === "") return null;
    const n = parseFloat(String(v).replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(n) ? n : null;
  };

  // ---- State -------------------------------------------------------------
  let password = "";
  let products = [];        // working copy
  let saved = new Map();    // id -> JSON string of last published version
  let savedOrder = "";      // ids of last published version, joined
  let updatedAt = null;     // server version we are editing
  let hasPrevious = false;
  let pendingImport = null; // rows parsed from a file, waiting for "Apply"
  let photoTarget = null;   // product id whose photo is being chosen

  const sessionGet = (k) => { try { return sessionStorage.getItem(k) || ""; } catch { return ""; } };
  const sessionSet = (k, v) => { try { v ? sessionStorage.setItem(k, v) : sessionStorage.removeItem(k); } catch { /* ignore */ } };

  // ---- API ---------------------------------------------------------------
  async function api(path, opts = {}) {
    const res = await fetch(path, {
      ...opts,
      headers: { Authorization: "Bearer " + password, ...(opts.body && !(opts.body instanceof Blob) ? { "Content-Type": "application/json" } : {}), ...(opts.headers || {}) },
    });
    let data = null;
    try { data = await res.json(); } catch { /* not json */ }
    if (res.status === 401) { logout("Your password didn't work. Please log in again."); throw new Error("Wrong password."); }
    if (!res.ok) throw new Error((data && data.error) || `Something went wrong (${res.status}).`);
    return data;
  }

  // ---- CSV ---------------------------------------------------------------
  function parseCSV(text) {
    const rows = []; let row = [], field = "", q = false;
    text = text.replace(/^﻿/, "");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (q) {
        if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
        else if (c === '"') q = false;
        else field += c;
      } else if (c === '"') q = true;
      else if (c === ",") { row.push(field); field = ""; }
      else if (c === "\n") { row.push(field); rows.push(row); row = []; field = ""; }
      else if (c !== "\r") field += c;
    }
    if (field || row.length) { row.push(field); rows.push(row); }
    return rows;
  }

  /** Turns CSV rows into products. Returns { items, skipped, warnings }. */
  function rowsToItems(rows) {
    const names = ["product", "name", "product name", "item"];
    const h = rows.findIndex((r) => r.some((c) => names.includes(String(c).trim().toLowerCase())));
    if (h < 0) throw new Error('Couldn\'t find a header row with a "Product" column.');
    const head = rows[h].map((x) => String(x).trim().toLowerCase());
    const col = (...n) => head.findIndex((x) => n.includes(x));
    const c = {
      name: col(...names), price: col("your price", "price", "sale price"), retail: col("est. retail", "retail", "compare at", "compare at price", "msrp"),
      cat: col("category", "type"), qty: col("qty", "quantity", "stock", "inventory"), img: col("image", "image url", "photo", "picture"),
      vis: col("visible", "show", "active", "published"), id: col("id"),
    };
    if (c.price < 0) throw new Error('Couldn\'t find a "Your Price" or "Price" column.');
    const items = []; let skipped = 0; const warnings = [];
    rows.slice(h + 1).forEach((r, i) => {
      const name = String(r[c.name] ?? "").trim();
      if (!name) return;
      const price = num(r[c.price]);
      if (price === null || price < 0) { skipped++; if (warnings.length < 5) warnings.push(`Row ${h + i + 2}: "${name}" has no price, skipped.`); return; }
      const visRaw = c.vis >= 0 ? String(r[c.vis] ?? "").trim().toLowerCase() : "";
      let image = c.img >= 0 ? String(r[c.img] ?? "").trim() : "";
      if (image.startsWith(location.origin + "/img/")) image = image.slice(location.origin.length);
      items.push({
        id: c.id >= 0 && /^[a-z0-9-]{1,120}$/.test(String(r[c.id] ?? "").trim()) ? String(r[c.id]).trim() : "",
        name, price,
        retail: c.retail >= 0 ? num(r[c.retail]) : null,
        category: c.cat >= 0 ? String(r[c.cat] ?? "").trim() || "Other" : "Other",
        qty: c.qty >= 0 ? (num(r[c.qty]) === null ? null : Math.max(0, Math.floor(num(r[c.qty])))) : null,
        image: image && (image.startsWith("/img/") || image.startsWith("https://")) ? image : "",
        imageGiven: c.img >= 0 && !!image,
        visible: !["no", "n", "false", "0", "hidden", "hide"].includes(visRaw),
      });
    });
    if (!items.length) throw new Error("No products found in that file.");
    return { items, skipped, warnings };
  }

  function toCSV(list) {
    const q = (v) => { const s = String(v ?? ""); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s; };
    const lines = [["Product", "Your Price", "Est. Retail", "Category", "Qty", "Image", "Visible", "ID"].join(",")];
    list.forEach((p) => lines.push([p.name, p.price, p.retail ?? "", p.category, p.qty ?? "", p.image ? (p.image.startsWith("/") ? location.origin + p.image : p.image) : "", p.visible ? "yes" : "no", p.id].map(q).join(",")));
    return lines.join("\n");
  }

  // ---- Helpers on products -------------------------------------------------
  const clean = (p) => ({
    id: p.id, name: String(p.name).trim(), price: num(p.price), retail: num(p.retail), category: String(p.category || "").trim() || "Other",
    qty: num(p.qty) === null ? null : Math.max(0, Math.floor(num(p.qty))), image: p.image || "", visible: p.visible !== false,
  });
  const sig = (p) => JSON.stringify(clean(p));
  const isChanged = (p) => !saved.has(p.id) || saved.get(p.id) !== sig(p);

  function uniqueId(name) {
    const used = new Set(products.map((p) => p.id));
    let id = slug(name), base = id, n = 2;
    while (used.has(id)) id = `${base}-${n++}`;
    return id;
  }

  function dirtyInfo() {
    const ids = new Set(products.map((p) => p.id));
    const added = products.filter((p) => !saved.has(p.id)).length;
    const removed = [...saved.keys()].filter((id) => !ids.has(id)).length;
    const changed = products.filter((p) => saved.has(p.id) && saved.get(p.id) !== sig(p)).length;
    const reordered = !added && !removed && products.map((p) => p.id).join("|") !== savedOrder;
    return { added, removed, changed, reordered, any: added + removed + changed > 0 || reordered };
  }

  function markSaved(list, ts) {
    saved = new Map(list.map((p) => [p.id, sig(p)]));
    savedOrder = list.map((p) => p.id).join("|");
    updatedAt = ts;
  }

  // ---- Rendering ----------------------------------------------------------
  function renderAll() { renderStats(); renderFilters(); renderList(); renderSavebar(); }

  function renderStats() {
    const vis = products.filter((p) => p.visible);
    const sold = products.filter((p) => num(p.qty) === 0).length;
    const noPhoto = products.filter((p) => !p.image).length;
    const cats = new Set(products.map((p) => p.category)).size;
    $("#stats").innerHTML = [
      [products.length, "Products"], [vis.length, "On the shop"], [cats, "Categories"], [sold, "Sold out"], [noPhoto, "Without photo"],
    ].map(([n, l]) => `<div class="stat"><b>${n}</b><span>${l}</span></div>`).join("");
  }

  function renderFilters() {
    const cats = [...new Set(products.map((p) => p.category).filter(Boolean))].sort();
    const sel = $("#catFilter"), cur = sel.value;
    sel.innerHTML = `<option value="">All categories</option>` + cats.map((c) => `<option ${c === cur ? "selected" : ""}>${esc(c)}</option>`).join("");
    $("#catList").innerHTML = cats.map((c) => `<option value="${esc(c)}">`).join("");
  }

  function visibleRows() {
    const q = $("#search").value.trim().toLowerCase();
    const cat = $("#catFilter").value, show = $("#showFilter").value;
    return products.filter((p) => {
      if (q && !(p.name + " " + p.category).toLowerCase().includes(q)) return false;
      if (cat && p.category !== cat) return false;
      if (show === "visible" && !p.visible) return false;
      if (show === "hidden" && p.visible) return false;
      if (show === "soldout" && num(p.qty) !== 0) return false;
      if (show === "nophoto" && p.image) return false;
      if (show === "changed" && !isChanged(p)) return false;
      return true;
    });
  }

  function rowHTML(p) {
    const changed = isChanged(p), isNew = !saved.has(p.id);
    return `<div class="row ${isNew ? "new" : changed ? "changed" : ""} ${p.visible ? "" : "hidden-item"}" data-id="${esc(p.id)}">
      <div class="photo-cell">
        <button class="thumb ${p.image ? "has" : ""}" data-act="photo" title="${p.image ? "Change photo" : "Add photo"}" aria-label="${p.image ? "Change photo" : "Add photo"} for ${esc(p.name)}">
          ${p.image ? `<img src="${esc(p.image)}" alt="" loading="lazy">` : "+ Photo"}
        </button>
        ${p.image ? `<button class="unphoto" data-act="unphoto" title="Remove photo" aria-label="Remove photo">×</button>` : ""}
      </div>
      <div class="c-name"><span class="mlabel">Product</span><input type="text" class="name ${p.name.trim() ? "" : "bad"}" data-f="name" value="${esc(p.name)}" placeholder="Product name" aria-label="Product name"></div>
      <div class="c-cat"><span class="mlabel">Category</span><input type="text" data-f="category" value="${esc(p.category)}" list="catList" placeholder="Category" aria-label="Category"></div>
      <div class="c-price"><span class="mlabel">Price</span><input type="number" class="${num(p.price) === null ? "bad" : ""}" data-f="price" value="${p.price ?? ""}" min="0" step="0.01" inputmode="decimal" placeholder="$" aria-label="Your price"></div>
      <div class="c-retail"><span class="mlabel">Retail</span><input type="number" data-f="retail" value="${p.retail ?? ""}" min="0" step="0.01" inputmode="decimal" placeholder="—" aria-label="Estimated retail price"></div>
      <div class="c-qty"><span class="mlabel">Qty</span><input type="number" data-f="qty" value="${p.qty ?? ""}" min="0" step="1" inputmode="numeric" placeholder="∞" title="Leave blank if you don't track stock. 0 = sold out." aria-label="Quantity in stock"></div>
      <div class="c-show"><span class="mlabel">Show</span><label class="switch" title="Show on shop"><input type="checkbox" data-f="visible" ${p.visible ? "checked" : ""} aria-label="Show ${esc(p.name)} on the shop"><span></span></label></div>
      <div class="c-acts">
        <button class="act" data-act="up" title="Move up" aria-label="Move ${esc(p.name)} up">↑</button>
        <button class="act" data-act="down" title="Move down" aria-label="Move ${esc(p.name)} down">↓</button>
        <button class="act wide" data-act="below" title="Add a new product right below this one" aria-label="Add a product below ${esc(p.name)}">＋<span> Add below</span></button>
        <button class="act wide" data-act="copy" title="Copy this product (adds it right below)" aria-label="Copy ${esc(p.name)}">⧉<span> Copy</span></button>
        <button class="act del" data-act="delete" title="Delete product" aria-label="Delete ${esc(p.name)}">🗑</button>
      </div>
    </div>`;
  }

  function renderList() {
    const rows = visibleRows();
    $("#list").innerHTML = rows.map(rowHTML).join("");
    $("#empty").hidden = rows.length > 0;
  }

  function refreshRow(id) {
    const p = products.find((x) => x.id === id);
    const el = $(`.row[data-id="${CSS.escape(id)}"]`);
    if (!el || !p) return;
    const isNew = !saved.has(p.id);
    el.classList.toggle("new", isNew);
    el.classList.toggle("changed", !isNew && isChanged(p));
    el.classList.toggle("hidden-item", !p.visible);
  }

  function renderSavebar() {
    const d = dirtyInfo();
    $("#savebar").hidden = !d.any;
    const parts = [];
    if (d.added) parts.push(`${d.added} new`);
    if (d.changed) parts.push(`${d.changed} edited`);
    if (d.removed) parts.push(`${d.removed} deleted`);
    if (!parts.length && d.reordered) parts.push("order changed");
    $("#dirtyText").textContent = "Unsaved: " + parts.join(", ");
  }

  // ---- Edits ---------------------------------------------------------------
  function onInput(e) {
    const input = e.target.closest("[data-f]");
    if (!input) return;
    const row = input.closest(".row");
    const p = products.find((x) => x.id === row.dataset.id);
    if (!p) return;
    const f = input.dataset.f;
    if (f === "visible") p.visible = input.checked;
    else if (f === "name" || f === "category") p[f] = input.value;
    else p[f] = input.value === "" ? null : Number(input.value);
    if (f === "name") input.classList.toggle("bad", !input.value.trim());
    if (f === "price") input.classList.toggle("bad", num(input.value) === null);
    refreshRow(p.id);
    renderSavebar();
    if (f === "visible" || f === "qty" || f === "category") renderStats();
  }

  function onClick(e) {
    const btn = e.target.closest("[data-act]");
    if (!btn) return;
    const id = btn.closest(".row").dataset.id;
    const p = products.find((x) => x.id === id);
    if (!p) return;
    const act = btn.dataset.act;
    if (act === "photo") { photoTarget = id; $("#photoInput").value = ""; $("#photoInput").click(); }
    if (act === "unphoto") { p.image = ""; rerenderRow(id); renderStats(); renderSavebar(); }
    if (act === "up" || act === "down") moveRow(id, act === "up" ? -1 : 1);
    if (act === "below") insertAfter(id, blank(p.category), true);
    if (act === "copy") insertAfter(id, { ...p, id: uniqueId(p.name || "product"), name: p.name ? p.name + " (copy)" : "" }, true);
    if (act === "delete") {
      if (!confirm(`Delete "${p.name || "this product"}"? It's removed from the shop when you publish.`)) return;
      products = products.filter((x) => x.id !== id);
      renderAll();
    }
  }

  function rerenderRow(id) {
    const el = $(`.row[data-id="${CSS.escape(id)}"]`);
    const p = products.find((x) => x.id === id);
    if (el && p) el.outerHTML = rowHTML(p);
  }

  const blank = (category = "") => ({ id: uniqueId("new-product-" + Date.now().toString(36)), name: "", price: null, retail: null, category, qty: null, image: "", visible: true });

  // Top "Add product" button: if a category is picked in the filter, the new product goes
  // at the end of that category; otherwise at the top of the list.
  function addProduct() {
    const cat = $("#catFilter").value;
    const item = blank(cat);
    const lastOfCat = cat ? products.map((p) => p.category).lastIndexOf(cat) : -1;
    $("#search").value = ""; $("#showFilter").value = "";
    if (lastOfCat >= 0) products.splice(lastOfCat + 1, 0, item); else products.unshift(item);
    renderAll();
    focusRow(item.id, true);
  }

  function insertAfter(id, item, focusName) {
    const i = products.findIndex((p) => p.id === id);
    products.splice(i + 1, 0, item);
    // Make sure the new row is visible even if a search or filter is on.
    const shown = visibleRows();
    if (!shown.includes(item)) { $("#search").value = ""; $("#showFilter").value = ""; if ($("#catFilter").value !== item.category) $("#catFilter").value = ""; }
    renderAll();
    focusRow(item.id, focusName);
  }

  // Move a product one place up or down among the rows you can see.
  function moveRow(id, dir) {
    const shown = visibleRows();
    const pos = shown.findIndex((p) => p.id === id);
    const other = shown[pos + dir];
    if (!other) return;
    const item = products.splice(products.findIndex((p) => p.id === id), 1)[0];
    const j = products.findIndex((p) => p.id === other.id);
    products.splice(dir < 0 ? j : j + 1, 0, item);
    renderList(); renderSavebar();
    focusRow(id, false, dir < 0 ? "up" : "down");
  }

  function focusRow(id, focusName, keepBtn) {
    const row = $(`.row[data-id="${CSS.escape(id)}"]`);
    if (!row) return;
    row.classList.add("flash");
    setTimeout(() => row.classList.remove("flash"), 900);
    if (focusName) { const input = row.querySelector("input.name"); input.focus(); input.select(); }
    if (keepBtn) row.querySelector(`[data-act="${keepBtn}"]`)?.focus({ preventScroll: true });
    row.scrollIntoView({ block: "nearest", behavior: "smooth" });
  }

  // Put products of the same category next to each other (keeps their order inside each category).
  function groupByCategory() {
    closeMenu();
    const firstSeen = new Map();
    products.forEach((p, i) => { const k = (p.category || "").trim().toLowerCase(); if (!firstSeen.has(k)) firstSeen.set(k, i); });
    const key = (p) => firstSeen.get((p.category || "").trim().toLowerCase());
    products = products.map((p, i) => [p, i]).sort((a, b) => key(a[0]) - key(b[0]) || a[1] - b[1]).map(([p]) => p);
    renderList(); renderSavebar();
    toast("Grouped by category. Press Publish to save the new order.");
  }

  // ---- Photos ----------------------------------------------------------------
  async function shrink(file) {
    const max = 1200;
    let bmp;
    try { bmp = await createImageBitmap(file); }
    catch {
      bmp = await new Promise((ok, fail) => {
        const img = new Image();
        img.onload = () => ok(img); img.onerror = () => fail(new Error("That file isn't a photo this browser can open."));
        img.src = URL.createObjectURL(file);
      });
    }
    const w = bmp.width, h = bmp.height, scale = Math.min(1, max / Math.max(w, h));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(w * scale); canvas.height = Math.round(h * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bmp, 0, 0, canvas.width, canvas.height);
    const toBlob = (type, q) => new Promise((ok) => canvas.toBlob(ok, type, q));
    let blob = await toBlob("image/webp", 0.85);
    if (!blob || blob.type !== "image/webp") blob = await toBlob("image/jpeg", 0.85);
    if (!blob) throw new Error("Couldn't process that photo.");
    return blob;
  }

  async function onPhotoChosen() {
    const file = $("#photoInput").files[0];
    const id = photoTarget;
    if (!file || !id) return;
    const thumb = $(`.row[data-id="${CSS.escape(id)}"] .thumb`);
    thumb?.classList.add("busy");
    try {
      const blob = await shrink(file);
      const data = await api("/api/admin/upload", { method: "POST", body: blob, headers: { "Content-Type": blob.type } });
      const p = products.find((x) => x.id === id);
      if (p) { p.image = data.url; rerenderRow(id); renderStats(); renderSavebar(); }
      toast("Photo added. Click Publish to show it on the shop.");
    } catch (err) {
      thumb?.classList.remove("busy");
      toast(err.message, true);
    }
  }

  // ---- Import ----------------------------------------------------------------
  function openImport() {
    pendingImport = null;
    $("#preview").hidden = true; $("#importError").hidden = true;
    if (!$("#sheetUrl").value) $("#sheetUrl").value = DEFAULT_SHEET;
    $("#importModal").hidden = false; document.body.classList.add("locked");
  }
  function closeImport() { $("#importModal").hidden = true; document.body.classList.remove("locked"); }

  function showImportError(msg) { const el = $("#importError"); el.textContent = msg; el.hidden = false; $("#preview").hidden = true; }

  function previewImport(text, source) {
    $("#importError").hidden = true;
    let result;
    try { result = rowsToItems(parseCSV(text)); } catch (err) { showImportError(err.message); return; }
    pendingImport = result.items;
    const byName = new Map(products.map((p) => [p.name.trim().toLowerCase(), p]));
    const matches = result.items.filter((i) => byName.has(i.name.toLowerCase())).length;
    const cats = new Set(result.items.map((i) => i.category)).size;
    $("#previewSummary").innerHTML = `<b>${result.items.length} products</b> found in ${esc(source)} (${cats} categories).
      ${matches} match products you already have; ${result.items.length - matches} are new.
      ${result.skipped ? `<ul>${result.warnings.map((w) => `<li>${esc(w)}</li>`).join("")}${result.skipped > result.warnings.length ? `<li>…and ${result.skipped - result.warnings.length} more skipped.</li>` : ""}</ul>` : ""}`;
    $("#previewTable").innerHTML = `<table><thead><tr><th>Product</th><th>Price</th><th>Retail</th><th>Category</th><th>Qty</th><th>Photo</th></tr></thead><tbody>${
      result.items.slice(0, 200).map((i) => `<tr><td>${esc(i.name)}</td><td>${money(i.price)}</td><td>${money(i.retail)}</td><td>${esc(i.category)}</td><td>${i.qty ?? ""}</td><td>${i.image ? "✓" : ""}</td></tr>`).join("")
    }</tbody></table>`;
    $("#preview").hidden = false;
    $("#preview").scrollIntoView({ behavior: "smooth", block: "nearest" });
  }

  function applyImport() {
    if (!pendingImport) return;
    const mode = $('input[name="mode"]:checked').value;
    const byName = new Map(products.map((p) => [p.name.trim().toLowerCase(), p]));
    const byId = new Map(products.map((p) => [p.id, p]));
    const taken = new Set();
    const merged = pendingImport.map((i) => {
      const match = (i.id && byId.get(i.id)) || byName.get(i.name.toLowerCase());
      const id = match && !taken.has(match.id) ? match.id : null;
      const p = {
        id: id || "", name: i.name, price: i.price, retail: i.retail, category: i.category, qty: i.qty,
        image: i.imageGiven ? i.image : (match?.image || ""), visible: i.visible,
      };
      if (id) taken.add(id);
      return p;
    });
    if (mode === "replace") {
      products = [];
      merged.forEach((p) => { if (!p.id) p.id = uniqueId(p.name); products.push(p); });
    } else {
      merged.forEach((p) => {
        if (p.id) { const idx = products.findIndex((x) => x.id === p.id); products[idx] = p; }
        else { p.id = uniqueId(p.name); products.push(p); }
      });
    }
    closeImport();
    renderAll();
    toast(`Imported ${merged.length} products. Review, then click Publish.`);
  }

  async function loadSheet() {
    const url = $("#sheetUrl").value.trim();
    if (!url) return;
    const btn = $("#sheetLoadBtn");
    btn.disabled = true; btn.textContent = "Loading…";
    try {
      const data = await api("/api/admin/sheet", { method: "POST", body: JSON.stringify({ url }) });
      previewImport(data.csv, "the Google Sheet");
    } catch (err) { showImportError(err.message); }
    finally { btn.disabled = false; btn.textContent = "Load sheet"; }
  }

  function readCsvFile(file) {
    if (!file) return;
    if (file.size > 3_000_000) { showImportError("That file is too large."); return; }
    const r = new FileReader();
    r.onload = () => previewImport(String(r.result), file.name);
    r.onerror = () => showImportError("Couldn't read that file.");
    r.readAsText(file);
  }

  // ---- Publish -------------------------------------------------------------
  async function publish() {
    const bad = products.find((p) => !String(p.name).trim() || num(p.price) === null);
    if (bad) {
      $("#search").value = ""; $("#catFilter").value = ""; $("#showFilter").value = "";
      renderList();
      const el = $(`.row[data-id="${CSS.escape(bad.id)}"]`);
      el?.scrollIntoView({ block: "center", behavior: "smooth" });
      el?.querySelector(".bad")?.focus();
      toast("Every product needs a name and a price before publishing.", true);
      return;
    }
    const btn = $("#publishBtn");
    btn.disabled = true; btn.textContent = "Publishing…";
    try {
      const list = products.map(clean);
      const data = await api("/api/admin/products", { method: "PUT", body: JSON.stringify({ products: list, baseUpdatedAt: updatedAt }) });
      products = list;
      markSaved(products, data.updatedAt);
      hasPrevious = data.hasPrevious;
      $("#seedNotice").hidden = true;
      renderAll();
      toast(`Published! ${data.count} products are live on the shop.`);
    } catch (err) { toast(err.message, true); }
    finally { btn.disabled = false; btn.textContent = "Publish to shop"; }
  }

  async function restore() {
    closeMenu();
    if (!hasPrevious) { toast("There's no earlier publish to go back to.", true); return; }
    if (!confirm("Go back to the inventory from before your last publish? This replaces what's on the shop now.")) return;
    try {
      const data = await api("/api/admin/products?action=restore", { method: "POST" });
      products = data.products.map((p) => ({ ...p }));
      markSaved(products, data.updatedAt);
      hasPrevious = data.hasPrevious;
      renderAll();
      toast("Restored the previous inventory. It's live on the shop.");
    } catch (err) { toast(err.message, true); }
  }

  function discard() {
    if (!confirm("Throw away all unsaved changes?")) return;
    load();
  }

  function exportCsv() {
    closeMenu();
    const blob = new Blob([toCSV(products.map(clean))], { type: "text/csv" });
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `titi-shop-inventory-${new Date().toISOString().slice(0, 10)}.csv`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 2000);
  }

  // ---- Load / login ----------------------------------------------------------
  async function load() {
    const data = await api("/api/admin/products");
    hasPrevious = data.hasPrevious;
    if (data.products) {
      products = data.products.map((p) => ({ ...p }));
      markSaved(products, data.updatedAt);
      $("#seedNotice").hidden = true;
    } else {
      // Nothing published yet: start from the current price list file.
      markSaved([], null);
      try {
        const text = await (await fetch("/products.csv", { cache: "no-store" })).text();
        const { items } = rowsToItems(parseCSV(text));
        products = [];
        items.forEach((i) => products.push({ ...i, id: uniqueId(i.name) }));
      } catch { products = []; }
      $("#seedNotice").hidden = false;
    }
    renderAll();
  }

  async function login(e) {
    e?.preventDefault();
    const btn = $("#loginBtn"), err = $("#loginError");
    password = $("#password").value || password;
    if (!password) return;
    btn.disabled = true; err.hidden = true;
    try {
      const res = await fetch("/api/admin/products", { headers: { Authorization: "Bearer " + password } });
      if (res.status === 401) throw new Error("That password isn't right.");
      if (!res.ok) { let m = ""; try { m = (await res.json()).error; } catch { /* */ } throw new Error(m || "Couldn't reach the server. Try again."); }
      sessionSet(PW_KEY, password);
      $("#loginView").hidden = true; $("#appView").hidden = false;
      await load();
      loadOrders(false);
    } catch (ex) {
      password = ""; sessionSet(PW_KEY, "");
      $("#loginView").hidden = false; $("#appView").hidden = true;
      err.textContent = ex.message; err.hidden = false;
    } finally { btn.disabled = false; }
  }

  function logout(msg) {
    closeMenu();
    password = ""; sessionSet(PW_KEY, "");
    $("#appView").hidden = true; $("#savebar").hidden = true; $("#loginView").hidden = false;
    $("#password").value = "";
    if (typeof msg === "string") { $("#loginError").textContent = msg; $("#loginError").hidden = false; }
  }

  // ---- Orders --------------------------------------------------------------
  let orders = [];
  const STATUS = { new: "New", completed: "Completed", cancelled: "Cancelled" };
  const when = (iso) => { try { return new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }); } catch { return ""; } };
  const savedQty = (id) => { const s = saved.get(id); if (!s) return undefined; try { return JSON.parse(s).qty; } catch { return undefined; } };

  async function loadOrders(showErr) {
    try {
      const data = await api("/api/admin/orders");
      orders = data.orders || [];
      renderOrders();
    } catch (err) { if (showErr) toast(err.message, true); }
  }

  function stockNote(o, i) {
    if (o.status === "completed") {
      const c = (o.stock || []).find((x) => x.id === i.id);
      if (c) return `<span class="o-stock">Qty ${c.before} → <b>${c.after}</b></span>`;
      return `<span class="o-stock muted">Qty not tracked</span>`;
    }
    if (o.status !== "new") return "";
    const q = i.id ? savedQty(i.id) : undefined;
    if (q === undefined) return `<span class="o-stock muted">Not in inventory</span>`;
    if (q === null) return `<span class="o-stock muted">No limit</span>`;
    if (q < i.qty) return `<span class="o-stock warn">Only ${q} in stock</span>`;
    return `<span class="o-stock muted">${q} in stock</span>`;
  }

  function orderHTML(o) {
    const acts = o.status === "new"
      ? `<button class="btn btn-primary" data-oact="complete">✓ Mark completed</button><button class="btn btn-ghost" data-oact="cancel">Cancel order</button>`
      : o.status === "completed"
        ? `<button class="btn btn-ghost" data-oact="reopen">↶ Undo complete</button>`
        : `<button class="btn btn-ghost" data-oact="reopen">Reopen</button><button class="btn btn-ghost danger" data-oact="delete">Delete</button>`;
    return `<article class="order ${o.status}" data-key="${esc(o.key)}">
      <div class="o-head">
        <b class="o-no">#${esc(o.orderNo)}</b>
        <span class="pill ${o.status}">${STATUS[o.status] || esc(o.status)}</span>
        <span class="muted small">${esc(when(o.createdAt))}</span>
        <b class="o-total">${money(o.total)}</b>
      </div>
      <div class="o-who"><b>${esc(o.name)}</b> · <a href="tel:${esc(o.phone)}">${esc(o.phone)}</a>${o.email ? ` · <a href="mailto:${esc(o.email)}">${esc(o.email)}</a>` : ""}${o.fulfillment ? ` · ${esc(o.fulfillment)}` : ""}</div>
      ${o.notes ? `<div class="o-notes">“${esc(o.notes)}”</div>` : ""}
      <ul class="o-items">${o.items.map((i) => `<li><span>${i.qty} × ${esc(i.name)} <span class="muted">@ ${money(i.price)}</span></span>${stockNote(o, i)}</li>`).join("")}</ul>
      <div class="o-acts">${acts}</div>
    </article>`;
  }

  function renderOrders() {
    const n = orders.filter((o) => o.status === "new").length;
    $("#newOrders").textContent = n; $("#newOrders").hidden = !n;
    const f = $("#orderFilter").value;
    const list = orders.filter((o) => !f || o.status === f);
    $("#orderList").innerHTML = list.length ? list.map(orderHTML).join("")
      : `<p class="empty">${f === "new" ? "No new orders right now." : "No orders here yet."}</p>`;
  }

  /** Brings the products list in line with a stock change made on the server, without losing unsaved edits. */
  function applyStock(st) {
    if (!st || !st.changes.length) return [];
    const kept = [];
    st.changes.forEach((c) => {
      const p = products.find((x) => x.id === c.id);
      const s = saved.get(c.id);
      if (!p || !s) return;
      const untouched = clean(p).qty === savedQty(c.id);
      const obj = JSON.parse(s); obj.qty = c.qty; saved.set(c.id, JSON.stringify(obj));
      if (untouched) p.qty = c.qty; else kept.push(p.name);
    });
    if (updatedAt === st.prevUpdatedAt) updatedAt = st.updatedAt;
    renderAll();
    return kept;
  }

  async function orderAction(btn) {
    const card = btn.closest(".order"), key = card.dataset.key, action = btn.dataset.oact;
    const o = orders.find((x) => x.key === key);
    if (action === "cancel" && !confirm(`Cancel order #${o.orderNo}?`)) return;
    if (action === "delete" && !confirm(`Delete order #${o.orderNo} for good?`)) return;
    if (action === "reopen" && o.status === "completed" && !confirm(`Undo completing #${o.orderNo}? Its items go back into Qty.`)) return;
    $$("button", card).forEach((b) => (b.disabled = true));
    try {
      const data = await api("/api/admin/orders", { method: "POST", body: JSON.stringify({ key, action }) });
      if (data.deleted) orders = orders.filter((x) => x.key !== key);
      else orders = orders.map((x) => (x.key === key ? data.order : x));
      const kept = applyStock(data.stock);
      renderOrders();
      const moved = data.stock ? data.stock.changes.length : 0;
      const msg = {
        complete: moved ? `Order #${o.orderNo} completed. Qty now: ${(data.order.stock || []).map((c) => `${c.name} ${c.before} → ${c.after}`).join(", ")}.` : `Order #${o.orderNo} completed. Nothing to take off Qty (no limits set).`,
        reopen: moved ? `Order #${o.orderNo} reopened. Items are back in Qty.` : `Order #${o.orderNo} reopened.`,
        cancel: moved ? `Order #${o.orderNo} cancelled. Items are back in Qty.` : `Order #${o.orderNo} cancelled.`,
        delete: `Order #${o.orderNo} deleted.`,
      }[action];
      toast(kept.length ? `${msg} Note: you have unsaved Qty edits on ${kept.join(", ")}; publishing will use your numbers.` : msg, kept.length > 0);
    } catch (err) {
      toast(err.message, true);
      $$("button", card).forEach((b) => (b.disabled = false));
    }
  }

  function showView(v) {
    $$(".view-tab").forEach((t) => t.classList.toggle("active", t.dataset.view === v));
    $("#productsView").hidden = v !== "products";
    $("#ordersView").hidden = v !== "orders";
    $("#addBtn").hidden = $("#importBtn").hidden = v !== "products";
    if (v === "orders") { renderOrders(); loadOrders(true); }
  }

  // ---- Small UI bits ---------------------------------------------------------
  let toastTimer;
  function toast(text, isErr) {
    const t = $("#toast");
    t.textContent = text; t.classList.toggle("err", !!isErr); t.classList.add("show");
    clearTimeout(toastTimer); toastTimer = setTimeout(() => t.classList.remove("show"), isErr ? 5000 : 3000);
  }
  function closeMenu() { $("#moreMenu").hidden = true; $("#moreBtn").setAttribute("aria-expanded", "false"); }

  function bind() {
    $("#loginForm").addEventListener("submit", login);
    $("#list").addEventListener("input", onInput);
    $("#list").addEventListener("change", onInput);
    $("#list").addEventListener("click", onClick);
    $("#photoInput").addEventListener("change", onPhotoChosen);
    $("#addBtn").addEventListener("click", addProduct);
    $("#importBtn").addEventListener("click", openImport);
    $("#importBtn2").addEventListener("click", () => { closeMenu(); openImport(); });
    $("#publishBtn").addEventListener("click", publish);
    $("#discardBtn").addEventListener("click", discard);
    $("#exportBtn").addEventListener("click", exportCsv);
    $("#sortCatBtn").addEventListener("click", groupByCategory);
    $("#restoreBtn").addEventListener("click", restore);
    $$(".view-tab").forEach((t) => t.addEventListener("click", () => showView(t.dataset.view)));
    $("#orderFilter").addEventListener("change", renderOrders);
    $("#refreshOrders").addEventListener("click", () => loadOrders(true));
    $("#orderList").addEventListener("click", (e) => { const b = e.target.closest("[data-oact]"); if (b) orderAction(b); });
    $("#logoutBtn").addEventListener("click", () => {
      if (dirtyInfo().any && !confirm("You have unsaved changes. Log out anyway?")) return;
      logout();
    });
    $("#moreBtn").addEventListener("click", (e) => {
      e.stopPropagation();
      const open = $("#moreMenu").hidden;
      $("#moreMenu").hidden = !open; $("#moreBtn").setAttribute("aria-expanded", String(open));
    });
    document.addEventListener("click", (e) => { if (!e.target.closest(".menu")) closeMenu(); });
    ["#search", "#catFilter", "#showFilter"].forEach((s) => $(s).addEventListener("input", renderList));

    // Import dialog
    $$("[data-close]").forEach((b) => b.addEventListener("click", closeImport));
    $("#importModal").addEventListener("click", (e) => { if (e.target.id === "importModal") closeImport(); });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape" && !$("#importModal").hidden) closeImport(); });
    $$(".tab").forEach((t) => t.addEventListener("click", () => {
      $$(".tab").forEach((x) => x.classList.toggle("active", x === t));
      $$(".tab-panel").forEach((p) => (p.hidden = p.dataset.panel !== t.dataset.tab));
    }));
    $("#csvFile").addEventListener("change", (e) => readCsvFile(e.target.files[0]));
    const drop = $("#drop");
    ["dragenter", "dragover"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.add("over"); }));
    ["dragleave", "drop"].forEach((ev) => drop.addEventListener(ev, (e) => { e.preventDefault(); drop.classList.remove("over"); }));
    drop.addEventListener("drop", (e) => readCsvFile(e.dataTransfer.files[0]));
    $("#sheetLoadBtn").addEventListener("click", loadSheet);
    $("#applyImportBtn").addEventListener("click", applyImport);

    window.addEventListener("beforeunload", (e) => { if (password && dirtyInfo().any) { e.preventDefault(); e.returnValue = ""; } });
  }

  bind();
  // Stay logged in for this browser tab.
  password = sessionGet(PW_KEY);
  if (password) login();
})();
