// Connects the storefront to the server database. The server checks everything again.
let synced = new Map(), queue = Promise.resolve();
const api = async (url, body) => {
  const r = await fetch(url, body && { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(d.error || 'Server error');
  return d;
};
const localSave = save;
function push() {
  queue = queue.then(async () => {
    for (const p of products) {
      const json = JSON.stringify(p);
      if (synced.get(p.id) === json) continue;
      p.rev = (await api('/api/admin/product', { product: p })).rev;
      synced.set(p.id, JSON.stringify(p));
    }
    for (const id of [...synced.keys()]) if (!products.some(p => p.id === id)) { await api('/api/admin/delete', { id }); synced.delete(id); }
  }).catch(e => toast('Not saved: ' + e.message));
}
save = (k, v) => {
  if (k === 'products') { if (admin) push(); return true; }
  if (k === 'art') { if (admin) api('/api/admin/art', { art: v }).catch(e => toast('Not saved: ' + e.message)); return true; }
  if (k === 'users' || k === 'orders') return true;
  return localSave(k, v);
};
async function pull() {
  try {
    const me_ = await api('/api/me'), d = await api('/api/products'), mine = load('products', null);
    admin = me_.admin; me = me_.user ? me_.user.email : null; users = me ? { [me]: me_.user } : {};
    orders = me_.orders.map(o => ({ no: o.id, user: me, total: o.amount, items: o.lines.map(l => `${l.name} ${l.option} × ${l.qty}`).join(', '), pay: o.paymentID ? 'bKash' : 'Cash on delivery', trx: o.trxID, name: o.name, phone: o.phone, address: o.address, status: o.status }));
    products = d.products; pics = d.art; synced = new Map(products.map(p => [p.id, JSON.stringify(p)]));
    // First admin visit only: upload the edits made earlier in this browser.
    if (admin && !d.edited && mine) { mine.forEach(p => { norm(p); p.rev = products.find(x => x.id === p.id)?.rev; }); products = mine; pics = load('art', {}); push(); save('art', pics); }
    render();
  } catch (e) { toast('Could not reach the shop server'); }
}
document.addEventListener('submit', async e => {
  if (e.target.id !== 'auth') return;
  e.preventDefault(); e.stopImmediatePropagation();
  const v = Object.fromEntries(new FormData(e.target));
  try {
    const d = await api('/api/login', { ...v, signup: e.submitter?.value === 'up' });
    await pull(); if (d.admin) location.hash = 'admin';
  } catch (err) { toast(err.message); }
}, true);
document.addEventListener('click', async e => {
  const b = e.target.closest('[data-a="logout"],[data-a="status"],[data-cancel]');
  if (!b) return;
  e.preventDefault(); e.stopImmediatePropagation();
  if (b.dataset.cancel && !b.dataset.sure) { b.dataset.sure = '1'; b.textContent = 'Press again to cancel'; return; }
  try {
    if (b.dataset.a === 'logout') { await api('/api/logout', {}); admin = false; } else await api('/api/admin/order', { id: b.dataset.id || b.dataset.cancel, cancel: !!b.dataset.cancel });
    await pull();
  } catch (err) { toast(err.message); }
}, true);
const beforeShop = render;
render = function () {
  beforeShop();
  if (page() === 'admin-store') document.querySelectorAll('[data-a="status"]').forEach(b => {
    b.title = 'Press to move to the next step';
    if (['unconfirmed', 'confirmed', 'paid', 'review'].includes(b.textContent)) b.insertAdjacentHTML('afterend', `<button class="btn" data-cancel="${b.dataset.id}">Cancel order</button>`);
  });
};
pull();

// Storefront search: a compact panel under the navbar, over the products loaded from the database.
document.head.insertAdjacentHTML('beforeend', `<style>
#sopen{border:0;background:none;padding:6px;display:grid;place-items:center;cursor:pointer;transition:opacity .2s}#sopen:hover{opacity:.55}
#find{position:absolute;top:calc(100% + 8px);right:4vw;width:min(410px,calc(100vw - 32px));background:var(--nav);border:1px solid var(--line);border-radius:4px 4px 22px 22px;box-shadow:0 24px 48px -18px #24242433;padding:6px 20px;z-index:6;transform-origin:top right;opacity:0;visibility:hidden;transform:translateY(-8px) scale(.98);transition:opacity .22s,transform .32s var(--ease),visibility .32s}
#find.open{opacity:1;visibility:visible;transform:none}
.sbar{display:flex;align-items:center;gap:10px}.sbar svg{flex:none;color:var(--mute)}
#find input{flex:1;min-width:0;width:auto;margin:0;border:0;background:none;padding:14px 0;font-size:16px;outline:0}#find input::-webkit-search-cancel-button{display:none}
.sbar button{border:0;background:none;padding:6px 0;cursor:pointer;color:var(--mute);font-size:.66rem;letter-spacing:.14em;text-transform:uppercase;transition:color .2s}.sbar button:hover{color:var(--ink)}#sclose{font-size:1.2rem;letter-spacing:0;line-height:1;padding:6px 2px}
#sout{max-height:min(400px,55vh);overflow:auto;overscroll-behavior:contain}#sout:not(:empty){border-top:1px solid var(--line);padding:6px 0 8px;animation:sin .25s var(--ease)}
#sout a{display:flex;align-items:center;gap:14px;padding:8px 10px;margin:0 -10px;border-radius:3px;text-decoration:none;transition:background .2s}#sout a:hover,#sout a:focus-visible{background:var(--card);outline:0}
#sout img{width:42px;height:52px;object-fit:cover;background:var(--card);flex:none}#sout span{flex:1;min-width:0;line-height:1.35;font-size:.9rem}#sout small{display:block;color:var(--mute);font-size:.66rem;letter-spacing:.12em;text-transform:uppercase;margin-top:3px}#sout b{font-weight:500;font-size:.85rem;font-variant-numeric:tabular-nums}
#sout p{margin:14px 0 10px;font-family:var(--serif);font-size:1.2rem;color:var(--mute)}
@keyframes sin{from{opacity:0;transform:translateY(-4px)}}
@media(max-width:760px){#find{right:12px;left:12px;width:auto;top:calc(100% + 6px)}#sout{max-height:45vh}}
</style>`);
const glass = '<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="M16 16l5 5"/></svg>';
document.querySelector('.tools').insertAdjacentHTML('afterbegin', `<button id="sopen" aria-label="Search" aria-expanded="false" aria-controls="find">${glass}</button>`);
document.querySelector('header').insertAdjacentHTML('beforeend', `<div id="find" role="dialog" aria-label="Search"><div class="sbar">${glass}<input id="sq" type="search" placeholder="Search..." aria-label="Search" autocomplete="off"><button id="sclear" hidden>Clear</button><button id="sclose" aria-label="Close search">×</button></div><div id="sout" aria-live="polite"></div></div>`);
function searchNow() {
  const words = $('sq').value.trim().toLowerCase().split(/\s+/).filter(Boolean);
  $('sclear').hidden = !words.length;
  if (!words.length) return $('sout').innerHTML = '';
  const found = products.filter(p => {
    if (p.status === 'draft') return false;
    const text = [p.name, p.sub, CATS[p.cat][0], ...COLS.filter(c => c[3].includes(p.sub)).map(c => c[1]), ...p.colours.map(c => c.name)].join(' ').toLowerCase();
    return words.every(w => text.includes(w));
  }).slice(0, 20);
  $('sout').innerHTML = found.map(p => `<a href="#p-${esc(p.id)}"><img src="${esc(cover(p)?.src || ph(p.colours[0]?.hex || '#A5A5A0', 0))}" alt=""><span>${esc(p.name)}<small>${esc(CATS[p.cat][0])}</small></span><b>${tk(cost(p))}</b></a>`).join('') || '<p>Nothing found. Try another word.</p>';
}
function closeSearch() { $('find').classList.remove('open'); $('sopen').setAttribute('aria-expanded', 'false'); }
$('sopen').onclick = () => {
  if ($('find').classList.contains('open')) return closeSearch();
  $('find').classList.add('open'); $('sopen').setAttribute('aria-expanded', 'true'); searchNow(); setTimeout(() => $('sq').focus(), 40);
};
$('sclose').onclick = () => { closeSearch(); $('sopen').focus(); };
$('sclear').onclick = () => { $('sq').value = ''; searchNow(); $('sq').focus(); };
$('sq').oninput = searchNow;
$('sout').onclick = e => { if (e.target.closest('a')) closeSearch(); };
document.addEventListener('pointerdown', e => { if (!e.target.closest('#find,#sopen')) closeSearch(); });
addEventListener('keydown', e => { if (e.key === 'Escape' && $('find').classList.contains('open')) { closeSearch(); $('sopen').focus(); } });
// No search on product pages.
const hideOnProduct = () => { $('sopen').hidden = page().startsWith('p-'); $('sopen').style.display = $('sopen').hidden ? 'none' : ''; closeSearch(); };
addEventListener('hashchange', hideOnProduct);
hideOnProduct();