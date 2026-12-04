const Database = require('better-sqlite3');
const bcrypt = require('bcryptjs');
const path = require('path');
const fs = require('fs');

const file = path.resolve(process.env.DB_PATH || './data/watch.db');
fs.mkdirSync(path.dirname(file), { recursive: true });
const db = new Database(file);
db.pragma('journal_mode = WAL');
db.pragma('foreign_keys = ON');

db.exec(`
CREATE TABLE IF NOT EXISTS users(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL, email TEXT UNIQUE NOT NULL,
  password_hash TEXT NOT NULL, role TEXT NOT NULL DEFAULT 'customer' CHECK(role IN ('admin','customer')),
  phone TEXT DEFAULT '', address TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS brands(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS categories(id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT UNIQUE NOT NULL);
CREATE TABLE IF NOT EXISTS products(
  id INTEGER PRIMARY KEY AUTOINCREMENT, name TEXT NOT NULL,
  brand_id INTEGER REFERENCES brands(id), category_id INTEGER REFERENCES categories(id),
  price REAL NOT NULL CHECK(price >= 0), stock INTEGER NOT NULL DEFAULT 0 CHECK(stock >= 0),
  description TEXT DEFAULT '', created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS product_images(
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, path TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS cart_items(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  qty INTEGER NOT NULL CHECK(qty > 0), PRIMARY KEY(user_id, product_id));
CREATE TABLE IF NOT EXISTS wishlist(
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE, PRIMARY KEY(user_id, product_id));
CREATE TABLE IF NOT EXISTS coupons(
  id INTEGER PRIMARY KEY AUTOINCREMENT, code TEXT UNIQUE NOT NULL,
  percent INTEGER NOT NULL CHECK(percent BETWEEN 1 AND 90), active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS orders(
  id INTEGER PRIMARY KEY AUTOINCREMENT, user_id INTEGER REFERENCES users(id) ON DELETE SET NULL,
  name TEXT, phone TEXT, address TEXT, subtotal REAL, discount REAL, total REAL, coupon TEXT,
  status TEXT NOT NULL DEFAULT 'Pending', payment_method TEXT, payment_status TEXT NOT NULL DEFAULT 'Unpaid',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS order_items(
  id INTEGER PRIMARY KEY AUTOINCREMENT, order_id INTEGER NOT NULL REFERENCES orders(id) ON DELETE CASCADE,
  product_id INTEGER, name TEXT, price REAL, qty INTEGER);
CREATE TABLE IF NOT EXISTS reviews(
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL REFERENCES products(id) ON DELETE CASCADE,
  user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  rating INTEGER NOT NULL CHECK(rating BETWEEN 1 AND 5), comment TEXT DEFAULT '',
  created_at TEXT DEFAULT CURRENT_TIMESTAMP, UNIQUE(product_id, user_id));
`);

// get-or-create a brand/category by name (table name is always an internal constant)
db.named = (table, name) => {
  name = String(name || '').trim().slice(0, 60);
  if (!name) return null;
  db.prepare(`INSERT OR IGNORE INTO ${table}(name) VALUES(?)`).run(name);
  return db.prepare(`SELECT id FROM ${table} WHERE name=?`).get(name).id;
};

db.seed = () => {
  if (!db.prepare("SELECT 1 FROM users WHERE role='admin'").get()) {
    const pw = process.env.ADMIN_PASSWORD;
    if (!pw || pw.length < 8) throw new Error('ADMIN_PASSWORD (8+ characters) is required to create the first admin');
    db.prepare('INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,?)').run(
      process.env.ADMIN_NAME || 'Admin', (process.env.ADMIN_EMAIL || 'admin@watch.com').toLowerCase(), bcrypt.hashSync(pw, 10), 'admin');
    console.log('First admin account created');
  }
  if (process.env.SEED_DEMO === 'true' && !db.prepare('SELECT 1 FROM products').get()) {
    const items = [
      ['Submariner Date 126610LN', 'Rolex', 'Diver', 10250, 3, '41mm Oystersteel automatic diver with a black Cerachrom bezel, Calibre 3235 movement and 300m water resistance.'],
      ['Speedmaster Moonwatch Professional', 'Omega', 'Chronograph', 7600, 4, '42mm hand-wound chronograph, the first watch worn on the Moon during Apollo 11 in 1969.'],
      ['5 Sports SRPD', 'Seiko', 'Casual', 295, 15, '42.5mm automatic with the 4R36 movement, day-date display and 100m water resistance.'],
      ['G-Shock GA-2100', 'Casio', 'Casual', 110, 30, 'Slim octagonal-bezel G-Shock with carbon core guard structure and 200m water resistance.'],
      ['PRX Powermatic 80', 'Tissot', 'Dress', 725, 10, '40mm automatic with an integrated steel bracelet, 80-hour power reserve and 100m water resistance.'],
      ['Promaster Diver BN0150', 'Citizen', 'Diver', 395, 12, '44mm solar-powered Eco-Drive diver rated to 200m, no battery changes needed.'],
      ['Khaki Field Mechanical H69439931', 'Hamilton', 'Field', 550, 8, '38mm hand-wound field watch with an 80-hour power reserve and military-inspired design.'],
      ['F-91W', 'Casio', 'Digital', 20, 50, 'Iconic digital quartz watch from 1989 with alarm, stopwatch and daily chime.'],
    ];
    const ins = db.prepare('INSERT INTO products(name,brand_id,category_id,price,stock,description) VALUES(?,?,?,?,?,?)');
    db.transaction(() => {
      items.forEach(([n, b, c, p, s, d]) => ins.run(n, db.named('brands', b), db.named('categories', c), p, s, d));
      db.prepare("INSERT OR IGNORE INTO coupons(code,percent) VALUES('WELCOME10',10)").run();
    })();
    console.log('Demo products added');
  }
};

module.exports = db;
