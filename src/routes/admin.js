const router = require('express').Router();
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const bcrypt = require('bcryptjs');
const multer = require('multer');
const db = require('../db');
const { err, h, auth, role } = require('../middleware');
const { UPLOAD_DIR } = require('../config');

// Every route in this file requires a logged-in ADMIN
router.use(auth, role('admin'));

const str = (v, max = 200) => String(v || '').trim().slice(0, max);
const idp = req => { const n = parseInt(req.params.id, 10); if (!n) throw err(400, 'Invalid id'); return n; };

/* ---------- Image upload ---------- */
const EXT = { 'image/jpeg': '.jpg', 'image/png': '.png', 'image/webp': '.webp' };
const up = multer({
  storage: multer.diskStorage({
    destination: (r, f, cb) => cb(null, UPLOAD_DIR),
    filename: (r, f, cb) => cb(null, crypto.randomBytes(12).toString('hex') + EXT[f.mimetype]),
  }),
  limits: { fileSize: 5 * 1024 * 1024, files: 8 },
  fileFilter: (r, f, cb) => EXT[f.mimetype] ? cb(null, true) : cb(err(400, 'Only JPG, PNG or WEBP images are allowed')),
});
const unlink = p => fs.unlink(path.join(UPLOAD_DIR, path.basename(p)), () => {});
const cleanup = files => (files || []).forEach(f => fs.unlink(f.path, () => {}));
const addImages = (productId, files) => {
  const ins = db.prepare('INSERT INTO product_images(product_id,path) VALUES(?,?)');
  (files || []).forEach(f => ins.run(productId, '/uploads/' + f.filename));
};

/* ---------- Dashboard & reports ---------- */
router.get('/stats', h((req, res) => {
  const fmt = { day: '%Y-%m-%d', week: '%Y-W%W', month: '%Y-%m' }[req.query.period] || '%Y-%m-%d';
  res.json({
    revenue: db.prepare("SELECT COALESCE(SUM(total),0) v FROM orders WHERE status!='Cancelled'").get().v,
    orders: db.prepare('SELECT COUNT(*) v FROM orders').get().v,
    customers: db.prepare("SELECT COUNT(*) v FROM users WHERE role='customer'").get().v,
    lowStock: db.prepare('SELECT COUNT(*) v FROM products WHERE stock<3').get().v,
    best: db.prepare(`SELECT oi.name,SUM(oi.qty) sold FROM order_items oi JOIN orders o ON o.id=oi.order_id
      WHERE o.status!='Cancelled' GROUP BY oi.product_id,oi.name ORDER BY sold DESC LIMIT 5`).all(),
    report: db.prepare(`SELECT strftime(?,created_at) period,COUNT(*) orders,SUM(total) revenue FROM orders
      WHERE status!='Cancelled' GROUP BY period ORDER BY period DESC LIMIT 30`).all(fmt),
  });
}));

/* ---------- Products ---------- */
const prodBody = b => {
  const o = { name: str(b.name, 150), price: Number(b.price), stock: parseInt(b.stock, 10), description: String(b.description || '').slice(0, 3000) };
  if (!o.name) throw err(400, 'Name is required');
  if (!(o.price >= 0)) throw err(400, 'Invalid price');
  if (!Number.isInteger(o.stock) || o.stock < 0) throw err(400, 'Invalid stock');
  return o;
};

router.post('/products', up.array('images', 8), h((req, res) => {
  try {
    const o = prodBody(req.body);
    const id = db.transaction(() => {
      const r = db.prepare('INSERT INTO products(name,brand_id,category_id,price,stock,description) VALUES(?,?,?,?,?,?)')
        .run(o.name, db.named('brands', req.body.brand), db.named('categories', req.body.category), o.price, o.stock, o.description);
      addImages(r.lastInsertRowid, req.files);
      return r.lastInsertRowid;
    })();
    res.status(201).json({ id });
  } catch (e) { cleanup(req.files); throw e; }
}));

router.put('/products/:id', up.array('images', 8), h((req, res) => {
  try {
    const id = idp(req), o = prodBody(req.body);
    if (!db.prepare('SELECT 1 FROM products WHERE id=?').get(id)) throw err(404, 'Product not found');
    db.transaction(() => {
      db.prepare('UPDATE products SET name=?,brand_id=?,category_id=?,price=?,stock=?,description=? WHERE id=?')
        .run(o.name, db.named('brands', req.body.brand), db.named('categories', req.body.category), o.price, o.stock, o.description, id);
      addImages(id, req.files);
    })();
    res.json({ ok: true });
  } catch (e) { cleanup(req.files); throw e; }
}));

router.patch('/products/:id/stock', h((req, res) => {
  const stock = parseInt(req.body.stock, 10);
  if (!Number.isInteger(stock) || stock < 0) throw err(400, 'Invalid stock');
  db.prepare('UPDATE products SET stock=? WHERE id=?').run(stock, idp(req));
  res.json({ ok: true });
}));

router.delete('/products/:id', h((req, res) => {
  const id = idp(req);
  const imgs = db.prepare('SELECT path FROM product_images WHERE product_id=?').all(id);
  db.prepare('DELETE FROM products WHERE id=?').run(id);
  imgs.forEach(i => unlink(i.path));
  res.json({ ok: true });
}));

router.delete('/images/:id', h((req, res) => {
  const img = db.prepare('SELECT * FROM product_images WHERE id=?').get(idp(req));
  if (!img) throw err(404, 'Image not found');
  db.prepare('DELETE FROM product_images WHERE id=?').run(img.id);
  unlink(img.path);
  res.json({ ok: true });
}));

/* ---------- Brands & categories ---------- */
for (const [route, table, col] of [['brands', 'brands', 'brand_id'], ['categories', 'categories', 'category_id']]) {
  router.get('/' + route, (req, res) => res.json(db.prepare(
    `SELECT t.id,t.name,(SELECT COUNT(*) FROM products WHERE ${col}=t.id) products FROM ${table} t ORDER BY t.name`).all()));
  router.post('/' + route, h((req, res) => {
    if (!str(req.body.name, 60)) throw err(400, 'Name is required');
    db.named(table, req.body.name);
    res.status(201).json({ ok: true });
  }));
  router.put('/' + route + '/:id', h((req, res) => {
    const name = str(req.body.name, 60);
    if (!name) throw err(400, 'Name is required');
    db.prepare(`UPDATE ${table} SET name=? WHERE id=?`).run(name, idp(req));
    res.json({ ok: true });
  }));
  router.delete('/' + route + '/:id', h((req, res) => {
    const id = idp(req);
    if (db.prepare(`SELECT 1 FROM products WHERE ${col}=?`).get(id)) throw err(409, 'Still used by products');
    db.prepare(`DELETE FROM ${table} WHERE id=?`).run(id);
    res.json({ ok: true });
  }));
}

/* ---------- Customers ---------- */
router.get('/customers', (req, res) => {
  const q = `%${str(req.query.q, 80)}%`;
  res.json(db.prepare(`SELECT id,name,email,phone,address,created_at FROM users
    WHERE role='customer' AND (name LIKE ? OR email LIKE ?) ORDER BY id DESC`).all(q, q));
});
router.post('/customers', h(async (req, res) => {
  const b = req.body, email = str(b.email, 120).toLowerCase();
  if (!str(b.name, 100) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err(400, 'Valid name and email are required');
  if (String(b.password || '').length < 8) throw err(400, 'Password must be at least 8 characters');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw err(409, 'Email already used');
  db.prepare("INSERT INTO users(name,email,password_hash,role,phone,address) VALUES(?,?,?,'customer',?,?)")
    .run(str(b.name, 100), email, await bcrypt.hash(b.password, 10), str(b.phone, 30), str(b.address, 300));
  res.status(201).json({ ok: true });
}));
router.put('/customers/:id', h(async (req, res) => {
  const b = req.body, id = idp(req), email = str(b.email, 120).toLowerCase();
  if (!db.prepare("SELECT 1 FROM users WHERE id=? AND role='customer'").get(id)) throw err(404, 'Customer not found');
  if (!str(b.name, 100) || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw err(400, 'Valid name and email are required');
  if (db.prepare('SELECT 1 FROM users WHERE email=? AND id!=?').get(email, id)) throw err(409, 'Email already used');
  db.prepare('UPDATE users SET name=?,email=?,phone=?,address=? WHERE id=?').run(str(b.name, 100), email, str(b.phone, 30), str(b.address, 300), id);
  if (b.password) {
    if (String(b.password).length < 8) throw err(400, 'Password must be at least 8 characters');
    db.prepare('UPDATE users SET password_hash=? WHERE id=?').run(await bcrypt.hash(b.password, 10), id);
  }
  res.json({ ok: true });
}));
router.delete('/customers/:id', h((req, res) => {
  db.prepare("DELETE FROM users WHERE id=? AND role='customer'").run(idp(req)); // admins can never be deleted here
  res.json({ ok: true });
}));

/* ---------- Orders ---------- */
const STATUS = ['Pending', 'Confirmed', 'Processing', 'Shipped', 'Delivered', 'Cancelled'];
router.get('/orders', h((req, res) => {
  const s = req.query.status;
  const rows = db.prepare(`SELECT o.*,u.email FROM orders o LEFT JOIN users u ON u.id=o.user_id
    ${s ? 'WHERE o.status=?' : ''} ORDER BY o.id DESC`).all(...(s ? [s] : []));
  const q = db.prepare('SELECT name,price,qty FROM order_items WHERE order_id=?');
  res.json(rows.map(o => ({ ...o, items: q.all(o.id) })));
}));
router.patch('/orders/:id', h((req, res) => {
  const { status, payment_status } = req.body;
  db.transaction(() => {
    const o = db.prepare('SELECT * FROM orders WHERE id=?').get(idp(req));
    if (!o) throw err(404, 'Order not found');
    if (payment_status !== undefined) {
      if (!['Paid', 'Unpaid'].includes(payment_status)) throw err(400, 'Invalid payment status');
      db.prepare('UPDATE orders SET payment_status=? WHERE id=?').run(payment_status, o.id);
    }
    if (status !== undefined && status !== o.status) {
      if (!STATUS.includes(status)) throw err(400, 'Invalid status');
      if (o.status === 'Cancelled') throw err(409, 'Cancelled orders cannot be reopened');
      if (status === 'Cancelled') {
        const restore = db.prepare('UPDATE products SET stock=stock+? WHERE id=?');
        db.prepare('SELECT product_id,qty FROM order_items WHERE order_id=?').all(o.id).forEach(i => restore.run(i.qty, i.product_id));
      }
      db.prepare('UPDATE orders SET status=? WHERE id=?').run(status, o.id);
    }
  })();
  res.json({ ok: true });
}));

/* ---------- Coupons / promotions ---------- */
router.get('/coupons', (req, res) => res.json(db.prepare('SELECT * FROM coupons ORDER BY id DESC').all()));
router.post('/coupons', h((req, res) => {
  const code = str(req.body.code, 40).toUpperCase(), percent = parseInt(req.body.percent, 10);
  if (!/^[A-Z0-9_-]{3,40}$/.test(code)) throw err(400, 'Code: 3-40 letters, numbers, - or _');
  if (!(percent >= 1 && percent <= 90)) throw err(400, 'Percent must be 1-90');
  db.prepare('INSERT INTO coupons(code,percent) VALUES(?,?)').run(code, percent);
  res.status(201).json({ ok: true });
}));
router.patch('/coupons/:id', h((req, res) => {
  db.prepare('UPDATE coupons SET active=? WHERE id=?').run(req.body.active ? 1 : 0, idp(req));
  res.json({ ok: true });
}));
router.delete('/coupons/:id', h((req, res) => {
  db.prepare('DELETE FROM coupons WHERE id=?').run(idp(req));
  res.json({ ok: true });
}));

/* ---------- Reviews ---------- */
router.get('/reviews', (req, res) => res.json(db.prepare(`SELECT r.id,r.rating,r.comment,r.created_at,p.name product,u.name customer
  FROM reviews r JOIN products p ON p.id=r.product_id JOIN users u ON u.id=r.user_id ORDER BY r.id DESC`).all()));
router.delete('/reviews/:id', h((req, res) => {
  db.prepare('DELETE FROM reviews WHERE id=?').run(idp(req));
  res.json({ ok: true });
}));

module.exports = router;
