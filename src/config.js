const path = require('path');
const fs = require('fs');
const UPLOAD_DIR = path.resolve(process.env.UPLOAD_DIR || './data/uploads');
fs.mkdirSync(UPLOAD_DIR, { recursive: true });
module.exports = { UPLOAD_DIR };
