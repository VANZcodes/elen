const express = require('express'), rateLimit = require('express-rate-limit'), fs = require('fs'), crypto = require('crypto'), path = require('path'), mailer = require('nodemailer');
const need = k => { if (!process.env[k]) throw new Error('Missing setting: ' + k); return process.env[k]; };
const CFG = { base: need('BKASH_BASE_URL'), user: need('BKASH_USERNAME'), pass: need('BKASH_PASSWORD'), key: need('BKASH_APP_KEY'), secret: need('BKASH_APP_SECRET'), site: need('SITE_URL').replace(/\/$/, '') };
if (need('ADMIN_PASSWORD').length < 10) throw new Error('ADMIN_PASSWORD must be at least 10 characters');
const { DatabaseSync } = require('node:sqlite');
const FILE = process.env.DB_FILE || path.join(__dirname, 'shop.db');
const db = new DatabaseSync(FILE);
db.exec(`PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS products(id TEXT PRIMARY KEY, rev INTEGER NOT NULL, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS orders(id TEXT PRIMARY KEY, data TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS users(email TEXT PRIMARY KEY, name TEXT NOT NULL, salt TEXT NOT NULL, hash TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS sessions(token TEXT PRIMARY KEY, email TEXT, admin INTEGER NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS meta(key TEXT PRIMARY KEY, value TEXT NOT NULL);`);
const sql = (q, ...a) => db.prepare(q).run(...a), one = (q, ...a) => db.prepare(q).get(...a), many = (q, ...a) => db.prepare(q).all(...a);
const tx = fn => { db.exec('BEGIN IMMEDIATE'); try { const r = fn(); db.exec('COMMIT'); return r; } catch (e) { db.exec('ROLLBACK'); throw e; } };
const getOrder = id => { const r = one('SELECT data FROM orders WHERE id=?', id); return r && JSON.parse(r.data); };
const putOrder = (id, o) => sql('INSERT INTO orders VALUES(?,?) ON CONFLICT(id) DO UPDATE SET data=excluded.data', id, JSON.stringify(o));
const allOrders = () => many('SELECT id,data FROM orders ORDER BY rowid DESC LIMIT 500').map(r => ({ id: r.id, ...JSON.parse(r.data) }));
const getProduct = id => { const r = one('SELECT rev,data FROM products WHERE id=?', id); return r && { ...JSON.parse(r.data), rev: r.rev }; };
const putProduct = (p, rev) => sql('INSERT INTO products VALUES(?,?,?) ON CONFLICT(id) DO UPDATE SET rev=excluded.rev,data=excluded.data', p.id, rev, JSON.stringify({ ...p, rev: undefined }));

if (!one('SELECT 1 FROM products')) {
  const subs = { shirts: ['Oversized','Formal','Polo','Flannel'], pants: ['Baggy','Bootcut','Cargo','Straight'], shoes: ['Sneakers','Loafers','Boots','Sandals'], thrifts: ['Jackets','Denim','Vintage tees'], accessories: ['Caps','Bags','Belts','Watches'] };
  for (const [id, c] of Object.entries(JSON.parse(fs.readFileSync(path.join(__dirname, 'catalog.json'))))) {
    const cat = id.slice(0, -1), sizes = cat === 'shoes' ? ['39','40','41','42','43','44'] : cat === 'accessories' ? ['One size'] : ['XS','S','M','L','XL','XXL'];
    putProduct({ id, cat, sub: subs[cat][+id.slice(-1)], name: c.name, price: c.price, off: 0, status: 'active', sizes, updated: Date.now(), desc: '', details: '', care: '', shipping: '',
      colours: [{ id: 'c0', name: 'Black', hex: '#171717', images: [], stock: Object.fromEntries(sizes.map(s => [s, 5])) }] }, 1);
  }
}
// Stock moves inside one transaction: dir -1 takes it, +1 puts it back.
function moveStock(lines, dir) {
  for (const l of lines) {
    const p = getProduct(l.id), c = p && p.colours.find(c => c.id === l.colour);
    if (!c) { if (dir < 0) throw new Error('An item is no longer available.'); continue; }
    const left = (+c.stock[l.size] || 0) + dir * l.qty;
    if (left < 0) throw new Error(`Not enough stock: ${p.name} ${l.option}`);
    c.stock[l.size] = left; putProduct(p, p.rev + 1);
  }
}
// bKash orders hold stock for 30 minutes.
function expire() {
  for (const { id, ...o } of allOrders()) if (o.status === 'pending' && Date.now() - Date.parse(o.created) > 30 * 60000) tx(() => { moveStock(o.lines, 1); putOrder(id, { ...o, status: 'expired' }); });
}
setInterval(expire, 60000).unref();
function backup() {
  const dir = path.join(path.dirname(FILE), 'backups'), to = path.join(dir, `shop-${new Date().toISOString().slice(0, 10)}.db`);
  fs.mkdirSync(dir, { recursive: true });
  if (!fs.existsSync(to)) db.prepare('VACUUM INTO ?').run(to);
  fs.readdirSync(dir).filter(f => f.endsWith('.db')).sort().slice(0, -14).forEach(f => fs.unlinkSync(path.join(dir, f)));
}
backup(); setInterval(backup, 6 * 3600000).unref();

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
  const o = getOrder(id);
  if (o.emailed || !['paid', 'confirmed'].includes(o.status)) return;
  putOrder(id, { ...o, emailed: 'sending' });
  const rows = o.lines.map(l => `<tr><td>${esc(l.name)} ${esc(l.option)}</td><td>${l.qty}</td><td>${l.price * l.qty} BDT</td></tr>`).join('');
  try {
    await mail.sendMail({ from: process.env.MAIL_FROM || process.env.SMTP_USER, to: o.email, bcc: process.env.SHOP_EMAIL, subject: `ELEN invoice ${id}`,
      html: `<h1>ELEN</h1><p>Invoice ${id}<br>${o.created.slice(0, 10)}</p><p>${esc(o.name)}<br>${esc(o.address)}<br>${esc(o.phone)}</p><table cellpadding="6" border="1" style="border-collapse:collapse"><tr><th>Item</th><th>Qty</th><th>Amount</th></tr>${rows}</table><h2>Total ${o.amount} BDT</h2><p>${o.status === 'paid' ? 'Paid with bKash, transaction ' + esc(o.trxID) : 'Cash on delivery. Please pay when your order arrives.'}</p>` });
    o.emailed = 'yes';
  } catch (e) { console.error('Email failed:', e.message); o.emailed = ''; }
  putOrder(id, { ...getOrder(id), emailed: o.emailed || '' });
}

const app = express();
app.disable('x-powered-by');
if (process.env.TRUST_PROXY) app.set('trust proxy', 1);
app.use((req, res, next) => { res.set({ 'X-Content-Type-Options': 'nosniff', 'X-Frame-Options': 'DENY', 'Referrer-Policy': 'strict-origin-when-cross-origin', 'Strict-Transport-Security': 'max-age=31536000' }); next(); });
app.use('/api/admin', express.json({ limit: '15mb' }));
app.use(express.json({ limit: '10kb' }));
app.use((req, res, next) => req.method !== 'GET' && req.get('origin') !== CFG.site ? res.status(403).json({ error: 'Open the site at ' + CFG.site }) : next());
const limit = rateLimit({ windowMs: 10 * 60000, limit: 30, message: { error: 'Too many attempts. Please wait 10 minutes and try again.' } });

const text = (v, max) => typeof v === 'string' && v.trim().length > 0 && v.length <= max;
app.get('/api/health', (req, res) => res.json({ ok: true }));
const hashToken = t => crypto.createHash('sha256').update(t).digest('hex');
function session(req) {
  const t = /(?:^|; )sid=([a-f0-9]{64})/.exec(req.get('cookie') || '');
  return t && one('SELECT email,admin FROM sessions WHERE token=? AND expires>?', hashToken(t[1]), Date.now());
}
function signIn(res, email, admin) {
  const t = crypto.randomBytes(32).toString('hex'), age = (admin ? 8 : 24 * 14) * 3600000;
  sql('DELETE FROM sessions WHERE expires<?', Date.now());
  sql('INSERT INTO sessions VALUES(?,?,?,?)', hashToken(t), email, admin, Date.now() + age);
  res.cookie('sid', t, { httpOnly: true, sameSite: 'lax', secure: CFG.site.startsWith('https'), maxAge: age });
}
const same = (a, b) => a.length === b.length && crypto.timingSafeEqual(a, b);
const slow = rateLimit({ windowMs: 15 * 60000, limit: 10, message: { error: 'Too many attempts. Wait 15 minutes.' } });
app.post('/api/login', slow, (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase(), pass = String(req.body.password || '').slice(0, 200), name = String(req.body.name || '').trim().slice(0, 100);
  if (email === 'admin') {
    const h = v => crypto.createHash('sha256').update(v).digest();
    if (!same(h(pass), h(process.env.ADMIN_PASSWORD))) return res.status(401).json({ error: 'Wrong password' });
    signIn(res, null, 1); return res.json({ admin: true });
  }
  const u = one('SELECT * FROM users WHERE email=?', email);
  if (req.body.signup) {
    if (u) return res.status(409).json({ error: 'That email already has an account' });
    if (!/^[^\s@<>]+@[^\s@<>]+\.[a-z]{2,}$/.test(email) || pass.length < 8 || !name) return res.status(400).json({ error: 'Enter a name, a valid email and 8+ character password' });
    const salt = crypto.randomBytes(16).toString('hex');
    sql('INSERT INTO users VALUES(?,?,?,?)', email, name, salt, crypto.scryptSync(pass, salt, 32).toString('hex'));
  } else if (!u || !same(crypto.scryptSync(pass, u.salt, 32), Buffer.from(u.hash, 'hex'))) return res.status(401).json({ error: 'Email or password is wrong' });
  signIn(res, email, 0); res.json({ admin: false });
});
app.post('/api/logout', (req, res) => {
  const t = /(?:^|; )sid=([a-f0-9]{64})/.exec(req.get('cookie') || '');
  if (t) sql('DELETE FROM sessions WHERE token=?', hashToken(t[1]));
  res.clearCookie('sid').json({ ok: true });
});
// Signing up does not prove who owns an email, so accounts only see orders placed while signed in.
app.get('/api/me', (req, res) => {
  const s = session(req), admin = !!s?.admin;
  const u = s?.email ? one('SELECT email,name FROM users WHERE email=?', s.email) : null;
  res.json({ admin, user: u, orders: admin ? allOrders() : u ? allOrders().filter(o => o.account === u.email) : [] });
});
app.get('/api/products', (req, res) => {
  const admin = !!session(req)?.admin;
  const list = many('SELECT rev,data FROM products').map(r => ({ ...JSON.parse(r.data), rev: r.rev })).filter(p => admin || p.status !== 'draft');
  const art = one("SELECT value FROM meta WHERE key='art'");
  res.json({ products: list, art: art ? JSON.parse(art.value) : {}, edited: !!one("SELECT 1 FROM meta WHERE key='edited'") });
});
const adminOnly = (req, res, next) => session(req)?.admin ? next() : res.status(401).json({ error: 'Sign in as admin' });
app.post('/api/admin/product', adminOnly, (req, res) => {
  const p = req.body.product;
  if (!p || !/^[\w-]{1,40}$/.test(p.id) || !text(p.name, 120) || !(p.price > 0) || !(p.off >= 0 && p.off < 100) || !Array.isArray(p.sizes) || !Array.isArray(p.colours) || !p.colours.every(c => /^[\w-]{1,20}$/.test(c.id) && /^#[0-9a-f]{6}$/i.test(c.hex) && c.stock && Object.values(c.stock).every(n => Number.isInteger(+n) && +n >= 0)))
    return res.status(400).json({ error: 'Check the product details' });
  const old = getProduct(p.id);
  if (old && old.rev !== p.rev) return res.status(409).json({ error: 'Stock or details changed. Reload the page and edit again.' });
  const rev = old ? old.rev + 1 : 1;
  putProduct(p, rev); sql("INSERT OR IGNORE INTO meta VALUES('edited','1')");
  res.json({ rev });
});
app.post('/api/admin/delete', adminOnly, (req, res) => { sql('DELETE FROM products WHERE id=?', String(req.body.id)); res.json({ ok: true }); });
app.post('/api/admin/art', adminOnly, (req, res) => { sql("INSERT INTO meta VALUES('art',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", JSON.stringify(req.body.art || {})); res.json({ ok: true }); });
app.post('/api/admin/order', adminOnly, async (req, res) => {
  const id = String(req.body.id), o = getOrder(id);
  const next = { unconfirmed: 'confirmed', confirmed: 'shipped', paid: 'shipped', shipped: 'delivered' };
  const to = req.body.cancel ? (o && ['unconfirmed', 'confirmed', 'paid', 'review'].includes(o.status) ? 'cancelled' : null) : next[o?.status];
  if (!to) return res.status(400).json({ error: 'This order cannot be changed that way' });
  tx(() => { if (to === 'cancelled') moveStock(o.lines, 1); putOrder(id, { ...o, status: to }); });
  if (to === 'confirmed') await invoice(id);
  res.json({ ok: true });
});

function readOrder(req) {
  const { items, name, phone, address, email } = req.body || {};
  if (!Array.isArray(items) || !items.length || items.length > 30 || !text(name, 100) || !text(address, 250) || !/^01[3-9]\d{8}$/.test(phone) || !text(email, 120) || !/^[^\s@,;<>]+@[^\s@,;<>]+\.[a-z]{2,}$/i.test(email))
    return { code: 400, error: 'Check your name, address, email and 11-digit phone number.' };
  const lines = [];
  for (const i of items) {
    const [pid, colour, size] = String(i?.key || '').split('~'), p = getProduct(pid), c = p?.colours.find(c => c.id === colour);
    if (!p || p.status === 'draft' || !c || !p.sizes.includes(size) || !Number.isInteger(i.qty) || i.qty < 1 || i.qty > 20) return { code: 400, error: 'Something in your bag is not available. Remove it and add it again.' };
    lines.push({ id: pid, colour, size, qty: i.qty, name: p.name, option: `(${c.name}, ${size})`, price: Math.round(p.price * (1 - p.off / 100)) });
  }
  return { name, phone, address, email, account: session(req)?.email || null, lines, amount: lines.reduce((t, l) => t + l.price * l.qty, 0), created: new Date().toISOString() };
}
app.post('/api/order/cod', rateLimit({ windowMs: 10 * 60000, limit: 15, message: { error: 'Too many orders. Wait 10 minutes.' } }), (req, res) => {
  const o = readOrder(req);
  if (o.error) return res.status(o.code).json({ error: o.error });
  const id = crypto.randomBytes(12).toString('hex');
  try { tx(() => { moveStock(o.lines, -1); putOrder(id, { ...o, status: 'unconfirmed' }); }); }
  catch (e) { return res.status(409).json({ error: e.message }); }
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
    try { tx(() => { moveStock(o.lines, -1); putOrder(id, { ...o, paymentID: d.paymentID, status: 'pending' }); }); }
    catch (e) { return res.status(409).json({ error: e.message }); }
    res.json({ url: d.bkashURL });
  } catch (e) { console.error(e.message); res.status(502).json({ error: 'bKash is unavailable. Please try again.' }); }
});

// The redirect from bKash is never trusted: payment is confirmed server to server.
const busy = new Set();
app.get('/api/bkash/callback', limit, async (req, res) => {
  const paymentID = String(req.query.paymentID || '');
  expire();
  const id = allOrders().find(o => o.paymentID === paymentID)?.id;
  if (!id) return res.status(404).send('Unknown payment');
  const o = getOrder(id), done = () => res.redirect('/result?order=' + id);
  if (o.status !== 'pending' || busy.has(id)) return done();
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
  } catch (e) { console.error(e.message); } finally { busy.delete(id); tx(() => { if (o.status === 'failed') moveStock(o.lines, 1); putOrder(id, o); }); }
  await invoice(id);
  done();
});

app.get('/result', (req, res) => {
  const id = String(req.query.order || ''), o = getOrder(id);
  if (!o) return res.status(404).send('Order not found');
  const msg = { unconfirmed: 'Order received. We will call you to confirm it, then email your invoice.', confirmed: 'Order confirmed.', expired: 'The payment time ran out.', shipped: 'Your order is on the way.', delivered: 'Delivered.', cancelled: 'This order was cancelled.', paid: 'Payment received. Thank you.', failed: 'Payment was not completed. You have not been charged by this order.', pending: 'Payment is not confirmed yet. Do not pay again. Contact the shop with your order number.', review: 'Payment needs a manual check. Do not pay again. Contact the shop.' }[o.status];
  res.send(`<!doctype html><meta name="viewport" content="width=device-width"><title>ELEN order</title><body style="font-family:sans-serif;max-width:480px;margin:60px auto;padding:20px"><h1>ELEN</h1><p>${msg}</p><p>Order ${id}</p>${o.emailed === 'yes' ? '<p>Your invoice has been emailed. Check spam too.</p>' : o.status === 'paid' ? '<p>We could not email your invoice. Keep this order number.</p>' : ''}${['paid', 'unconfirmed'].includes(o.status) ? '<script>localStorage.removeItem("m_cart")</script>' : ''}<a href="/">Back to shop</a>`);
});
app.use(express.static(path.join(__dirname, 'public')));
app.listen(process.env.PORT || 3000, () => console.log('Running on ' + CFG.site));