const router = require('express').Router();
const bcrypt = require('bcryptjs');
const db = require('../db');
const { err, h, sign, auth } = require('../middleware');

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const pub = u => ({ id: u.id, name: u.name, email: u.email, role: u.role, phone: u.phone, address: u.address });

router.post('/register', h(async (req, res) => {
  const name = String(req.body.name || '').trim().slice(0, 100);
  const email = String(req.body.email || '').trim().toLowerCase();
  const password = String(req.body.password || '');
  if (!name) throw err(400, 'Name is required');
  if (!EMAIL.test(email)) throw err(400, 'Valid email is required');
  if (password.length < 8) throw err(400, 'Password must be at least 8 characters');
  if (db.prepare('SELECT 1 FROM users WHERE email=?').get(email)) throw err(409, 'Email already registered');
  const hash = await bcrypt.hash(password, 10);
  // public registration can only ever create customers
  const r = db.prepare("INSERT INTO users(name,email,password_hash,role) VALUES(?,?,?,'customer')").run(name, email, hash);
  const user = db.prepare('SELECT * FROM users WHERE id=?').get(r.lastInsertRowid);
  res.status(201).json({ token: sign(user), user: pub(user) });
}));

router.post('/login', h(async (req, res) => {
  const email = String(req.body.email || '').trim().toLowerCase();
  const user = db.prepare('SELECT * FROM users WHERE email=?').get(email);
  const ok = user && await bcrypt.compare(String(req.body.password || ''), user.password_hash);
  if (!ok) throw err(401, 'Invalid email or password');
  res.json({ token: sign(user), user: pub(user) });
}));

router.get('/me', auth, (req, res) => res.json({ user: req.user }));

module.exports = router;
