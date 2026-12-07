# Titi Shop

An online storefront for Marlyn Rodriguez ("Titi", Instagram @titi.rdz16): personal care and laundry deals, hosted on Netlify. Styled after the Titi Instagram brand: hot pink and black, comic "Mega Sale" lettering, neon signs.

## How products work

Products load **live from the Google Sheet "Personal Care Price List"**, so editing the sheet updates the shop. Change a price, add a row, or set a category, and the change shows on the site after a refresh.

For this to work, the sheet must be shared as **Anyone with the link → Viewer** (Share button in Google Sheets).
If the sheet can't be read, the site uses the copy in `products.csv` instead.

Sheet columns the site uses (header row must start with `Product`):

| Column | Used for |
|---|---|
| Product | Product name |
| Your Price | Price charged |
| Est. Retail | Crossed-out "compare at" price and the "Save X%" badge (optional) |
| Category | Filters and collections |
| Qty | Leave blank = available. Enter `0` = shows **Sold out** |
| Image *(optional, add this column)* | Paste a photo URL to replace the icon tile |

## Orders

Checkout sends the order through **Netlify Forms** (form name `order`). No card is collected online; the customer pays at pickup.
To get an email for each order, in Netlify go to **Forms → Form notifications → Add notification → Email** and enter 143marlyn@gmail.com.
If sending fails, the customer is offered a pre-written text message to (520) 526-4710, or an email.

## Files

- `index.html`: page layout
- `styles.css`: design
- `app.js`: loads products, handles the cart and checkout
- `products.csv`: backup copy of the price list
- `netlify.toml`: Netlify settings (no build step)
