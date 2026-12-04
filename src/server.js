require('dotenv').config();

if (!process.env.JWT_SECRET || process.env.JWT_SECRET.length < 32) {
  console.error('JWT_SECRET is missing or too short (min 32 characters). Set it in .env');
  process.exit(1);
}

const path = require('path');
const express = require('express');
const helmet = require('helmet');
const cors = require('cors');
const rateLimit = require('express-rate-limit');
const { UPLOAD_DIR } = require('./config');
const db = require('./db');

db.seed();

const app = express();
app.disable('x-powered-by');
app.use(helmet({
  contentSecurityPolicy: {
    directives: {
      ...helmet.contentSecurityPolicy.getDefaultDirectives(),
      'img-src': ["'self'", 'data:'],
      'upgrade-insecure-requests': null, // allow plain http (e.g. localhost); terminate TLS at your proxy
    },
  },
}));
if (process.env.CORS_ORIGIN) app.use(cors({ origin: process.env.CORS_ORIGIN.split(',').map(s => s.trim()) }));
app.use(express.json({ limit: '100kb' }));

app.use('/api/auth', rateLimit({ windowMs: 15 * 60 * 1000, limit: 100, standardHeaders: true, legacyHeaders: false }), require('./routes/auth'));
app.use('/api/admin', require('./routes/admin'));
app.use('/api', require('./routes/shop'));
app.use('/api', (req, res) => res.status(404).json({ error: 'Not found' }));

app.use('/uploads', express.static(UPLOAD_DIR, { index: false, dotfiles: 'deny' }));
app.use(express.static(path.join(__dirname, '..', 'public')));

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
app.listen(port, () => console.log(`Watch store running on http://localhost:${port}`));
