const jwt = require('jsonwebtoken');
const db = require('./db');

const err = (status, message) => Object.assign(new Error(message), { status });
// wraps sync/async route handlers so errors reach the error handler
const h = fn => (req, res, next) => Promise.resolve().then(() => fn(req, res, next)).catch(next);

const sign = u => jwt.sign({ id: u.id }, process.env.JWT_SECRET, { expiresIn: process.env.JWT_EXPIRES || '7d' });

// Authentication: valid token + user still exists. Role is read from the DB, never from the token.
const auth = (req, res, next) => {
  const hdr = req.headers.authorization || '';
  const token = hdr.startsWith('Bearer ') ? hdr.slice(7) : null;
  if (!token) return res.status(401).json({ error: 'Login required' });
  try {
    const p = jwt.verify(token, process.env.JWT_SECRET);
    const u = db.prepare('SELECT id,name,email,role,phone,address FROM users WHERE id=?').get(p.id);
    if (!u) throw new Error('no user');
    req.user = u;
    next();
  } catch {
    res.status(401).json({ error: 'Invalid or expired session' });
  }
};

// Authorization: restrict to a role
const role = r => (req, res, next) =>
  req.user && req.user.role === r ? next() : res.status(403).json({ error: 'Access denied' });

module.exports = { err, h, sign, auth, role };
