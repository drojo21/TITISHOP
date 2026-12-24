# Titi Shop

An online storefront for Marlyn Rodriguez ("Titi", Instagram @titi.rdz16): personal care and laundry deals, hosted on Netlify. Styled after the Titi Instagram brand: hot pink and black, comic "Mega Sale" lettering, neon signs.

## Admin page: managing products

Go to **https://titishop-rdz.netlify.app/admin/** and log in with the admin password. The password is stored as the `ADMIN_PASSWORD` environment variable in Netlify (Project configuration → Environment variables). To change it, edit that variable and redeploy.

On the admin page you can:

- **Add, edit, hide or delete products**: name, category, price, retail price, quantity (`0` = sold out), and a Show switch.
- **Add or change photos**: tap the photo square. Photos are shrunk in the browser and stored on Netlify.
- **Import a full inventory** from a CSV file or a Google Sheet link (the sheet must be shared as *Anyone with the link → Viewer*). You see a preview first. Then choose:
  - **Update & add**: matches products by name and keeps existing photos.
  - **Replace everything**: the file becomes the whole shop.
- **Publish to shop**: nothing changes on the site until you publish. **Undo last publish** (in the ⋯ menu) brings back the previous list.
- **Download CSV**: a backup of the current list.

Import columns (the header row must include `Product` or `Name`): `Product`, `Your Price` (or `Price`), `Est. Retail`, `Category`, `Qty`, `Image` (photo URL), `Show` (yes/no).

### Where the shop gets products

1. The list published from the admin page (stored in Netlify Blobs). Once something is published, this always wins.
2. If nothing has been published yet, the Google Sheet "Personal Care Price List", loaded live.
3. If that also fails, `public/products.csv`.

## Orders

Every order is also saved on the site (Netlify Blobs store `orders`) and listed in the admin's **Orders** tab.
**✓ Mark completed** takes the order's items off each product's Qty (products with a blank Qty are left alone);
**↶ Undo complete** or **Cancel** puts them back. New orders don't hold stock, so Qty only drops once an order is completed.
Cancelled orders can be deleted. APIs: `POST /api/orders` (public, used by the shop), `GET/POST /api/admin/orders` (password).


Checkout sends the order through **Netlify Forms** (form name `order`). No card is collected online; the customer pays at pickup.
To get an email for each order, in Netlify go to **Forms → Form notifications → Add notification → Email** and enter Titi.rdz1616@gmail.com.
If sending fails, the customer is offered a pre-written text message to (520) 526-4710, or an email.

## Files

- `public/`: the website (`index.html`, `styles.css`, `app.js`, `products.csv`, `assets/`)
- `public/admin/`: the admin page
- `netlify/functions/`: server code for the admin page (products, photo uploads, sheet import)
- `netlify/lib/shop.mts`: shared code (password check, product validation)
- `netlify.toml`: Netlify settings

## Orders spreadsheet (Google Sheets + Apps Script)

Orders are also saved to the Google Sheet **Titi Shop Orders**
(https://docs.google.com/spreadsheets/d/1e-YsIIpTghMUpA9bKWvX8Rky0Dx9zIcIu7X-3TwWDqE/edit):

- **Orders** tab: one row per order, with Status, Paid and Payment Method columns to fill in.
- **Order Items** tab: one row per product ordered, for tracking what sells.

The receiver is `google-apps-script/Code.gs`. Setup steps are at the top of that file.
Its web app URL goes in `ORDERS_URL` at the top of `app.js`.
