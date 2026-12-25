# Bechedaw.com — API Server

Backend API for **Bechedaw.com**, a marketplace for pre-owned goods in Bangladesh (currency: **BDT**). The frontend is a separate Next.js app that runs **Better Auth**; this server verifies Better Auth JWTs via JWKS and owns all marketplace data in MongoDB.

- **Live Client API:**  
- **Live Server API:**  
- **Client repo:**  — <https://github.com/arfanur04/m64a10-bechedaw-client>
- **Server repo:**  — <https://github.com/arfanur04/m64a10-bechedaw-server>

## Features

- **Roles:** `admin`, `user` (buyer), `seller` — read from the database on every request, never from the token/body. Banned users get `403`.
- **Auth:** Better Auth (MongoDB adapter, JWT plugin) in Next.js issues tokens; this server verifies `Authorization: Bearer <jwt>` with `jose` against the JWKS URL (issuer + audience checked), then loads the user from the `users` collection.
- **Public:** categories; listing search (title/description), filters (category, min/max price, condition, location), sort (price asc/desc, newest, views), pagination — all in MongoDB; listing details (atomic view count); featured listings; testimonials from reviews.
- **Buyer:** profile, wishlist, orders, confirm delivery (only after shipped), one review per delivered order, receipt data, refund request, seller application.
- **Approved seller:** own listing CRUD (new = `pending`), soft delete, no price change while an order is in progress, sales, mark shipped. Cannot buy own listing.
- **Admin:** users (search/ban/promote), seller applications, listings (approve/reject/feature/remove), category CRUD (delete blocked when listings exist), orders, Stripe refunds, transactions, reviews.
- **Payments:** Stripe Checkout Sessions (test mode). Price always read from DB (`amount × 100`, currency `bdt`); atomic listing reservation; raw-body webhook mounted before `express.json`; idempotent `fulfillOrder()`; expiry/failure releases the listing.
- **Notifications:** listing decision, application decision, new order, payment success, order status, refund, review.
- **Analytics:** buyer/seller/admin dashboards built only from aggregation pipelines (`$match/$group/$lookup/$project/$sort`) — totals, monthly revenue, order/listing trends, status splits, popular categories, application counts and approval trends. Scoped to the requesting user.
- **AI assistant:** `POST /assistant/chat` (rate-limited). Extracts filters, queries only `active` listings, sends Gemini only safe fields (id, title, price, condition, location, category) plus a short FAQ, and returns the reply with matched listing ids. Friendly fallback on Gemini errors/timeouts.
- **Uploads:** listing images and NID documents to Cloudinary via Multer memory storage (type/size checked). NIDs use authenticated (private) delivery and are only exposed through admin endpoints.

## Test credentials (register via Better Auth first)

Accounts are **registered in the Next.js app through Better Auth**; then `npm run seed` sets their roles by email. Suggested demo credentials to use at signup:

| Role   | Email                                        | Password (set at signup) |
| ------ | -------------------------------------------- | ------------------------ |
| Admin  | `admin@bechedaw.com` (or your `ADMIN_EMAIL`) | `Demo@1234`              |
| Seller | `seller@bechedaw.com`                        | `Demo@1234`              |
| Buyer  | `buyer@bechedaw.com`                         | `Demo@1234`              |

The seed can also create the demo user documents directly when they do not exist yet (useful for inspecting seeded data), but in a real deployment register via Better Auth first, then run the seed.

Responses: `{ success, message, data, meta? }`. Errors: `{ success: false, message, errors? }`.

## Better Auth frontend settings (required)

In the Next.js app's `auth.ts`:

```ts
import { betterAuth } from 'better-auth';
import { mongodbAdapter } from 'better-auth/adapters/mongodb';
import { jwt } from 'better-auth/plugins';
import { MongoClient } from 'mongodb';

const client = new MongoClient(process.env.MONGODB_URI!);
const db = client.db(process.env.MONGODB_DB ?? 'm64a10-bechedaw'); // same MONGODB_DB as this server's env

export const auth = betterAuth({
  database: mongodbAdapter(db),
  advanced: {
    database: {
      // Mongo ObjectId hex ids so this API server can look users up by _id.
      generateId: () => new ObjectId().toHexString(),
    },
  },
  user: {
    modelName: 'users',
    additionalFields: {
      role: {
        type: ['admin', 'user', 'seller'],
        required: false,
        defaultValue: 'user',
        input: false,
      },
      sellerStatus: {
        type: ['none', 'pending', 'approved', 'rejected'],
        required: false,
        defaultValue: 'none',
        input: false,
      },
      isBanned: { type: 'boolean', required: false, defaultValue: false, input: false },
    },
  },
  plugins: [jwt()], // JWKS served at /api/auth/jwks; iss/aud default to your base URL
});
```

Client side: add `jwtClient()` and call `authClient.token()` to get a JWT (15-min expiry by default), then send `Authorization: Bearer <token>` to this API. A user who picks "Sell" at signup calls `POST /api/v1/users/onboarding` here, which sets `role: seller` + `sellerStatus: pending` (it can never grant `admin`). Set this server's env: `BETTER_AUTH_URL` = your frontend URL, `BETTER_AUTH_JWKS_URL` = `${BETTER_AUTH_URL}/api/auth/jwks`.

## Setup

Requirements: Node LTS (≥ 20), MongoDB Atlas (replica set — transactions are used) or a local replica set.

```bash
npm install
cp .env.example .env   # fill in real values; never commit .env
npm run seed           # categories + demo listings; sets demo roles by email
npm run dev            # http://localhost:5000/api/v1/health
```

Set `MONGODB_DB=m64a10-bechedaw` (same value as the Next.js client’s env) — the client’s Better Auth runs against this database, and this server reads the same `users` collection, so both apps must agree on the name.

Stripe test mode: point a webhook endpoint at `https://<your-domain>/api/v1/payments/webhook` (events: `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.expired`, `payment_intent.payment_failed`) or use the Stripe CLI locally (`stripe listen --forward-to localhost:5000/api/v1/payments/webhook`). Test card: `4242 4242 4242 4242`.

## Scripts

| Script                        | Description                                      |
| ----------------------------- | ------------------------------------------------ |
| `npm run dev`                 | Dev server with tsx watch                        |
| `npm run build` / `npm start` | Compile and run                                  |
| `npm run typecheck`           | TypeScript strict check                          |
| `npm test`                    | Vitest suite (mongodb-memory-server replica set) |
| `npm run lint`                | ESLint                                           |
| `npm run format`              | Prettier                                         |
| `npm run seed`                | Seed categories, demo users/roles, demo listings |

## Packages

Runtime: `express` 5, `mongoose`, `zod`, `jose`, `stripe`, `@google/genai`, `cloudinary`, `multer` (memory), `helmet`, `cors`, `express-rate-limit`, `pino`/`pino-http`, `dotenv`. Dev: `typescript`, `tsx`, `vitest`, `supertest`, `mongodb-memory-server` (replica set), `eslint`, `prettier`.

## Deployment (Vercel)

This service is Vercel-ready: the DB connection is cached on `globalThis`, `src/server.ts` exports the Express app and only listens when run directly, no in-memory state matters, and no local disk writes occur. `vercel.json` rewrites all traffic to `src/server.ts`. Set every `.env.example` variable in the Vercel project (production values), allow only `CLIENT_URL` in CORS, and register the production webhook URL with Stripe.

## Endpoint table

Auth column: 🌐 public · 🔒 any authenticated user · 🛡 approved seller · 👑 admin.

| Method & path                                                                                                                    | Auth              | Description                                                              |
| -------------------------------------------------------------------------------------------------------------------------------- | ----------------- | ------------------------------------------------------------------------ |
| `GET /health`                                                                                                                    | 🌐                | Health check                                                             |
| `GET /users/me`                                                                                                                  | 🔒                | Own profile (wishlist populated)                                         |
| `PATCH /users/me`                                                                                                                | 🔒                | Update profile (role fields stripped)                                    |
| `POST /users/onboarding`                                                                                                         | 🔒                | Pick "Sell" → seller + pending                                           |
| `POST /users/wishlist` · `DELETE /users/wishlist/:listingId`                                                                     | 🔒                | Wishlist add/remove                                                      |
| `GET /categories` · `GET /categories/:id`                                                                                        | 🌐                | Active categories                                                        |
| `POST/PATCH/DELETE /categories[/:id]`                                                                                            | 👑                | Category CRUD (delete blocked if listings exist)                         |
| `POST /seller-applications`                                                                                                      | 🔒                | Apply to sell (optional private `nid` file upload)                       |
| `GET /seller-applications/me` · `GET /seller-applications/:id`                                                                   | 🔒                | Own applications (owner or admin)                                        |
| `GET /listings`                                                                                                                  | 🌐                | Search/filter/sort/paginate active listings                              |
| `GET /listings/featured`                                                                                                         | 🌐                | Featured active listings                                                 |
| `GET /listings/mine`                                                                                                             | 🔒                | Own listings                                                             |
| `GET /listings/:id`                                                                                                              | 🌐                | Active listing detail (increments views)                                 |
| `POST /listings`                                                                                                                 | 🛡                 | Create listing (starts `pending`; multipart `images` or JSON `images[]`) |
| `PATCH /listings/:id`                                                                                                            | 🛡                 | Update own listing (price locked during orders)                          |
| `DELETE /listings/:id`                                                                                                           | 🛡                 | Soft-delete own listing                                                  |
| `POST /orders`                                                                                                                   | 🔒                | Create order + reserve listing (price from DB)                           |
| `GET /orders?scope=buyer\|seller`                                                                                                | 🔒                | Own purchases / sales                                                    |
| `GET /orders/:id` · `GET /orders/:id/receipt`                                                                                    | 🔒                | Order (ownership) / receipt data                                         |
| `POST /orders/:id/cancel`                                                                                                        | 🔒                | Cancel unpaid order, release reservation                                 |
| `POST /orders/:id/ship`                                                                                                          | 🛡                 | Seller marks shipped (from confirmed)                                    |
| `POST /orders/:id/deliver`                                                                                                       | 🔒                | Buyer confirms delivery (only after shipped)                             |
| `POST /orders/:id/refund-request`                                                                                                | 🔒                | Buyer requests refund on paid order                                      |
| `POST /payments/checkout`                                                                                                        | 🔒                | Stripe Checkout (body: `listingId`, `shippingAddress` only)              |
| `POST /payments/webhook`                                                                                                         | Stripe            | Signature-verified webhook                                               |
| `GET /payments/callback?session_id=`                                                                                             | 🌐                | Retrieves session, fulfills, redirects to frontend                       |
| `GET /payments/order/:orderId`                                                                                                   | 🔒                | Payment for an order (ownership)                                         |
| `POST /reviews`                                                                                                                  | 🔒                | Review a delivered order (once)                                          |
| `GET /reviews/seller/:sellerId`                                                                                                  | 🌐                | Seller reviews + average rating                                          |
| `GET /reviews/testimonials`                                                                                                      | 🌐                | Recent 4–5★ reviews                                                      |
| `DELETE /reviews/:id`                                                                                                            | 🔒/👑             | Delete own review (admin: any)                                           |
| `GET /notifications` · `GET /notifications/unread-count`                                                                         | 🔒                | Own notifications                                                        |
| `PATCH /notifications/:id/read` · `POST /notifications/read-all`                                                                 | 🔒                | Mark read (ownership)                                                    |
| `GET /admin/users?search=&role=`                                                                                                 | 👑                | User search                                                              |
| `PATCH /admin/users/:id/ban` · `PATCH /admin/users/:id/role`                                                                     | 👑                | Ban/unban, promote/demote                                                |
| `GET /admin/seller-applications` · `PATCH /admin/seller-applications/:id/review`                                                 | 👑                | Applications + approve/reject                                            |
| `GET /admin/listings` · `PATCH /admin/listings/:id/status` · `PATCH /admin/listings/:id/featured` · `DELETE /admin/listings/:id` | 👑                | Listing moderation                                                       |
| `GET /admin/orders` · `GET /admin/orders/:id` · `POST /admin/orders/:id/refund`                                                  | 👑                | Orders + Stripe refund                                                   |
| `GET /admin/transactions`                                                                                                        | 👑                | Payments list                                                            |
| `GET /admin/reviews` · `DELETE /admin/reviews/:id`                                                                               | 👑                | Review moderation                                                        |
| `GET /analytics/buyer`                                                                                                           | 🔒                | Own spending/orders/wishlist stats                                       |
| `GET /analytics/seller`                                                                                                          | 🛡                 | Revenue, sales, views, top listings, rating                              |
| `GET /analytics/admin`                                                                                                           | 👑                | Platform totals, trends, categories, applications                        |
| `POST /assistant/chat`                                                                                                           | 🌐 (rate-limited) | AI assistant; returns `{ reply, listingIds, listings }`                  |

## Tests

`npm test` runs Vitest + Supertest against an in-memory MongoDB replica set. Required scenarios covered: role guards, pending seller blocked, ownership checks, client-sent price ignored, duplicate webhook processed once, two buyers racing one listing, duplicate review rejected — plus auth/JWKS, categories, seller applications, listing search/pagination, orders, Stripe callback/expiry, reviews/notifications, admin, analytics, assistant fallback, and seed idempotency.
