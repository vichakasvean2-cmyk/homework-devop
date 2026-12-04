'use strict';
/* Front end: talks to the REST API with a JWT. All security checks are enforced on the server;
   hiding buttons here is only for usability. */
const $ = s => document.querySelector(s);
const API = (window.API_BASE || '').replace(/\/$/, '');
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = n => '$' + Number(n || 0).toLocaleString('en-US', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const PH = 'data:image/svg+xml,' + encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 100 100"><rect width="100" height="100" fill="#d9d2c3"/><text x="50" y="64" font-size="42" text-anchor="middle">⌚</text></svg>');
const img = p => p ? API + p : PH;
const STATUS = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
const opts = (a, sel) => a.map(x => `<option ${x === sel ? 'selected' : ''}>${esc(x)}</option>`).join('');
const date = d => new Date(d.replace(' ', 'T') + 'Z').toLocaleDateString();

let token = localStorage.getItem('token'), user = null, view = 'shop', arg = null, coupon = null;
const F = { q: '', brand: '', category: '', range: '', aq: '', cq: '', period: 'day' };

async function api(path, { method = 'GET', body, form } = {}) {
  const headers = {};
  if (token) headers.Authorization = 'Bearer ' + token;
  let payload;
  if (form) payload = form;
  else if (body) { headers['Content-Type'] = 'application/json'; payload = JSON.stringify(body); }
  const r = await fetch(API + '/api' + path, { method, headers, body: payload });
  const d = await r.json().catch(() => ({}));
  if (!r.ok) { if (r.status === 401 && token) logout(); throw new Error(d.error || 'Request failed'); }
  return d;
}
function toast(m) { const t = $('#toast'); t.textContent = m; t.style.display = 'block'; clearTimeout(t.h); t.h = setTimeout(() => t.style.display = 'none', 2800); }
const run = async f => { try { await f(); } catch (e) { toast(e.message); } };
const go = (v, a) => { view = v; arg = a; render(); };
function setSession(d) { token = d.token; user = d.user; localStorage.setItem('token', token); }
function logout() { token = null; user = null; coupon = null; localStorage.removeItem('token'); go('shop'); }

function nav() {
  const adm = user && user.role === 'admin';
  const L = adm
    ? [['adm-dash', 'Dashboard'], ['adm-prod', 'Products'], ['adm-ord', 'Orders'], ['adm-cust', 'Customers'], ['adm-bc', 'Brands & Categories'], ['adm-disc', 'Discounts'], ['adm-rev', 'Reviews']]
    : [['shop', 'Shop'], ...(user ? [['wish', 'Wishlist'], ['cart', 'Cart'], ['orders', 'Orders'], ['profile', 'Profile']] : [])];
  $('#nav').innerHTML = '<span class="logo">⌚ Chronos</span>' +
    L.map(([v, t]) => `<button class="${v === view ? 'on' : ''}" data-act="go" data-v="${v}">${esc(t)}</button>`).join('') +
    (user ? `<button data-act="logout">Logout (${esc(user.name)})</button>` : `<button data-act="go" data-v="login">Login</button>`);
}

async function render() {
  const adm = user && user.role === 'admin';
  if (view.startsWith('adm') && !adm) view = user ? 'shop' : 'login';
  if (['cart', 'orders', 'wish', 'profile'].includes(view) && (!user || adm)) view = user ? 'adm-dash' : 'login';
  nav();
  try {
    $('#app').innerHTML = await V[view]();
    if (view === 'shop') loadGrid();
  } catch (e) { $('#app').innerHTML = `<p class="er">${esc(e.message)}</p>`; }
}

/* ---------- shared pieces ---------- */
const card = p => `<div class="card" data-act="open" data-id="${p.id}"><img src="${esc(img(p.image))}" alt=""><h4>${esc(p.name)}</h4>
  <div class="mu">${esc(p.brand)} · ${esc(p.category)}</div>
  <div><b>${money(p.price)}</b> <span class="${p.stock ? 'ok' : 'er'}">${p.stock ? p.stock + ' in stock' : 'Out of stock'}</span></div>
  <div class="mu">${p.rating ? '★ ' + p.rating + ' (' + p.review_count + ')' : 'No reviews'}</div></div>`;
const authBox = (t, b) => `<div class="box"><h2>${t}</h2>${b}</div>`;
const stars = n => '★'.repeat(n);

async function loadGrid() {
  const p = new URLSearchParams();
  ['q', 'brand', 'category'].forEach(k => F[k] && p.set(k, F[k]));
  if (F.range) { const [a, b] = F.range.split('-'); if (a) p.set('min', a); if (b) p.set('max', b); }
  try { const l = await api('/products?' + p); $('#grid').innerHTML = l.map(card).join('') || '<p class="mu">No watches match.</p>'; }
  catch (e) { toast(e.message); }
}

/* ---------- views ---------- */
const V = {
  login: async () => authBox('Login', `<form data-form="login"><input name="email" type="email" placeholder="Email" required>
    <input name="password" type="password" placeholder="Password" required><button class="pri">Login</button></form>
    <p class="mu">No account? <a href="#" data-act="go" data-v="register">Register</a></p>`),
  register: async () => authBox('Register', `<form data-form="register"><input name="name" placeholder="Full name" required>
    <input name="email" type="email" placeholder="Email" required><input name="password" type="password" minlength="8" placeholder="Password (8+ characters)" required>
    <button class="pri">Create account</button></form>`),

  shop: async () => {
    const [b, c] = await Promise.all([api('/brands'), api('/categories')]);
    const R = [['', 'Any price'], ['0-500', 'Under $500'], ['500-2000', '$500 – $2,000'], ['2000-', 'Over $2,000']];
    return `<h2>Featured watches</h2><div class="row">
      <input data-filter="q" placeholder="Search by name" value="${esc(F.q)}">
      <select data-filter="brand"><option value="">All brands</option>${opts(b, F.brand)}</select>
      <select data-filter="category"><option value="">All categories</option>${opts(c, F.category)}</select>
      <select data-filter="range">${R.map(([v, t]) => `<option value="${v}" ${v === F.range ? 'selected' : ''}>${t}</option>`).join('')}</select>
      </div><br><div class="grid" id="grid"></div>`;
  },

  prod: async () => {
    const p = await api('/products/' + arg);
    const imgs = p.images.map(i => API + i.path);
    return `<button data-act="go" data-v="shop">← Back</button>
    <div class="row" style="align-items:flex-start;margin-top:12px"><div><img id="big" class="big" src="${esc(imgs[0] || PH)}" alt="">
      <div class="thumbs">${imgs.map(s => `<img src="${esc(s)}" data-act="bigimg" data-src="${esc(s)}" alt="">`).join('')}</div></div>
    <div><h2>${esc(p.name)}</h2><div class="mu">${esc(p.brand)} · ${esc(p.category)} · ${p.rating ? '★ ' + p.rating : 'No reviews'}</div>
      <h3>${money(p.price)}</h3><p>${esc(p.description)}</p>
      <p class="${p.stock ? 'ok' : 'er'}">${p.stock ? p.stock + ' in stock' : 'Out of stock'}</p>
      ${!user ? '<button class="pri" data-act="go" data-v="login">Login to buy</button>'
        : user.role === 'customer' ? `<button class="pri" ${p.stock ? '' : 'disabled'} data-act="addcart" data-id="${p.id}">Add to cart</button>
        <button data-act="wish" data-id="${p.id}">♡ Wishlist</button>` : ''}</div></div>
    <h3>Reviews</h3>${p.reviews.map(r => `<div class="pn"><b>${esc(r.name)}</b> ${stars(r.rating)}<br>${esc(r.comment)}</div>`).join('') || '<p class="mu">No reviews yet.</p>'}
    ${user && user.role === 'customer' ? `<form class="pn" data-form="review" data-id="${p.id}"><select name="rating">${[5, 4, 3, 2, 1].map(n => `<option value="${n}">${n} ★</option>`).join('')}</select>
      <textarea name="comment" placeholder="Write a review"></textarea><button class="pri">Submit review</button></form>` : ''}`;
  },

  wish: async () => `<h2>Wishlist</h2><div class="grid">${(await api('/wishlist')).map(card).join('') || '<p class="mu">Nothing saved yet.</p>'}</div>`,

  cart: async () => {
    const items = await api('/cart');
    const sub = items.reduce((a, i) => a + i.price * i.qty, 0), d = coupon ? Math.round(sub * coupon.percent) / 100 : 0;
    if (!items.length) return '<h2>Shopping cart</h2><p class="mu">Your cart is empty.</p>';
    return `<h2>Shopping cart</h2><div class="tw"><table>${items.map(i => `<tr><td>${esc(i.name)}</td><td>${money(i.price)}</td>
      <td><input type="number" min="1" max="${i.stock}" value="${i.qty}" style="width:75px" data-change="qty" data-id="${i.product_id}"></td>
      <td>${money(i.price * i.qty)}</td><td><button class="del" data-act="rm" data-id="${i.product_id}">Remove</button></td></tr>`).join('')}</table></div>
      <div class="row" style="margin:12px 0"><input id="cp" placeholder="Promo code" value="${esc(coupon ? coupon.code : '')}"><button data-act="applycp">Apply</button></div>
      <p>Subtotal ${money(sub)}${d ? ` · Discount −${money(d)}` : ''} · <b>Total ${money(sub - d)}</b></p>
      <form class="pn" data-form="order"><h3>Delivery</h3><input name="name" value="${esc(user.name)}" required placeholder="Recipient">
      <input name="phone" value="${esc(user.phone)}" required placeholder="Phone"><textarea name="address" required placeholder="Delivery address">${esc(user.address)}</textarea>
      <select name="payment_method"><option value="COD">Cash on Delivery</option><option value="Online">Online payment</option></select><button class="pri">Place order</button></form>`;
  },

  orders: async () => {
    const l = await api('/orders'), steps = STATUS.slice(0, 5);
    return `<h2>My orders</h2>${l.map(o => `<div class="pn"><b>#${o.id}</b> · ${date(o.created_at)} · <b>${o.status}</b> · ${o.payment_method} (${o.payment_status})<br>
      ${o.items.map(i => `${esc(i.name)} × ${i.qty}`).join(', ')}<br>Total ${money(o.total)}
      <div class="mu">${o.status === 'Cancelled' ? 'Cancelled' : 'Track: ' + steps.map(s => steps.indexOf(s) <= steps.indexOf(o.status) ? `<b>${s}</b>` : s).join(' → ')}</div>
      ${o.status === 'Pending' ? `<button class="del" data-act="cancel" data-id="${o.id}">Cancel order</button>` : ''}</div>`).join('') || '<p class="mu">No orders yet.</p>'}`;
  },

  profile: async () => `<h2>My profile</h2><form class="pn" data-form="profile"><input name="name" value="${esc(user.name)}" required>
    <input value="${esc(user.email)}" disabled><input name="phone" placeholder="Phone" value="${esc(user.phone)}">
    <textarea name="address" placeholder="Delivery address">${esc(user.address)}</textarea><button class="pri">Save</button></form>`,

  /* ----- admin ----- */
  'adm-dash': async () => {
    const s = await api('/admin/stats?period=' + F.period);
    const mx = Math.max(1, ...s.best.map(b => b.sold));
    return `<h2>Dashboard</h2><div class="row"><div class="stat"><b>${money(s.revenue)}</b>Total revenue</div><div class="stat"><b>${s.orders}</b>Total orders</div>
      <div class="stat"><b>${s.customers}</b>Customers</div><div class="stat"><b>${s.lowStock}</b>Low stock items</div></div>
      <h3>Sales report</h3><select style="width:auto" data-change="period">${[['day', 'Daily'], ['week', 'Weekly'], ['month', 'Monthly']].map(([v, t]) => `<option value="${v}" ${v === F.period ? 'selected' : ''}>${t}</option>`).join('')}</select>
      <div class="tw"><table><tr><th>Period</th><th>Orders</th><th>Revenue</th></tr>${s.report.map(r => `<tr><td>${esc(r.period)}</td><td>${r.orders}</td><td>${money(r.revenue)}</td></tr>`).join('') || '<tr><td colspan="3" class="mu">No sales yet</td></tr>'}</table></div>
      <h3>Best-selling watches</h3>${s.best.map(b => `<div>${esc(b.name)} — ${b.sold} sold<div class="bar" style="width:${b.sold / mx * 100}%"></div></div>`).join('') || '<p class="mu">No sales yet.</p>'}`;
  },

  'adm-prod': async () => {
    if (arg) {
      const [b, c] = await Promise.all([api('/brands'), api('/categories')]);
      const p = arg === 'new' ? { name: '', brand: '', category: '', price: '', stock: '', description: '', images: [] } : await api('/products/' + arg);
      return `<h2>${arg === 'new' ? 'Add' : 'Edit'} product</h2><form class="pn" data-form="product"><input name="name" placeholder="Name" value="${esc(p.name)}" required>
        <div class="row"><input name="brand" list="bl" placeholder="Brand" value="${esc(p.brand)}" required><input name="category" list="cl" placeholder="Category" value="${esc(p.category)}" required></div>
        <datalist id="bl">${b.map(x => `<option value="${esc(x)}">`).join('')}</datalist><datalist id="cl">${c.map(x => `<option value="${esc(x)}">`).join('')}</datalist>
        <div class="row"><input name="price" type="number" step="0.01" min="0" placeholder="Price" value="${esc(p.price)}" required><input name="stock" type="number" min="0" placeholder="Stock" value="${esc(p.stock)}" required></div>
        <textarea name="description" placeholder="Description">${esc(p.description)}</textarea>
        <label class="mu">Add images (JPG/PNG/WEBP, up to 8 at a time)</label><input type="file" name="images" accept="image/jpeg,image/png,image/webp" multiple>
        <div class="pv">${p.images.map(i => `<span><img src="${esc(API + i.path)}" alt=""><button type="button" class="del" data-act="delimg" data-id="${i.id}">×</button></span>`).join('')}</div>
        <button class="pri">Save</button> <button type="button" data-act="go" data-v="adm-prod">Cancel</button></form>`;
    }
    const q = new URLSearchParams(); if (F.aq) q.set('q', F.aq);
    const l = await api('/products?' + q);
    return `<h2>Products &amp; inventory</h2><div class="row"><input placeholder="Search products" value="${esc(F.aq)}" data-change="aq"><button class="pri" data-act="go" data-v="adm-prod" data-a="new">+ Add product</button></div>
      <div class="tw"><table><tr><th></th><th>Name</th><th>Brand / Category</th><th>Price</th><th>Stock</th><th></th></tr>${l.map(p => `<tr><td><img src="${esc(img(p.image))}" width="40" alt=""></td>
      <td>${esc(p.name)}</td><td>${esc(p.brand)} / ${esc(p.category)}</td><td>${money(p.price)}</td>
      <td><input type="number" min="0" style="width:80px" value="${p.stock}" data-change="stock" data-id="${p.id}"></td>
      <td><button data-act="go" data-v="adm-prod" data-a="${p.id}">Edit</button> <button class="del" data-act="delprod" data-id="${p.id}">Delete</button></td></tr>`).join('')}</table></div>`;
  },

  'adm-cust': async () => {
    if (arg) {
      const u = arg === 'new' ? { name: '', email: '', phone: '', address: '' } : (await api('/admin/customers')).find(x => x.id == arg);
      return `<h2>${arg === 'new' ? 'Add' : 'Edit'} customer</h2><form class="pn" data-form="cust"><input name="name" placeholder="Name" value="${esc(u.name)}" required>
        <input name="email" type="email" placeholder="Email" value="${esc(u.email)}" required><input name="password" type="password" placeholder="${arg === 'new' ? 'Password (8+)' : 'New password (blank = keep)'}" ${arg === 'new' ? 'required' : ''}>
        <input name="phone" placeholder="Phone" value="${esc(u.phone)}"><textarea name="address" placeholder="Address">${esc(u.address)}</textarea>
        <button class="pri">Save</button> <button type="button" data-act="go" data-v="adm-cust">Cancel</button></form>`;
    }
    const l = await api('/admin/customers?q=' + encodeURIComponent(F.cq));
    return `<h2>Customers</h2><div class="row"><input placeholder="Search customers" value="${esc(F.cq)}" data-change="cq"><button class="pri" data-act="go" data-v="adm-cust" data-a="new">+ Add customer</button></div>
      <div class="tw"><table><tr><th>Name</th><th>Email</th><th>Phone</th><th></th></tr>${l.map(u => `<tr><td>${esc(u.name)}</td><td>${esc(u.email)}</td><td>${esc(u.phone)}</td>
      <td><button data-act="go" data-v="adm-cust" data-a="${u.id}">Edit</button> <button class="del" data-act="delcust" data-id="${u.id}">Delete</button></td></tr>`).join('')}</table></div>`;
  },

  'adm-ord': async () => `<h2>All orders</h2>${(await api('/admin/orders')).map(o => `<div class="pn"><b>#${o.id}</b> · ${esc(o.name)} · ${esc(o.phone)} · ${date(o.created_at)}<br>
    ${o.items.map(i => `${esc(i.name)} × ${i.qty}`).join(', ')}<br>${esc(o.address)}<br>Total ${money(o.total)}${o.coupon ? ' (' + esc(o.coupon) + ')' : ''} · ${o.payment_method} ·
    <span class="${o.payment_status === 'Paid' ? 'ok' : 'er'}">${o.payment_status}</span> <button data-act="paid" data-id="${o.id}" data-ps="${o.payment_status}">Toggle paid</button><br>
    <select style="width:auto" data-change="ostatus" data-id="${o.id}" ${o.status === 'Cancelled' ? 'disabled' : ''}>${opts(STATUS, o.status)}</select></div>`).join('') || '<p class="mu">No orders.</p>'}`,

  'adm-bc': async () => {
    const [b, c] = await Promise.all([api('/admin/brands'), api('/admin/categories')]);
    const sec = (t, title, l) => `<div class="pn"><h3>${title}</h3><form class="row" data-form="bc" data-t="${t}"><input name="name" placeholder="New name" required><button class="pri">Add</button></form>
      ${l.map(x => `<div class="row" style="margin-top:6px"><span>${esc(x.name)} <span class="mu">(${x.products})</span></span>
      <span><button data-act="renbc" data-t="${t}" data-id="${x.id}" data-n="${esc(x.name)}">Rename</button> <button class="del" data-act="delbc" data-t="${t}" data-id="${x.id}">Delete</button></span></div>`).join('')}</div>`;
    return `<h2>Brands &amp; categories</h2>${sec('brands', 'Brands', b)}${sec('categories', 'Categories', c)}`;
  },

  'adm-disc': async () => `<h2>Discounts &amp; promotions</h2><form class="row pn" data-form="cpn"><input name="code" placeholder="Code e.g. SUMMER15" required>
    <input name="percent" type="number" min="1" max="90" placeholder="% off" required><button class="pri">Create</button></form>
    ${(await api('/admin/coupons')).map(c => `<div class="pn"><b>${esc(c.code)}</b> — ${c.percent}% off · ${c.active ? '<span class="ok">Active</span>' : 'Inactive'}
    <button data-act="tgcpn" data-id="${c.id}" data-on="${c.active}">Toggle</button> <button class="del" data-act="delcpn" data-id="${c.id}">Delete</button></div>`).join('')}`,

  'adm-rev': async () => `<h2>Customer reviews</h2>${(await api('/admin/reviews')).map(r => `<div class="pn"><b>${esc(r.product)}</b> · ${stars(r.rating)} · ${esc(r.customer)}<br>${esc(r.comment)}<br>
    <button class="del" data-act="delrev" data-id="${r.id}">Delete</button></div>`).join('') || '<p class="mu">No reviews yet.</p>'}`,
};

/* ---------- actions (click) ---------- */
const del = (path, ask) => { if (ask && !confirm(ask)) return; return api(path, { method: 'DELETE' }).then(render); };
const ACT = {
  go: d => go(d.v, d.a),
  logout,
  open: d => go('prod', d.id),
  bigimg: d => { $('#big').src = d.src; },
  addcart: async d => {
    const c = (await api('/cart')).find(i => i.product_id == d.id);
    await api('/cart/' + d.id, { method: 'PUT', body: { qty: (c ? c.qty : 0) + 1 } });
    toast('Added to cart');
  },
  wish: async d => { const r = await api('/wishlist/' + d.id, { method: 'POST' }); toast(r.wished ? 'Added to wishlist' : 'Removed from wishlist'); },
  rm: d => del('/cart/' + d.id),
  applycp: async () => { coupon = await api('/coupons/validate', { method: 'POST', body: { code: $('#cp').value } }); toast(coupon.percent + '% discount applied'); render(); },
  cancel: async d => { if (confirm('Cancel this order?')) { await api('/orders/' + d.id + '/cancel', { method: 'POST' }); render(); } },
  delprod: d => del('/admin/products/' + d.id, 'Delete this product?'),
  delimg: async d => { await api('/admin/images/' + d.id, { method: 'DELETE' }); toast('Image removed'); render(); },
  delcust: d => del('/admin/customers/' + d.id, 'Delete this customer?'),
  paid: async d => { await api('/admin/orders/' + d.id, { method: 'PATCH', body: { payment_status: d.ps === 'Paid' ? 'Unpaid' : 'Paid' } }); render(); },
  delbc: d => del(`/admin/${d.t}/${d.id}`, 'Delete this entry?'),
  renbc: async d => { const n = prompt('New name', d.n); if (n) { await api(`/admin/${d.t}/${d.id}`, { method: 'PUT', body: { name: n } }); render(); } },
  tgcpn: async d => { await api('/admin/coupons/' + d.id, { method: 'PATCH', body: { active: d.on !== '1' } }); render(); },
  delcpn: d => del('/admin/coupons/' + d.id, 'Delete this coupon?'),
  delrev: d => del('/admin/reviews/' + d.id, 'Delete this review?'),
};
document.addEventListener('click', e => {
  const el = e.target.closest('[data-act]');
  if (!el) return;
  if (el.tagName === 'A') e.preventDefault();
  const f = ACT[el.dataset.act];
  if (f) run(() => f(el.dataset));
});

/* ---------- actions (change / input) ---------- */
const CHG = {
  qty: async (v, d) => { await api('/cart/' + d.id, { method: 'PUT', body: { qty: v } }); render(); },
  stock: async (v, d) => { await api(`/admin/products/${d.id}/stock`, { method: 'PATCH', body: { stock: v } }); toast('Stock updated'); },
  aq: v => { F.aq = v; render(); },
  cq: v => { F.cq = v; render(); },
  period: v => { F.period = v; render(); },
  ostatus: async (v, d) => { await api('/admin/orders/' + d.id, { method: 'PATCH', body: { status: v } }); render(); },
};
document.addEventListener('change', e => {
  const el = e.target.closest('[data-change]');
  if (el) run(() => CHG[el.dataset.change](el.value, el.dataset));
});
let timer;
document.addEventListener('input', e => {
  const el = e.target.closest('[data-filter]');
  if (!el) return;
  F[el.dataset.filter] = el.value;
  clearTimeout(timer); timer = setTimeout(loadGrid, 250);
});

/* ---------- forms ---------- */
const FORM = {
  login: async f => { setSession(await api('/auth/login', { method: 'POST', body: Object.fromEntries(new FormData(f)) })); go(user.role === 'admin' ? 'adm-dash' : 'shop'); },
  register: async f => { setSession(await api('/auth/register', { method: 'POST', body: Object.fromEntries(new FormData(f)) })); go('shop'); },
  review: async f => { await api(`/products/${f.dataset.id}/reviews`, { method: 'POST', body: Object.fromEntries(new FormData(f)) }); toast('Review saved'); render(); },
  order: async f => {
    const body = Object.fromEntries(new FormData(f)); if (coupon) body.coupon = coupon.code;
    await api('/orders', { method: 'POST', body }); coupon = null; toast('Order placed'); go('orders');
  },
  profile: async f => { user = await api('/profile', { method: 'PUT', body: Object.fromEntries(new FormData(f)) }); toast('Profile saved'); render(); },
  product: async f => {
    await api(arg === 'new' ? '/admin/products' : '/admin/products/' + arg, { method: arg === 'new' ? 'POST' : 'PUT', form: new FormData(f) });
    toast('Product saved'); go('adm-prod');
  },
  cust: async f => {
    const body = Object.fromEntries(new FormData(f)); if (!body.password) delete body.password;
    await api(arg === 'new' ? '/admin/customers' : '/admin/customers/' + arg, { method: arg === 'new' ? 'POST' : 'PUT', body });
    toast('Customer saved'); go('adm-cust');
  },
  bc: async f => { await api('/admin/' + f.dataset.t, { method: 'POST', body: Object.fromEntries(new FormData(f)) }); render(); },
  cpn: async f => { await api('/admin/coupons', { method: 'POST', body: Object.fromEntries(new FormData(f)) }); render(); },
};
document.addEventListener('submit', e => {
  const f = e.target.closest('form[data-form]');
  if (!f) return;
  e.preventDefault();
  run(() => FORM[f.dataset.form](f));
});

/* ---------- start ---------- */
(async () => {
  if (token) { try { user = (await api('/auth/me')).user; } catch { token = null; } }
  go(user && user.role === 'admin' ? 'adm-dash' : 'shop');
})();
