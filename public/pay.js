// Checkout: bKash in the payment list, email field, and server-side orders. No secrets here.
let server = false;
fetch('/api/health').then(r => r.json()).then(d => { server = d.ok === true; }).catch(() => {});
function upgrade() {
  const form = document.getElementById('order');
  if (!form || form.dataset.pay) return;
  form.dataset.pay = '1';
  const sel = form.querySelector('[name=pay]');
  sel.innerHTML = '<option value="bkash">bKash</option><option value="cod">Cash on delivery</option>';
  sel.closest('label').insertAdjacentHTML('beforebegin', '<label>Email for your invoice<input name="email" type="email" required></label>');
}
new MutationObserver(upgrade).observe(document.getElementById('main'), { childList: true, subtree: true });
upgrade();

document.addEventListener('submit', async e => {
  const form = e.target;
  if (form.id !== 'order') return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (!server) { try { server = (await (await fetch('/api/health')).json()).ok === true; } catch (err) {} }
  if (!server) return toast('Order server not found. Run npm start and open http://localhost:3000');
  const f = Object.fromEntries(new FormData(form)), btn = form.querySelector('.btn.go');
  const items = Object.entries(cart).map(([k, qty]) => ({ id: k.split('~')[0], qty, option: vlabel(k).trim() }));
  btn.disabled = true;
  try {
    const r = await fetch(f.pay === 'bkash' ? '/api/bkash/create' : '/api/order/cod', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ items, name: f.name, phone: f.phone, address: f.address, email: f.email }) });
    const d = await r.json();
    if (!r.ok) throw new Error(d.error);
    const u = new URL(d.url, location.origin);
    if (u.origin !== location.origin && !(u.protocol === 'https:' && /(\.|^)(bka\.sh|bkash\.com)$/.test(u.hostname))) throw new Error('Unexpected payment address');
    location.href = u.href;
  } catch (err) { toast(err.message || 'Could not place the order'); btn.disabled = false; }
}, true);