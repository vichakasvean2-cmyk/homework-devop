# Chronos Watch Store – Watch Selling Management System

Express + SQLite (back end), vanilla JS single-page app (front end), JWT auth with role-based authorization (`admin`, `customer`).

## Run with Docker
```bash
cp .env.example .env        # then edit JWT_SECRET and ADMIN_PASSWORD
docker compose up --build -d
# open http://localhost:3000
```
Data (database + uploaded images) is kept in the `watch_data` volume.

## Run locally (Node 20+)
```bash
cp .env.example .env
npm install
npm start
```

## Default admin
Created on first start from `ADMIN_EMAIL` / `ADMIN_PASSWORD` in `.env`.
Customers register themselves from the website.

## API overview
| Area | Endpoints |
|---|---|
| Auth | `POST /api/auth/register`, `POST /api/auth/login`, `GET /api/auth/me` |
| Public | `GET /api/products?q=&brand=&category=&min=&max=`, `GET /api/products/:id`, `GET /api/brands`, `GET /api/categories` |
| Customer | `/api/cart`, `/api/wishlist`, `/api/orders`, `/api/orders/:id/cancel`, `/api/products/:id/reviews`, `/api/profile`, `/api/coupons/validate` |
| Admin (`/api/admin`) | `stats`, `products`, `images`, `brands`, `categories`, `customers`, `orders`, `coupons`, `reviews` |

## Security notes
- Passwords hashed with bcrypt; JWT secret required at startup.
- Role is re-read from the database on every request (not trusted from the token).
- Prices, totals and stock are always calculated on the server.
- Helmet headers, login rate limiting, upload type/size limits, parameterized SQL.
- Put the app behind HTTPS (e.g. Caddy, Nginx, or a cloud load balancer) in production.
