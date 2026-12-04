require('dotenv').config();

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET is missing or too short (min 32 characters). Set it in .env');
  process.exit(1);
}

const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { UPLOAD_DIR } = require('./config');
const db = require('./db');

db.seed();

const app = express();
app.disable('x-powered-by');
// Set TRUST_PROXY=1 when running behind nginx / a load balancer (needed for correct client IPs)
if (process.env.TRUST_PROXY) app.set('trust proxy', Number(process.env.TRUST_PROXY));

app.use(helmet({ crossOriginResourcePolicy: { policy: 'cross-origin' } })); // images may be shown by a frontend on another origin
if (process.env.CORS_ORIGIN) app.use(cors({ origin: process.env.CORS_ORIGIN.split(',').map(s => s.trim()) }));
app.use(express.json({ limit: '100kb' }));

app.get('/', (req, res) => res.json({ name: 'Watch store API', health: '/api/health' }));
app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: true, legacyHeaders: false }), require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/shop'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));
app.use('/uploads', express.static(UPLOAD_DIR, { index: false, dotfiles: 'deny' }));

// eslint-disable-next-line no-unused-vars
app.use((e, req, res, next) => {
  let status = e.status || 500, message = e.message;
  if (e.name === 'MulterError') status = 400;
  else if (e.type === 'entity.parse.failed') { status = 400; message = 'Invalid JSON'; }
  else if (String(e.code || '').startsWith('SQLITE_CONSTRAINT')) { status = 409; message = 'Conflict: duplicate or invalid data'; }
  else if (status === 500) { console.error(e); message = 'Server error'; }
  res.status(status).json({ error: message });
});

const port = process.env.PORT || 3000;
app.listen(port, () => console.log(`API running on http://localhost:${port}`));
