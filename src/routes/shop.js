const router = require('express').Router();
const db = require('../db');
const { err, h, auth, role } = require('../middleware');

const cust = [auth, role('customer')];
const str = (v, max = 200) => String(v || '').trim().slice(0, max);
const pid = req => { const n = parseInt(req.params.pid ?? req.params.id, 10); if (!n) throw err(400, 'Invalid id'); return n; };

const PRODUCT_SQL = `SELECT p.id,p.name,p.price,p.stock,p.description,b.name brand,c.name category,
  (SELECT path FROM product_images WHERE product_id=p.id ORDER BY id LIMIT 1) image,
  (SELECT ROUND(AVG(rating),1) FROM reviews WHERE product_id=p.id) rating,
  (SELECT COUNT(*) FROM reviews WHERE product_id=p.id) review_count
  FROM products p LEFT JOIN brands b ON b.id=p.brand_id LEFT JOIN categories c ON c.id=p.category_id`;

const withItems = rows => {
  const q = db.prepare('SELECT product_id,name,price,qty FROM order_items WHERE order_id=?');
  return rows.map(o => ({ ...o, items: q.all(o.id) }));
};

/* ---------- Public ---------- */
router.get('/health', (req, res) => res.json({ ok: true }));
router.get('/brands', (req, res) => res.json(db.prepare('SELECT name FROM brands ORDER BY name').all().map(r => r.name)));
router.get('/categories', (req, res) => res.json(db.prepare('SELECT name FROM categories ORDER BY name').all().map(r => r.name)));

router.get('/products', h((req, res) => {
  const w = [], a = [], { q, brand, category, min, max } = req.query;
  if (q) { w.push('p.name LIKE ?'); a.push(`%${str(q, 80)}%`); }
  if (brand) { w.push('b.name=?'); a.push(str(brand, 60)); }
  if (category) { w.push('c.name=?'); a.push(str(category, 60)); }
  if (min !== undefined && min !== '' && !isNaN(min)) { w.push('p.price>=?'); a.push(+min); }
  if (max !== undefined && max !== '' && !isNaN(max)) { w.push('p.price<?'); a.push(+max); }
  res.json(db.prepare(`${PRODUCT_SQL} ${w.length ? 'WHERE ' + w.join(' AND ') : ''} ORDER BY p.id DESC`).all(...a));
}));

router.get('/products/:id', h((req, res) => {
  const p = db.prepare(`${PRODUCT_SQL} WHERE p.id=?`).get(pid(req));
  if (!p) throw err(404, 'Product not found');
  p.images = db.prepare('SELECT id,path FROM product_images WHERE product_id=? ORDER BY id').all(p.id);
  p.reviews = db.prepare(`SELECT r.id,r.rating,r.comment,r.created_at,u.name FROM reviews r JOIN users u ON u.id=r.user_id
    WHERE r.product_id=? ORDER BY r.id DESC`).all(p.id);
  res.json(p);
}));

/* ---------- Customer only ---------- */
router.get('/profile', ...cust, (req, res) => res.json(req.user));
router.put('/profile', ...cust, h((req, res) => {
  const name = str(req.body.name, 100);
  if (!name) throw err(400, 'Name is required');
  db.prepare('UPDATE users SET name=?,phone=?,address=? WHERE id=?').run(name, str(req.body.phone, 30), str(req.body.address, 300), req.user.id);
  res.json(db.prepare('SELECT id,name,email,role,phone,address FROM users WHERE id=?').get(req.user.id));
}));

// Cart
router.get('/cart', ...cust, (req, res) => res.json(db.prepare(`SELECT p.id product_id,p.name,p.price,p.stock,c.qty,
  (SELECT path FROM product_images WHERE product_id=p.id ORDER BY id LIMIT 1) image
  FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=?`).all(req.user.id)));
router.put('/cart/:pid', ...cust, h((req, res) => {
  const p = db.prepare('SELECT id,stock FROM products WHERE id=?').get(pid(req));
  const qty = parseInt(req.body.qty, 10);
  if (!p) throw err(404, 'Product not found');
  if (!Number.isInteger(qty) || qty < 1) throw err(400, 'Invalid quantity');
  if (qty > p.stock) throw err(409, `Only ${p.stock} in stock`);
  db.prepare('INSERT INTO cart_items(user_id,product_id,qty) VALUES(?,?,?) ON CONFLICT(user_id,product_id) DO UPDATE SET qty=excluded.qty')
    .run(req.user.id, p.id, qty);
  res.json({ ok: true });
}));
router.delete('/cart/:pid', ...cust, h((req, res) => {
  db.prepare('DELETE FROM cart_items WHERE user_id=? AND product_id=?').run(req.user.id, pid(req));
  res.json({ ok: true });
}));

// Wishlist (POST toggles)
router.get('/wishlist', ...cust, (req, res) => res.json(db.prepare(
  `${PRODUCT_SQL} WHERE p.id IN (SELECT product_id FROM wishlist WHERE user_id=?)`).all(req.user.id)));
router.post('/wishlist/:pid', ...cust, h((req, res) => {
  const id = pid(req);
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(id)) throw err(404, 'Product not found');
  const del = db.prepare('DELETE FROM wishlist WHERE user_id=? AND product_id=?').run(req.user.id, id);
  if (!del.changes) db.prepare('INSERT INTO wishlist(user_id,product_id) VALUES(?,?)').run(req.user.id, id);
  res.json({ wished: !del.changes });
}));

// Coupons
router.post('/coupons/validate', ...cust, h((req, res) => {
  const c = db.prepare('SELECT code,percent FROM coupons WHERE code=? AND active=1').get(str(req.body.code, 40).toUpperCase());
  if (!c) throw err(404, 'Invalid or inactive coupon');
  res.json(c);
}));

// Orders – prices, discount and stock are always computed on the server
router.post('/orders', ...cust, h((req, res) => {
  const b = req.body, name = str(b.name, 100), phone = str(b.phone, 30), address = str(b.address, 300);
  if (!name || !phone || !address) throw err(400, 'Name, phone and address are required');
  if (!['COD', 'Online'].includes(b.payment_method)) throw err(400, 'Invalid payment method');
  const id = db.transaction(() => {
    const items = db.prepare(`SELECT p.id,p.name,p.price,c.qty FROM cart_items c JOIN products p ON p.id=c.product_id WHERE c.user_id=?`).all(req.user.id);
    if (!items.length) throw err(400, 'Cart is empty');
    const dec = db.prepare('UPDATE products SET stock=stock-? WHERE id=? AND stock>=?');
    let sub = 0;
    for (const i of items) {
      if (dec.run(i.qty, i.id, i.qty).changes === 0) throw err(409, `Not enough stock for ${i.name}`);
      sub += i.price * i.qty;
    }
    let disc = 0, code = null;
    if (b.coupon) {
      const c = db.prepare('SELECT code,percent FROM coupons WHERE code=? AND active=1').get(str(b.coupon, 40).toUpperCase());
      if (!c) throw err(400, 'Invalid or inactive coupon');
      disc = Math.round(sub * c.percent) / 100; code = c.code;
    }
    const r = db.prepare(`INSERT INTO orders(user_id,name,phone,address,subtotal,discount,total,coupon,payment_method)
      VALUES(?,?,?,?,?,?,?,?,?)`).run(req.user.id, name, phone, address, sub, disc, sub - disc, code, b.payment_method);
    const ins = db.prepare('INSERT INTO order_items(order_id,product_id,name,price,qty) VALUES(?,?,?,?,?)');
    items.forEach(i => ins.run(r.lastInsertRowid, i.id, i.name, i.price, i.qty));
    db.prepare('DELETE FROM cart_items WHERE user_id=?').run(req.user.id);
    return r.lastInsertRowid;
  })();
  res.status(201).json({ id });
}));

router.get('/orders', ...cust, (req, res) =>
  res.json(withItems(db.prepare('SELECT * FROM orders WHERE user_id=? ORDER BY id DESC').all(req.user.id))));

router.post('/orders/:id/cancel', ...cust, h((req, res) => {
  db.transaction(() => {
    const o = db.prepare('SELECT * FROM orders WHERE id=? AND user_id=?').get(pid(req), req.user.id); // own orders only
    if (!o) throw err(404, 'Order not found');
    if (o.status !== 'Pending') throw err(409, 'Only pending orders can be cancelled');
    db.prepare("UPDATE orders SET status='Cancelled' WHERE id=?").run(o.id);
    const restore = db.prepare('UPDATE products SET stock=stock+? WHERE id=?');
    db.prepare('SELECT product_id,qty FROM order_items WHERE order_id=?').all(o.id).forEach(i => restore.run(i.qty, i.product_id));
  })();
  res.json({ ok: true });
}));

// Reviews (one per customer per product, can be edited)
router.post('/products/:id/reviews', ...cust, h((req, res) => {
  const id = pid(req), rating = parseInt(req.body.rating, 10);
  if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(id)) throw err(404, 'Product not found');
  if (!(rating >= 1 && rating <= 5)) throw err(400, 'Rating must be 1-5');
  db.prepare(`INSERT INTO reviews(product_id,user_id,rating,comment) VALUES(?,?,?,?)
    ON CONFLICT(product_id,user_id) DO UPDATE SET rating=excluded.rating,comment=excluded.comment`)
    .run(id, req.user.id, rating, str(req.body.comment, 1000));
  res.status(201).json({ ok: true });
}));

module.exports = router;
