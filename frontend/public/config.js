// Base URL of the backend API.
//  ''                      -> same origin (Docker setup: nginx forwards /api and /uploads to the backend)
//  'http://localhost:3000' -> backend on another origin (also set CORS_ORIGIN in backend/.env)
window.API_BASE = '';
