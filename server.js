const express = require('express'), rateLimit = require('express-rate-limit'), fs = require('fs'), crypto = require('crypto'), path = require('path'), mailer = require('nodemailer');
const need = k => { if (!process.env[k]) throw new Error('Missing setting: ' + k); return process.env[k]; };
const CFG = { base: need('BKASH_BASE_URL'), user: need('BKASH_USERNAME'), pass: need('BKASH_PASSWORD'), key: need('BKASH_APP_KEY'), secret: need('BKASH_APP_SECRET'), site: need('SITE_URL').replace(/\/$/, '') };
const DB = process.env.ORDERS_FILE || path.join(__dirname, 'orders.json');
const orders = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : {};
const persist = () => { fs.writeFileSync(DB + '.tmp', JSON.stringify(orders, null, 1), { mode: 0o600 }); fs.renameSync(DB + '.tmp', DB); };

async function call(url, headers, body) {
  const r = await fetch(CFG.base + url, { method: 'POST', headers: { 'Content-Type': 'application/json', Accept: 'application/json', ...headers }, body: JSON.stringify(body), signal: AbortSignal.timeout(30000) });
  if (!r.ok) throw new Error('bKash HTTP ' + r.status);
  return r.json();
}
let token = null, tokenUntil = 0, granting = null;
async function auth() {
  if (Date.now() >= tokenUntil) {
    granting ||= call('/checkout/token/grant', { username: CFG.user, password: CFG.pass }, { app_key: CFG.key, app_secret: CFG.secret })
      .then(d => { if (!d.id_token) throw new Error('Token refused'); token = d.id_token; tokenUntil = Date.now() + 50 * 60000; })
      .finally(() => { granting = null; });
    await granting;
  }
  return { Authorization: token, 'X-APP-Key': CFG.key };
}

const mail = process.env.SMTP_HOST === 'test' ? mailer.createTransport({ jsonTransport: true })
  : mailer.createTransport({ host: need('SMTP_HOST'), port: 465, secure: true, auth: { user: need('SMTP_USER'), pass: need('SMTP_PASS') } });
const esc = v => String(v).replace(/[&<>"']/g, c => '&#' + c.charCodeAt(0) + ';');
async function invoice(id) {
  const o = orders[id];
  if (o.emailed || !['paid', 'cod'].includes(o.status)) return;
  o.emailed = 'sending';
  const rows = o.lines.map(l => `<tr><td>${esc(l.name)} ${esc(l.option)}</td><td>${l.qty}</td><td>${l.price * l.qty} BDT</td></tr>`).join('');
  try {
    await mail.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to: o.email, bcc: process.env.SHOP_EMAIL, subject: `ELEN invoice ${id}`,
      html: `<h1>ELEN</h1><p>Invoice ${id}<br>${o.created.slice(0, 10)}</p><p>${esc(o.name)}<br>${esc(o.address)}<br>${esc(o.phone)}</p><table cellpadding="6" border="1" style="border-collapse:collapse"><tr><th>Item</th><th>Qty</th><th>Amount</th></tr>${rows}</table><h2>Total ${o.amount} BDT</h2><p>${o.status === 'paid' ? 'Paid with bKash, transaction ' + esc(o.trxID) : 'Cash on delivery. Please pay when your order arrives.'}</p>` });
    o.emailed = 'yes';
  } catch (e) { console.error('Email failed:', e.message); o.emailed = ''; }
  persist();
}

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Strict-Transport-Security': 'max-age=31536000' }); next(); });
app.use(express.json({ limit: '10kb' }));
const limit = rateLimit({ windowMs: 10 * 60000, limit: 30, message: { error: 'Too many attempts. Please wait 10 minutes and try again.' } });

const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
app.get('/api/health', (req, res) => res.json({ ok: true }));
function readOrder(req) {
  if (req.get('origin') !== CFG.site) return { code: 403, error: 'Not allowed' };
  const { items, name, phone, address, email } = req.body || {};
  if (!Array.isArray(items) || !items.length || items.length > 30 || !text(name, 100) || !text(address, 250) || !/^01[3-9]\d{8}$/.test(phone) || !text(email, 120) || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email))
    return { code: 400, error: 'Check your name, address, email and 11-digit phone number.' };
  const catalog = JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json')));
  const lines = [];
  for (const i of items) {
    if (!i || !Object.hasOwn(catalog, i.id) || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 20) return { code: 400, error: 'An item in your bag is not available.' };
    const option = /^\([\w .,-]{1,50}\)$/.test(i.option) ? i.option : '';
    lines.push({ id: i.id, qty: i.qty, option, ...catalog[i.id] });
  }
  return { name, phone, address, email, lines, amount: lines.reduce((t, l) => t + l.price * l.qty, 0), created: new Date().toISOString() };
}
app.post('/api/order/cod', rateLimit({ windowMs: 10 * 60000, limit: 15, message: { error: 'Too many attempts. Please wait 10 minutes and try again.' } }), async (req, res) => {
  const o = readOrder(req);
  if (o.error) return res.status(o.code).json({ error: o.error });
  const id = crypto.randomBytes(12).toString('hex');
  orders[id] = { ...o, status: 'cod' }; persist();
  await invoice(id);
  res.json({ url: '/result?order=' + id });
});
app.post('/api/bkash/create', limit, async (req, res) => {
  try {
    const o = readOrder(req);
    if (o.error) return res.status(o.code).json({ error: o.error });
    const { phone, amount } = o;
    const id = crypto.randomBytes(12).toString('hex');
    const d = await call('/checkout/create', await auth(), { mode: '0011', payerReference: phone, callbackURL: CFG.site + '/api/bkash/callback', amount: String(amount), currency: 'BDT', intent: 'sale', merchantInvoiceNumber: id });
    if (d.statusCode !== '0000' || !d.paymentID || !d.bkashURL) throw new Error('Create failed: ' + d.statusCode);
    orders[id] = { ...o, paymentID: d.paymentID, status: 'pending' };
    persist();
    res.json({ url: d.bkashURL });
  } catch (e) { console.error(e.message); res.status(502).json({ error: 'bKash is unavailable. Please try again.' }); }
});

// The redirect from bKash is never trusted: payment is confirmed server to server.
const busy = new Set();
app.get('/api/bkash/callback', limit, async (req, res) => {
  const paymentID = String(req.query.paymentID || '');
  const id = Object.keys(orders).find(k => orders[k].paymentID === paymentID);
  if (!id) return res.status(404).send('Unknown payment');
  const o = orders[id], done = () => res.redirect('/result?order=' + id);
  if (o.status === 'paid' || busy.has(id)) return done();
  busy.add(id);
  try {
    let d;
    if (req.query.status === 'success') {
      try { d = await call('/checkout/execute', await auth(), { paymentID }); } catch (e) { console.error(e.message); }
    }
    if (!d || d.transactionStatus !== 'Completed') d = await call('/checkout/payment/status', await auth(), { paymentID });
    if (d.transactionStatus === 'Completed') {
      const ok = Number(d.amount) === o.amount && d.merchantInvoiceNumber === id && d.paymentID === paymentID && (!d.currency || d.currency === 'BDT');
      o.status = ok ? 'paid' : 'review'; o.trxID = d.trxID;
    } else if (['cancel', 'failure'].includes(req.query.status)) o.status = 'failed';
  } catch (e) { console.error(e.message); } finally { busy.delete(id); persist(); }
  await invoice(id);
  done();
});

app.get('/result', (req, res) => {
  const id = String(req.query.order || ''), o = Object.hasOwn(orders, id) ? orders[id] : null;
  if (!o) return res.status(404).send('Order not found');
  const msg = { cod: 'Order received. You will pay on delivery.', paid: 'Payment received. Thank you.', failed: 'Payment was not completed. You have not been charged by this order.', pending: 'Payment is not confirmed yet. Do not pay again. Contact the shop with your order number.', review: 'Payment needs a manual check. Do not pay again. Contact the shop.' }[o.status];
  res.send(`<!doctype html><meta name="viewport" content="width=device-width"><title>ELEN order</title><body style="font-family:sans-serif;max-width:480px;margin:60px auto;padding:20px"><h1>ELEN</h1><p>${msg}</p><p>Order ${id}</p>${o.emailed === 'yes' ? '<p>Your invoice has been emailed. Check spam too.</p>' : ['paid', 'cod'].includes(o.status) ? '<p>We could not email your invoice. Keep this order number.</p>' : ''}${['paid', 'cod'].includes(o.status) ? '<script>localStorage.removeItem("m_cart")</script>' : ''}<a href="/">Back to shop</a>`);
});
app.use(express.static(path.join(__dirname, 'public')));
app.listen(process.env.PORT || 3000, () => console.log('Running on ' + CFG.site));