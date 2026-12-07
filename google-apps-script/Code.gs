/**
 * Titi Shop: receives website orders and saves them to the "Titi Shop Orders" sheet.
 *
 * Setup (one time):
 *  1. Open the "Titi Shop Orders" spreadsheet > Extensions > Apps Script.
 *  2. Replace everything in Code.gs with this file and click Save.
 *  3. Deploy > New deployment > type "Web app"
 *       Execute as: Me        Who has access: Anyone
 *     Click Deploy, allow access, and copy the Web app URL (ends in /exec).
 *  4. Put that URL in ORDERS_URL at the top of app.js on the website.
 *
 * After editing this script later: Deploy > Manage deployments > edit (pencil)
 * > Version: New version > Deploy. The URL stays the same.
 */

const SPREADSHEET_ID = '1e-YsIIpTghMUpA9bKWvX8Rky0Dx9zIcIu7X-3TwWDqE';
const ORDERS_TAB = 'Orders';
const ITEMS_TAB = 'Order Items';

// Optional: also email each new order. Leave '' to rely on Netlify's email.
const NOTIFY_EMAIL = '';

function doPost(e) {
  const lock = LockService.getScriptLock();
  lock.waitLock(20000);
  try {
    const p = (e && e.parameter) || {};
    if (p['bot-field']) return reply_({ ok: true }); // spam honeypot

    const orderNo = clean_(p.orderNo, 20);
    const name = clean_(p.name, 100);
    const phone = clean_(p.phone, 30);
    if (!orderNo || !name || !phone) return reply_({ ok: false, error: 'missing fields' });

    const ss = SpreadsheetApp.openById(SPREADSHEET_ID);
    const orders = ss.getSheetByName(ORDERS_TAB);
    const itemsSheet = ss.getSheetByName(ITEMS_TAB);

    // Ignore the same order sent twice.
    const dupe = orders.getRange('B:B').createTextFinder(orderNo).matchEntireCell(true).findNext();
    if (dupe) return reply_({ ok: true, duplicate: true });

    let items = [];
    try { items = JSON.parse(p.items || '[]'); } catch (err) { items = []; }
    items = items.slice(0, 100).map(function (i) {
      return {
        name: clean_(i.name, 200),
        category: clean_(i.category, 60),
        qty: Math.max(0, Math.min(999, Number(i.qty) || 0)),
        price: Math.max(0, Number(i.price) || 0),
      };
    }).filter(function (i) { return i.name && i.qty > 0; });

    const now = new Date();
    const itemText = items.map(function (i) { return i.qty + ' x ' + i.name + ' ($' + i.price.toFixed(2) + ')'; }).join('\n');
    const count = items.reduce(function (s, i) { return s + i.qty; }, 0);
    const total = items.length
      ? items.reduce(function (s, i) { return s + i.qty * i.price; }, 0)
      : Number(String(p.total || '').replace(/[^0-9.]/g, '')) || 0;

    orders.appendRow([
      now, orderNo, 'New', name, phone, clean_(p.email, 120), clean_(p.fulfillment, 40),
      itemText, count, total, false, '', clean_(p.notes, 1000), '',
    ]);
    const row = orders.getLastRow();
    orders.getRange(row, 11).insertCheckboxes();

    if (items.length) {
      const rows = items.map(function (i) {
        return [now, orderNo, name, i.name, i.category, i.qty, i.price, i.qty * i.price];
      });
      itemsSheet.getRange(itemsSheet.getLastRow() + 1, 1, rows.length, rows[0].length).setValues(rows);
    }

    if (NOTIFY_EMAIL) {
      MailApp.sendEmail(NOTIFY_EMAIL, 'New Titi Shop order ' + orderNo + ' ($' + total.toFixed(2) + ')',
        name + '\n' + phone + '\n' + (p.email || '') + '\n' + (p.fulfillment || '') + '\n\n' +
        itemText + '\n\nTotal: $' + total.toFixed(2) + (p.notes ? '\n\nNotes: ' + p.notes : ''));
    }

    return reply_({ ok: true, row: row });
  } catch (err) {
    console.error(err);
    return reply_({ ok: false, error: String(err) });
  } finally {
    lock.releaseLock();
  }
}

// Open the web app URL in a browser to check that it's running.
function doGet() {
  return reply_({ ok: true, message: 'Titi Shop order receiver is running.' });
}

// Run this once from the editor (select it, click Run) to check the setup.
function testOrder() {
  const res = doPost({ parameter: {
    orderNo: 'TEST' + Date.now().toString(36).slice(-4).toUpperCase(),
    name: 'Test Customer', phone: '(520) 555-0123', email: '', fulfillment: 'Local pickup',
    notes: 'Test order from the script editor. Delete this row.',
    items: JSON.stringify([{ name: 'Dove Body Scrub', category: 'Body Care', qty: 2, price: 6 }]),
  } });
  console.log(res.getContent());
}

// Text only; stops values like "=..." from running as formulas in the sheet.
function clean_(v, max) {
  let s = String(v == null ? '' : v).trim().slice(0, max || 500);
  if (/^[=+\-@]/.test(s)) s = "'" + s;
  return s;
}

function reply_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}
