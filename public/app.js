/* Titi Shop storefront.
 * Products come live from the Google Sheet "Personal Care Price List".
 * If the sheet can't be reached (not shared publicly, offline, etc.)
 * the copy in products.csv is used instead.
 */
(() => {
  "use strict";

  // ---- Settings -----------------------------------------------------------
  const SHEET_ID = "17m9mPplkIkty7akqtcIPOC9-Is3i0SplvB14iPGbSMk";
  const SHEET_GID = "1548354316";
  const SHEET_URLS = [
    `https://docs.google.com/spreadsheets/d/${SHEET_ID}/export?format=csv&gid=${SHEET_GID}`,
    `https://docs.google.com/spreadsheets/d/${SHEET_ID}/gviz/tq?tqx=out:csv&gid=${SHEET_GID}`,
  ];
  const FALLBACK_URL = "products.csv";
  const SHOP_PHONE = "+15205264710";
  const SHOP_EMAIL = "Titi.rdz1616@gmail.com";
  const CART_KEY = "titishop-cart-v1";
  // Google Apps Script web app that saves orders to the "Titi Shop Orders" sheet.
  // Paste the deployment URL (ends in /exec) here. Leave "" to turn it off.
  const ORDERS_URL = "";

  // Collections group categories together by keyword, so "Skincare", "Skin Care" and
  // "Face Lotion" all land in Skin care. The category is checked first, then the product
  // name. Order matters: the first group with a matching keyword wins.
  const GROUPS = {
    "Shaving": { title: "Shaving", words: ["shav", "razor", "blade", "aftershave"] },
    "Deodorant": { title: "Deodorant", words: ["deodor", "antiperspir"] },
    "Laundry": { title: "Laundry", words: ["laundry", "detergent", "softener", "fabric", "dryer", "bleach", "stain", "tide", "gain", "downy", "unstopables", "oxiclean", "all free", "purex", "snuggle"] },
    "Makeup": { title: "Makeup", words: ["makeup", "make up", "cosmetic", "lip", "mascara", "eyeliner", "foundation", "concealer", "blush", "nail"] },
    "Hair": { title: "Hair care", words: ["hair", "shampoo", "conditioner", "curl", "mousse", "hairspray", "styling"] },
    "Skin Care": { title: "Skin care", words: ["skin", "face", "facial", "lotion", "moistur", "serum", "cleanser", "sunscreen", "spf", "acne", "micellar", "cream"] },
    "Body Wash": { title: "Bath & body", words: ["body", "bath", "soap", "wash", "scrub", "shower", "hand", "perfume", "mist", "spray"] },
  };
  const norm = (t) => " " + String(t || "").toLowerCase().replace(/[^a-z0-9]+/g, " ").trim() + " ";
  const hasWord = (text, words) => words.some((w) => text.includes(" " + w));
  function groupOf(p) {
    if (p._group !== undefined) return p._group;
    const keys = Object.keys(GROUPS);
    const cat = norm(p.category), name = norm(p.name);
    p._group = keys.find((k) => hasWord(cat, GROUPS[k].words)) || keys.find((k) => hasWord(name, GROUPS[k].words)) || null;
    return p._group;
  }

  // ---- Look of each category tile ----------------------------------------
  const ICONS = {
    drop: '<path d="M12 3c3.5 4.5 6 8 6 11a6 6 0 0 1-12 0c0-3 2.5-6.5 6-11Z"/>',
    bottle: '<path d="M10 2h4v3l2 3v12a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2V8l2-3V2Z"/><path d="M8 12h8"/>',
    pump: '<path d="M9 2h5M12 2v4M8 8h8l1 2v10a2 2 0 0 1-2 2H9a2 2 0 0 1-2-2V10l1-2Z"/><path d="M14 2l3 1"/>',
    jar: '<rect x="5" y="9" width="14" height="12" rx="3"/><rect x="6" y="5" width="12" height="4" rx="1"/>',
    bar: '<rect x="3" y="8" width="18" height="10" rx="5"/><path d="M8 11c1.5 1 3 1 4.5 0"/>',
    razor: '<path d="M4 4h10v4H4z"/><path d="M9 8v13"/>',
    spray: '<rect x="7" y="8" width="10" height="14" rx="2"/><path d="M9 8V5h6v3M15 5h3M18 3v4"/>',
    lips: '<path d="M3 12c3-4 6-5 9-3 3-2 6-1 9 3-3 5-15 5-18 0Z"/><path d="M3 12h18"/>',
    basket: '<path d="M4 9h16l-2 11H6L4 9Z"/><path d="M8 9l4-6 4 6"/><circle cx="12" cy="14" r="2"/>',
    sparkle: '<path d="M12 3v4M12 17v4M3 12h4M17 12h4M6 6l2.5 2.5M15.5 15.5 18 18M6 18l2.5-2.5M15.5 8.5 18 6"/>',
    bag: '<path d="M6 7h12l-1 13H7L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/>',
  };
  const STYLES = {
    "Hand Soap": ["#ffe0ee", "#b0105a", "pump"],
    "Hair Styling": ["#f6dcf3", "#8e1c7c", "spray"],
    "Hair Treatment": ["#f3dcf7", "#7d1f93", "drop"],
    "Shampoo/Conditioner": ["#fbd5ea", "#a3125e", "bottle"],
    "Skin Care": ["#ffe4ef", "#c2125f", "sparkle"],
    "Lotion": ["#ffeaf2", "#a8325f", "jar"],
    "Body Care": ["#fde0ec", "#9c1d55", "jar"],
    "Bar Soap": ["#fff0f6", "#b0105a", "bar"],
    "Body Wash": ["#ffd9ea", "#a3125e", "bottle"],
    "Men's Body Wash": ["#2a1622", "#ff7fb6", "bottle"],
    "Shaving": ["#f9e1ea", "#8c1846", "razor"],
    "Deodorant": ["#fcd2e5", "#9b0c4b", "spray"],
    "Makeup": ["#ff9cc8", "#5c0630", "lips"],
    "Laundry": ["#efe0fb", "#6a2a96", "basket"],
  };
  const GROUP_STYLE = { "Skin Care": "Skin Care", Hair: "Hair Styling", "Body Wash": "Body Wash", Deodorant: "Deodorant", Shaving: "Shaving", Laundry: "Laundry", Makeup: "Makeup" };
  const styleOf = (p) => STYLES[p.category] || STYLES[GROUP_STYLE[groupOf(p)]] || ["#f1edf4", "#3d3446", "bag"];

  const BRANDS = ["Tree Hut", "Head & Shoulders", "Herbal Essences", "Old Spice", "Irish Spring", "Arm & Hammer",
    "Dove Men+Care", "Garnier Fructis", "SheaMoisture", "Palmer's", "Gain/Downy", "Bioré", "Gillette Venus"];
  const GENERIC = ["Disposable", "Deodorant", "Shave", "Scent"];
  const brandOf = (p) => {
    const b = BRANDS.find((x) => p.name.startsWith(x));
    if (b) return b;
    const first = p.name.split(/\s+/)[0];
    return GENERIC.includes(first) ? p.category : first;
  };

  // ---- Helpers ------------------------------------------------------------
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const money = (n) => "$" + (Math.round(n * 100) / 100).toFixed(2);
  const priceLabel = (n) => (Number.isInteger(n) ? "$" + n : money(n));
  const num = (v) => {
    const n = parseFloat(String(v ?? "").replace(/[^0-9.\-]/g, ""));
    return Number.isFinite(n) ? n : null;
  };
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
  const slug = (s) => s.toLowerCase().normalize("NFKD").replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "");
  const icon = (name) => `<svg viewBox="0 0 24 24">${ICONS[name] || ICONS.bag}</svg>`;

  function parseCSV(text) {
    const rows = [];
    let row = [], field = "", q = false;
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

  function rowsToProducts(rows) {
    const h = rows.findIndex((r) => (r[0] || "").trim().toLowerCase() === "product");
    if (h < 0) throw new Error("No header row");
    const head = rows[h].map((x) => x.trim().toLowerCase());
    const col = (...names) => head.findIndex((x) => names.includes(x));
    const iName = 0, iPrice = col("your price", "price"), iRetail = col("est. retail", "retail"),
      iCat = col("category"), iQty = col("qty", "quantity"), iImg = col("image", "image url", "photo");
    const seen = new Set();
    const out = [];
    rows.slice(h + 1).forEach((r, idx) => {
      const name = (r[iName] || "").trim();
      const price = num(r[iPrice]);
      if (!name || price === null || price <= 0) return;
      let id = slug(name);
      while (seen.has(id)) id += "-x";
      seen.add(id);
      const retail = iRetail >= 0 ? num(r[iRetail]) : null;
      const qtyRaw = iQty >= 0 ? (r[iQty] || "").trim() : "";
      const qty = qtyRaw === "" ? null : num(qtyRaw);
      out.push({
        id, name, price,
        retail: retail && retail > price ? retail : null,
        category: (r[iCat] || "Other").trim() || "Other",
        image: iImg >= 0 ? (r[iImg] || "").trim() : "",
        stock: qty === null ? null : Math.max(0, Math.floor(qty)),
        soldOut: qty !== null && qty <= 0,
        order: idx,
      });
    });
    if (!out.length) throw new Error("No products");
    return out;
  }

  async function fetchText(url, ms = 7000) {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), ms);
    try {
      const res = await fetch(url, { signal: ctrl.signal, cache: "no-store" });
      if (!res.ok) throw new Error(res.status);
      const text = await res.text();
      if (/^\s*</.test(text)) throw new Error("Not CSV (sheet may be private)");
      return text;
    } finally { clearTimeout(t); }
  }

  // Inventory published from the admin page (/admin). Returns null until something is published.
  async function loadPublished() {
    const ctrl = new AbortController();
    const t = setTimeout(() => ctrl.abort(), 7000);
    try {
      const res = await fetch("/api/products", { signal: ctrl.signal, cache: "no-store" });
      if (!res.ok) return null;
      const data = await res.json();
      if (!Array.isArray(data.products)) return null;
      return data.products.map((p, i) => ({
        id: p.id, name: p.name, price: Number(p.price),
        retail: p.retail && p.retail > p.price ? Number(p.retail) : null,
        category: p.category || "Other", image: p.image || "",
        stock: p.qty === null || p.qty === undefined ? null : Math.max(0, Math.floor(Number(p.qty))),
        soldOut: p.qty !== null && p.qty !== undefined && p.qty <= 0, order: i,
      })).filter((p) => p.name && Number.isFinite(p.price));
    } catch { return null; } finally { clearTimeout(t); }
  }

  async function loadProducts() {
    const published = await loadPublished();
    if (published) return { products: published, source: "admin" };
    for (const url of SHEET_URLS) {
      try { return { products: rowsToProducts(parseCSV(await fetchText(url))), source: "sheet" }; }
      catch (e) { console.info("Sheet source failed:", url, e.message); }
    }
    return { products: rowsToProducts(parseCSV(await fetchText(FALLBACK_URL))), source: "fallback" };
  }

  // ---- State --------------------------------------------------------------
  let products = [];
  let byId = new Map();
  const view = { filter: { type: "all", value: "All" }, query: "", sort: "featured" };
  let cart = loadCart();

  function loadCart() {
    try { return JSON.parse(localStorage.getItem(CART_KEY)) || {}; } catch { return {}; }
  }
  function saveCart() {
    try { localStorage.setItem(CART_KEY, JSON.stringify(cart)); } catch { /* private mode */ }
  }

  // ---- Rendering: products -----------------------------------------------
  function media(p, cls = "card-media") {
    const [bg, ink, ic] = styleOf(p);
    const save = p.retail ? Math.round((1 - p.price / p.retail) * 100) : 0;
    const badge = p.soldOut ? '<span class="badge soldout">Sold out</span>'
      : p.stock !== null && p.stock <= 3 ? `<span class="badge low">Only ${p.stock} left</span>`
      : save >= 5 ? `<span class="badge">Save ${save}%</span>` : "";
    const art = p.image
      ? `<img src="${esc(p.image)}" alt="${esc(p.name)}" loading="lazy">`
      : `<div class="tile-art">${icon(ic)}<span class="brand">${esc(brandOf(p))}</span></div>`;
    return `<div class="${cls}" style="--tile:${bg};--tile-ink:${ink}">${badge}${art}</div>`;
  }

  function priceHTML(p) {
    return `<div class="price"><span class="now ${p.retail ? "sale" : ""}">${priceLabel(p.price)}</span>${
      p.retail ? `<span class="was">${money(p.retail)}</span>` : ""}</div>`;
  }

  function matches(p) {
    const f = view.filter;
    if (f.type === "group" && groupOf(p) !== f.value) return false;
    if (f.type === "cat" && p.category !== f.value) return false;
    if (view.query) {
      const hay = (p.name + " " + p.category).toLowerCase();
      if (!view.query.split(/\s+/).every((w) => hay.includes(w))) return false;
    }
    return true;
  }

  function sorted(list) {
    const s = [...list];
    const savings = (p) => (p.retail ? 1 - p.price / p.retail : 0);
    switch (view.sort) {
      case "price-asc": return s.sort((a, b) => a.price - b.price);
      case "price-desc": return s.sort((a, b) => b.price - a.price);
      case "az": return s.sort((a, b) => a.name.localeCompare(b.name));
      case "savings": return s.sort((a, b) => savings(b) - savings(a));
      default: return s.sort((a, b) => a.soldOut - b.soldOut || a.order - b.order);
    }
  }

  function renderChips() {
    const counts = {};
    products.forEach((p) => (counts[p.category] = (counts[p.category] || 0) + 1));
    const cats = Object.keys(counts).sort();
    const f = view.filter;
    const chip = (label, type, value, n) =>
      `<button class="chip ${f.type === type && f.value === value ? "active" : ""}" data-type="${type}" data-value="${esc(value)}" role="tab">${esc(label)}<span class="n">${n}</span></button>`;
    $("#categoryChips").innerHTML = chip("All", "all", "All", products.length) +
      cats.map((c) => chip(c, "cat", c, counts[c])).join("");
  }

  function renderGrid() {
    const list = sorted(products.filter(matches));
    const f = view.filter;
    $("#shopTitle").textContent = view.query ? `Results for "${view.query}"`
      : f.type === "group" ? GROUPS[f.value].title : f.type === "cat" ? f.value : "All products";
    $("#resultCount").textContent = `${list.length} product${list.length === 1 ? "" : "s"}`;
    $("#productGrid").innerHTML = list.length ? list.map((p) => `
      <article class="card" data-id="${p.id}" tabindex="0" aria-label="${esc(p.name)}">
        <div style="position:relative">
          ${media(p)}
          ${p.soldOut ? "" : `<button class="quick-add" data-add="${p.id}">Add to cart</button>`}
        </div>
        <div class="card-info">
          <div class="card-cat">${esc(p.category)}</div>
          <div class="card-title">${esc(p.name)}</div>
          ${priceHTML(p)}
        </div>
      </article>`).join("")
      : `<div class="empty">No products match. <button class="chip" data-type="all" data-value="All">Show everything</button></div>`;
  }

  function renderSkeleton() {
    $("#productGrid").innerHTML = Array.from({ length: 8 }, () =>
      `<div class="card skeleton"><div class="card-media"></div><div class="line" style="width:40%"></div><div class="line"></div><div class="line" style="width:30%"></div></div>`).join("");
  }

  function setFilter(type, value, scroll) {
    view.filter = { type, value };
    view.query = "";
    $("#searchInput").value = "";
    renderChips();
    renderGrid();
    if (scroll) $("#shop").scrollIntoView({ behavior: "smooth" });
  }

  // ---- Product modal -----------------------------------------------------
  function openProduct(id) {
    const p = byId.get(id);
    if (!p) return;
    const saved = p.retail ? p.retail - p.price : 0;
    $("#productModalBody").innerHTML = `
      <div class="pm">
        ${media(p)}
        <div class="pm-info">
          <div class="card-cat">${esc(p.category)}</div>
          <h3>${esc(p.name)}</h3>
          ${priceHTML(p)}
          ${saved ? `<div class="save-note">You save ${money(saved)} vs. estimated retail</div>` : ""}
          <ul>
            <li>Brand-name product, new condition</li>
            <li>Local pickup. Pay with cash, card, Apple Pay, Zelle, PayPal or Venmo</li>
            <li>Questions? Text <a href="sms:${SHOP_PHONE}">(520) 526-4710</a></li>
          </ul>
          ${p.soldOut ? `<button class="btn btn-primary btn-block" disabled>Sold out</button>` : `
          ${p.stock !== null ? `<div class="stock-note" id="pmStock">${p.stock} in stock</div>` : ""}
          <div class="pm-actions">
            <div class="qty"><button data-pmq="-1" aria-label="Less">−</button><span id="pmQty">1</span><button data-pmq="1" aria-label="More">+</button></div>
            <button class="btn btn-primary" id="pmAdd">Add to cart · ${priceLabel(p.price)}</button>
          </div>`}
        </div>
      </div>`;
    let q = 1;
    const room = () => Math.max(0, maxFor(p) - (cart[p.id] || 0));
    const update = () => {
      if (p.soldOut) return;
      const left = room();
      $("#pmQty").textContent = q;
      $("#pmAdd").textContent = left ? `Add to cart · ${money(p.price * q)}` : "All in your cart";
      $("#pmAdd").disabled = !left;
      $('[data-pmq="1"]').disabled = q >= left;
      if ($("#pmStock") && cart[p.id]) $("#pmStock").textContent = `${p.stock} in stock · ${cart[p.id]} in your cart`;
    };
    $$("[data-pmq]").forEach((b) => b.addEventListener("click", () => { q = Math.max(1, Math.min(Math.max(1, room()), q + +b.dataset.pmq)); update(); }));
    update();
    $("#pmAdd")?.addEventListener("click", () => { addToCart(p.id, q); closeModal("#productModal"); openCart(); });
    openModal("#productModal");
  }

  // ---- Cart --------------------------------------------------------------
  function cartLines() {
    return Object.entries(cart)
      .map(([id, qty]) => ({ p: byId.get(id), qty }))
      .filter((l) => l.p && l.qty > 0);
  }
  function cartTotals() {
    const lines = cartLines();
    const subtotal = lines.reduce((s, l) => s + l.p.price * l.qty, 0);
    const savings = lines.reduce((s, l) => s + (l.p.retail ? (l.p.retail - l.p.price) * l.qty : 0), 0);
    const count = lines.reduce((s, l) => s + l.qty, 0);
    return { lines, subtotal, savings, count };
  }

  // Most of one item a customer can order: what's on hand (Qty in the admin), or 99 if not tracked.
  const maxFor = (p) => (p && p.stock !== null && p.stock !== undefined ? p.stock : 99);

  function addToCart(id, qty = 1) {
    const p = byId.get(id), max = maxFor(p), have = cart[id] || 0;
    if (have >= max) { toast(max ? `Sorry, only ${max} in stock, and they're all in your cart.` : "Sorry, that one is sold out."); return; }
    cart[id] = Math.min(max, have + qty);
    saveCart();
    renderCart();
    const c = $("#cartCount");
    c.classList.remove("bump"); void c.offsetWidth; c.classList.add("bump");
    toast(have + qty > max ? `Only ${max} in stock. Your cart has all ${max}.` : `Added to cart: ${p.name}`);
  }
  function setQty(id, qty) {
    const max = maxFor(byId.get(id));
    if (qty > max) toast(`Only ${max} in stock.`);
    if (qty <= 0 || max <= 0) delete cart[id]; else cart[id] = Math.min(max, qty);
    saveCart();
    renderCart();
  }

  // Bring the cart back within stock (stock may have changed since it was filled). Returns what changed.
  function clampCart() {
    const changed = [];
    for (const [id, q] of Object.entries(cart)) {
      const p = byId.get(id);
      if (!p) continue;
      const max = maxFor(p);
      if (q > max) {
        changed.push(max ? `${p.name} (only ${max} left)` : `${p.name} (sold out)`);
        if (max) cart[id] = max; else delete cart[id];
      }
    }
    if (changed.length) saveCart();
    return changed;
  }

  function renderCart() {
    const { lines, subtotal, savings, count } = cartTotals();
    $("#cartCount").textContent = count;
    $("#cartCount").style.display = count ? "grid" : "none";
    $("#cartFoot").style.display = lines.length ? "block" : "none";
    $("#cartItems").innerHTML = lines.length ? lines.map(({ p, qty }) => {
      const [bg, ink, ic] = styleOf(p);
      return `<div class="line-item">
        <div class="li-thumb" style="--tile:${bg};--tile-ink:${ink}">${p.image ? `<img src="${esc(p.image)}" alt="">` : icon(ic)}</div>
        <div>
          <p class="li-name">${esc(p.name)}</p>
          <div class="li-price">${priceLabel(p.price)} each</div>
          <div class="qty"><button data-q="${p.id}" data-d="-1" aria-label="Less">−</button><span>${qty}</span><button data-q="${p.id}" data-d="1" aria-label="More" ${qty >= maxFor(p) ? "disabled" : ""}>+</button></div>
          ${p.stock !== null && qty >= p.stock ? `<div class="li-stock">That's all we have</div>` : ""}
        </div>
        <div><div class="li-total">${money(p.price * qty)}</div><button class="remove" data-remove="${p.id}">Remove</button></div>
      </div>`;
    }).join("") : `<div class="cart-empty">${icon("bag")}<p>Your cart is empty.</p><button class="btn btn-ghost" data-close>Keep shopping</button></div>`;
    $("#cartSubtotal").textContent = money(subtotal);
    $("#cartSavings").textContent = money(savings);
    $("#cartSavingsRow").style.display = savings > 0 ? "flex" : "none";
  }

  // ---- Checkout ----------------------------------------------------------
  function orderText(lines, subtotal) {
    return lines.map((l) => `${l.qty} x ${l.p.name} @ ${money(l.p.price)} = ${money(l.p.price * l.qty)}`).join("\n") +
      `\nTotal: ${money(subtotal)}`;
  }

  function openCheckout() {
    if (products.length && clampCart().length) renderCart();
    const { lines, subtotal, savings } = cartTotals();
    if (!lines.length) return;
    $("#checkoutSummary").innerHTML = lines.map((l) =>
      `<div class="row"><span>${l.qty} × ${esc(l.p.name)}</span><span>${money(l.p.price * l.qty)}</span></div>`).join("") +
      (savings > 0 ? `<div class="row" style="color:var(--ok)"><span>You save</span><span>${money(savings)}</span></div>` : "") +
      `<div class="row total"><span>Total (pay at pickup)</span><span>${money(subtotal)}</span></div>`;
    $("#formError").hidden = true;
    closeCart();
    openModal("#checkoutModal");
  }

  async function submitOrder(e) {
    e.preventDefault();
    const form = e.target;
    const btn0 = $("#placeOrderBtn");
    btn0.disabled = true; btn0.textContent = "Checking stock…";
    const fresh = document.documentElement.dataset.source === "admin" ? await loadPublished() : null;
    btn0.disabled = false; btn0.textContent = "Send order";
    if (fresh) fresh.forEach((np) => { const op = byId.get(np.id); if (op) { op.stock = np.stock; op.soldOut = np.soldOut; } });
    const changed = clampCart();
    if (changed.length) {
      renderCart(); renderGrid(); openCheckout();
      const err = $("#formError");
      err.textContent = "Stock just changed, so we updated your cart: " + changed.join(", ") + ". Please check it and send again.";
      err.hidden = false;
      return;
    }
    const { lines, subtotal } = cartTotals();
    if (!lines.length) return;
    const orderNo = "T" + Date.now().toString(36).toUpperCase().slice(-6);
    const text = `Order ${orderNo}\n` + orderText(lines, subtotal);
    form.order.value = text;
    form.total.value = money(subtotal);
    const btn = $("#placeOrderBtn");
    btn.disabled = true; btn.textContent = "Sending…";

    const data = new FormData(form);
    const msg = `Hi Marlyn! I'd like to order (${data.get("name")}, ${data.get("phone")}):\n${text}`;
    // Save to the Google Sheet (best effort; the browser can't read the reply).
    const toSheet = ORDERS_URL ? fetch(ORDERS_URL, {
      method: "POST",
      mode: "no-cors",
      body: new URLSearchParams({
        orderNo, name: data.get("name") || "", phone: data.get("phone") || "",
        email: data.get("email") || "", fulfillment: data.get("fulfillment") || "",
        notes: data.get("notes") || "", total: money(subtotal), "bot-field": data.get("bot-field") || "",
        items: JSON.stringify(lines.map((l) => ({ name: l.p.name, category: l.p.category, qty: l.qty, price: l.p.price }))),
      }),
    }).then(() => true, () => false) : Promise.resolve(false);

    // Save to the admin's Orders tab (where "Mark completed" takes items off stock).
    const toAdmin = fetch("/api/orders", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        orderNo, name: data.get("name") || "", phone: data.get("phone") || "",
        email: data.get("email") || "", fulfillment: data.get("fulfillment") || "",
        notes: data.get("notes") || "", "bot-field": data.get("bot-field") || "",
        items: lines.map((l) => ({ id: l.p.id, name: l.p.name, qty: l.qty, price: l.p.price })),
      }),
    }).then((res) => res.ok, () => false);

    // Send to Netlify Forms (this also triggers the email notification).
    const toNetlify = fetch("/", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams(data).toString(),
    }).then((res) => res.ok, () => false);

    const [sheetOk, netlifyOk, adminOk] = await Promise.all([toSheet, toNetlify, toAdmin]);
    const sent = netlifyOk || sheetOk || adminOk;

    btn.disabled = false; btn.textContent = "Send order";
    const smsHref = `sms:${SHOP_PHONE}?&body=${encodeURIComponent(msg)}`;
    const mailHref = `mailto:${SHOP_EMAIL}?subject=${encodeURIComponent("Titi Shop order " + orderNo)}&body=${encodeURIComponent(msg)}`;

    if (sent) {
      cart = {}; saveCart(); renderCart();
      $("#checkoutBody").innerHTML = `<div class="success">
        <div class="check"><svg viewBox="0 0 24 24"><path d="m5 12 5 5 9-10"/></svg></div>
        <h3>Order sent!</h3>
        <p class="muted">Order <strong>${orderNo}</strong> · ${money(subtotal)}<br>Marlyn will text or call you soon to confirm and set a pickup time.</p>
        <div class="actions">
          <p class="muted small" style="margin:0">Want to pay now? Zelle, PayPal or Venmo, and include order ${orderNo} in the note:</p>
          <div class="pay-mini">
            <a class="btn btn-ghost" href="#pay" data-close>Zelle</a>
            <a class="btn btn-ghost" href="#pay" data-close>PayPal</a>
            <a class="btn btn-ghost" href="#pay" data-close>Venmo</a>
          </div>
          <a class="btn btn-ghost" href="${smsHref}">Also text the order to Marlyn</a>
          <button class="btn btn-primary" data-close>Continue shopping</button>
        </div></div>`;
    } else {
      $("#checkoutBody").innerHTML = `<div class="success">
        <h3>Almost done</h3>
        <p class="muted">We couldn't send the order from this page. Send it straight to Marlyn instead, it's already written for you:</p>
        <div class="actions">
          <a class="btn btn-accent" href="${smsHref}">Text order to (520) 526-4710</a>
          <a class="btn btn-ghost" href="${mailHref}">Email order</a>
        </div></div>`;
    }
  }

  // ---- Modals, drawer, toast ---------------------------------------------
  const anyOpen = () => $(".drawer.open, .modal.open, .main-nav.open");
  const lock = () => document.body.classList.toggle("locked", !!anyOpen());
  function openModal(sel) { $(sel).classList.add("open"); $(sel).setAttribute("aria-hidden", "false"); lock(); }
  function closeModal(sel) { $(sel).classList.remove("open"); $(sel).setAttribute("aria-hidden", "true"); lock(); }
  function openCart() { if (products.length) clampCart(); renderCart(); $("#cartDrawer").classList.add("open"); $("#cartDrawer").setAttribute("aria-hidden", "false"); $("#overlay").classList.add("show"); lock(); }
  function closeCart() { $("#cartDrawer").classList.remove("open"); $("#cartDrawer").setAttribute("aria-hidden", "true"); $("#overlay").classList.remove("show"); lock(); }
  function closeAll() {
    closeCart();
    $$(".modal.open").forEach((m) => closeModal("#" + m.id));
    $("#mainNav").classList.remove("open");
    lock();
  }
  const checkoutTemplate = $("#checkoutBody").innerHTML;
  function resetCheckout() {
    if (!$("#checkoutForm")) {
      $("#checkoutBody").innerHTML = checkoutTemplate;
      $("#checkoutForm").addEventListener("submit", submitOrder);
    }
  }

  let toastTimer;
  function toast(text) {
    const t = $("#toast");
    t.textContent = text;
    t.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => t.classList.remove("show"), 2200);
  }

  // ---- Events ------------------------------------------------------------
  function bind() {
    document.addEventListener("click", (e) => {
      const t = e.target.closest("button, a, article, .overlay, .modal");
      if (!t) return;
      if (t.dataset.copy) {
        navigator.clipboard?.writeText(t.dataset.copy).then(() => toast("Number copied"), () => toast(t.dataset.copy));
        return;
      }
      if (t.matches("[data-close]") || t.matches(".overlay") || (t.matches(".modal") && e.target === t)) {
        const inCheckout = t.closest("#checkoutModal") || e.target.id === "checkoutModal";
        closeAll();
        if (inCheckout) setTimeout(resetCheckout, 250);
        return;
      }
      if (t.dataset.add) { e.stopPropagation(); addToCart(t.dataset.add); return; }
      if (t.matches(".chip")) { setFilter(t.dataset.type, t.dataset.value); return; }
      if (t.dataset.collection) { setFilter("group", t.dataset.collection, true); return; }
      if (t.dataset.nav) {
        t.dataset.nav === "All" ? setFilter("all", "All") : setFilter("group", t.dataset.nav);
        $("#mainNav").classList.remove("open"); lock();
        return;
      }
      if (t.dataset.q) { setQty(t.dataset.q, (cart[t.dataset.q] || 0) + +t.dataset.d); return; }
      if (t.dataset.remove) { setQty(t.dataset.remove, 0); return; }
      if (t.matches("article.card")) { openProduct(t.dataset.id); return; }
    });
    $("#productGrid").addEventListener("keydown", (e) => {
      if (e.key === "Enter" && e.target.matches("article.card")) openProduct(e.target.dataset.id);
    });
    document.addEventListener("keydown", (e) => { if (e.key === "Escape") { closeAll(); setTimeout(resetCheckout, 250); } });
    $("#cartBtn").addEventListener("click", openCart);
    $("#checkoutBtn").addEventListener("click", openCheckout);
    $("#checkoutForm").addEventListener("submit", submitOrder);
    $("#menuBtn").addEventListener("click", () => { $("#mainNav").classList.toggle("open"); lock(); });
    $("#searchToggle").addEventListener("click", () => { $(".search").classList.toggle("show"); $("#searchInput").focus(); });
    $("#sortSelect").addEventListener("change", (e) => { view.sort = e.target.value; renderGrid(); });
    let st;
    $("#searchInput").addEventListener("input", (e) => {
      clearTimeout(st);
      st = setTimeout(() => {
        view.query = e.target.value.trim().toLowerCase();
        if (view.query) view.filter = { type: "all", value: "All" };
        renderChips(); renderGrid();
        if (view.query && window.scrollY < $("#shop").offsetTop - 200) $("#shop").scrollIntoView({ behavior: "smooth" });
      }, 180);
    });
  }

  // Hide collection buttons and menu links that would show no products.
  function showCollections() {
    const counts = {};
    products.forEach((p) => { const g = groupOf(p); if (g) counts[g] = (counts[g] || 0) + 1; });
    $$("[data-collection]").forEach((el) => { el.hidden = !counts[el.dataset.collection]; });
    $$("[data-nav]").forEach((el) => { if (el.dataset.nav !== "All") el.hidden = !counts[el.dataset.nav]; });
  }

  // ---- Start -------------------------------------------------------------
  async function init() {
    $("#year").textContent = new Date().getFullYear();
    const COLL_ICONS = { "Skin Care": "sparkle", Hair: "bottle", "Body Wash": "bar", Deodorant: "spray", Shaving: "razor", Laundry: "basket" };
    $$(".collection").forEach((b) => { b.querySelector(".c-swatch").innerHTML = icon(COLL_ICONS[b.dataset.collection]); });
    bind();
    renderSkeleton();
    renderCart();
    try {
      const { products: list, source } = await loadProducts();
      products = list;
      byId = new Map(products.map((p) => [p.id, p]));
      document.documentElement.dataset.source = source;
      const inStock = products.filter((p) => !p.soldOut).length;
      $("#heroCount").textContent = inStock;
      const min = Math.min(...products.map((p) => p.price));
      if (products.length) $("#heroMin").textContent = priceLabel(min);
      const maxSave = Math.max(0, ...products.filter((p) => p.retail).map((p) => Math.round((1 - p.price / p.retail) * 100)));
      if (maxSave) { $("#heroSave").textContent = maxSave + "%"; $("#annSave").textContent = maxSave + "%"; }
      showCollections();
      renderChips();
      renderGrid();
      const trimmed = clampCart();
      renderCart();
      if (trimmed.length) toast("We updated your cart to match what's in stock: " + trimmed.join(", "));
    } catch (err) {
      console.error(err);
      $("#resultCount").textContent = "";
      $("#productGrid").innerHTML = `<div class="empty">We couldn't load products right now. Please refresh, or text <a href="sms:${SHOP_PHONE}">(520) 526-4710</a> to order.</div>`;
    }
  }
  init();
})();
