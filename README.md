# GHL-SSLPay — SSLCommerz Custom Payment Provider for GoHighLevel

A production-ready Next.js middleware that connects **SSLCommerz** (Bangladesh's leading payment gateway) to **GoHighLevel** as a Custom Payment Provider.

---

## Architecture Overview

```
GoHighLevel Platform
        │
        │  OAuth Install / SSO iframe
        ▼
  /api/auth/callback      ← GHL OAuth token exchange
  /settings               ← Merchant config iframe (Store ID, Password, Mode)
        │
        │  GHL Checkout iframe posts to
        ▼
  /pay                    ← Checkout page (postMessage handshake → top-level redirect)
        │
        │  Redirects user to SSLCommerz hosted payment page
        ▼
  SSLCommerz Gateway
        │
        ├── /api/payments/success   ← Server-to-server validation + redirect
        ├── /api/payments/fail      ← Marks FAILED + redirect
        ├── /api/payments/cancel    ← Marks CANCELLED + redirect
        └── /api/payments/ipn      ← Async IPN webhook (signature verified, idempotent)
        │
        │  GHL polls queryUrl
        ▼
  /api/payments/query     ← verify / charge_payment / refund handler
```

---

## Prerequisites

- Node.js 20+ / **pnpm** (required)
- A PostgreSQL database (Neon, Supabase, Railway, etc.)
- An active [GoHighLevel Marketplace App](https://marketplace.gohighlevel.com) with:
  - Custom Payment Provider scope enabled
  - OAuth redirect URI set to `https://<your-domain>/api/auth/callback`
- An SSLCommerz merchant account ([sandbox](https://sandbox.sslcommerz.com) or [live](https://securepay.sslcommerz.com))

---

## Environment Variables

Create a `.env` file at the project root (copy from `.env.example`):

```env
# GoHighLevel OAuth App credentials
GHL_CLIENT_ID=your_ghl_client_id
GHL_CLIENT_SECRET=your_ghl_client_secret

# GHL SSO decryption key (from App settings in GHL Marketplace)
GHL_SSO_KEY=your_32_char_sso_key

# GHL redirect base URL
GHL_REDIRECT_URI=https://your-domain.com/api/auth/callback

# Database (PostgreSQL)
DATABASE_URL=postgresql://user:password@host:5432/dbname

# Encryption key for storing SSLCommerz passwords at rest (exactly 32 characters)
ENCRYPTION_KEY=your_32_char_encryption_key_here

# App base URL
NEXT_PUBLIC_APP_URL=https://your-domain.com

# SSLCommerz base URLs (defaults shown, override only if needed)
SSLCZ_SANDBOX_BASE_URL=https://sandbox.sslcommerz.com
SSLCZ_LIVE_BASE_URL=https://securepay.sslcommerz.com
```

---

## Setup & Installation

### 1. Install dependencies

```bash
pnpm install
```

### 2. Set up the database

```bash
pnpm db:migrate
```

This applies all Prisma migrations and creates the required tables:

- `LocationProvider` — per-location SSLCommerz credentials
- `Transaction` — payment records with full lifecycle tracking
- `Subscription` — GHL subscription metadata
- `WebhookLog` — audit log for all incoming webhooks & query requests

### 3. Build the project

```bash
pnpm build
```

### 4. Start in development

```bash
pnpm dev
```

### 5. Start in production

```bash
pnpm start
```

---

## GoHighLevel Manual Registration

After deploying, you must register this app as a Custom Payment Provider inside GoHighLevel.

### Provider Details to register

| Field | Value |
|---|---|
| **Name** | SSLCommerz |
| **Description** | SSLCommerz payment gateway for Bangladesh |
| **Image URL** | `https://your-domain.com/logo.png` |
| **Settings URL** | `https://your-domain.com/settings` |
| **Checkout URL** | `https://your-domain.com/pay` |
| **Query URL** | `https://your-domain.com/api/payments/query` |

### Registration via GHL Custom Provider APIs (v3)

Step A: Create/update provider integration

```bash
curl -X POST "https://services.leadconnectorhq.com/payments/custom-provider/provider?locationId={location_id}" \
  -H "Authorization: Bearer {location_access_token}" \
  -H "Version: v3" \
  -H "Content-Type: application/json" \
  -d '{
    "name": "SSLCommerz",
    "description": "SSLCommerz payment gateway for Bangladesh",
    "imageUrl": "https://your-domain.com/logo.png",
    "paymentsUrl": "https://your-domain.com/pay",
    "queryUrl": "https://your-domain.com/api/payments/query",
    "supportsSubscriptionSchedule": false
  }'
```

Step B: Connect live/test API keys

```bash
curl -X POST "https://services.leadconnectorhq.com/payments/custom-provider/connect?locationId={location_id}" \
  -H "Authorization: Bearer {location_access_token}" \
  -H "Version: v3" \
  -H "Content-Type: application/json" \
  -d '{
    "live": {
      "apiKey": "live_key_xxx",
      "publishableKey": "live_pub_xxx"
    },
    "test": {
      "apiKey": "test_key_xxx",
      "publishableKey": "test_pub_xxx"
    }
  }'
```

> This registration happens **automatically** when a merchant saves their settings in the `/settings` iframe for the first time.

---

## Subscription Support

| Pattern | Status | Notes |
|---|---|---|
| **One-Time Payment** | ✅ Fully supported | Standard checkout flow |
| **GHL Manual Subscriptions** | ✅ Supported | GHL sends a new invoice each cycle; merchant pays normally |
| **SaaS Mode** | ⚠️ Partial | Checkout works; off-session charges not supported |
| **Tokenized Off-Session Charges** | ❌ Not supported by default | Requires explicit approval from SSLCommerz Bangladesh |

> To enable tokenized recurring charges, contact SSLCommerz at <support@sslcommerz.com> and request **card tokenization** activation on your store.

---

## API Endpoints

| Endpoint | Method | Description |
|---|---|---|
| `/api/auth/callback` | GET | GHL OAuth installation callback |
| `/api/auth/sso` | POST | Decrypt GHL SSO token for settings page |
| `/api/settings` | POST | Save/update SSLCommerz credentials |
| `/api/payments/session` | POST | Create SSLCommerz payment session |
| `/api/payments/success` | POST | SSLCommerz success callback |
| `/api/payments/fail` | POST | SSLCommerz failure callback |
| `/api/payments/cancel` | POST | SSLCommerz cancellation callback |
| `/api/payments/ipn` | POST | SSLCommerz IPN webhook (async) |
| `/api/payments/status` | GET | Transaction status polling |
| `/api/payments/query` | POST | GHL queryUrl handler (verify/refund/subscriptions) |
| `/api/dashboard/data` | POST | Per-merchant transaction dashboard data (SSO-scoped) |

---

## Security Features

- **AES-256-GCM** encryption for SSLCommerz passwords at rest
- **IPN signature verification** (MD5 hash reconstruction per SSLCommerz spec)
- **Rate limiting** via Next.js proxy middleware:
  - `/api/payments/ipn`: 60 req/min
  - `/api/payments/query`: 120 req/min
  - `/api/auth/sso`: 30 req/min
- **CSP `frame-ancestors`** header restricts iframe embedding to GHL domains only
- **IP allowlisting** for IPN endpoint (uncomment in `proxy.ts` for production)
- **Idempotency** on IPN processing (duplicate `val_id` is ignored)

---

## Sandbox Verification

With the dev server running (`pnpm dev`), run:

```bash
BASE_URL=http://localhost:3000 pnpm verify
```

This validates all API endpoints without requiring real SSLCommerz credentials.

---

## Admin Scripts

One-off CLI tools for manual operations. These are **not** part of the app runtime.

### `scripts/connect-location.js` — Manual location registration

Directly seeds SSLCommerz credentials into the database and re-registers a location
with GHL's Custom Provider APIs. Useful when the settings UI flow fails or you need
to force-reconnect a location from the command line.

```bash
node scripts/connect-location.js <locationId> <storeId> <storePassword> [sandbox|live]
```

**Example:**
```bash
node scripts/connect-location.js rqLIPNG5ot0rHYaQezOk zeons6a4369dfb801d "zeons6a4369dfb801d@ssl" sandbox
```

**What it does:**
1. Looks up the existing `LocationProvider` row in the DB
2. Generates or reuses API keys (`test_key_*`, `test_pub_*`, `live_key_*`, `live_pub_*`)
3. Encrypts and stores the SSLCommerz password (AES-256-GCM)
4. Calls `POST /payments/custom-provider/provider` (Step A — base config)
5. Calls `POST /payments/custom-provider/connect` (Step B — API keys)
6. Calls `GET /payments/custom-provider/connect` to verify the stored config

> Requires `DATABASE_URL`, `ENCRYPTION_KEY`, and `NEXT_PUBLIC_APP_URL` in your `.env`.
> If the location has no `ghlAccessToken` in the DB, it skips the GHL API calls and only updates the DB.

### `scripts/verify-sandbox.mjs` — End-to-end API verification

Runs a suite of checks against all API endpoints to confirm the app is wired up correctly.

```bash
BASE_URL=http://localhost:3000 TEST_API_KEY=test_pub_xxx node scripts/verify-sandbox.mjs
# or via pnpm shortcut:
BASE_URL=http://localhost:3000 pnpm verify
```

---

## Project Structure

```
ghl-sslpay/
├── app/
│   ├── api/
│   │   ├── auth/
│   │   │   ├── callback/route.ts    # OAuth callback
│   │   │   └── sso/route.ts         # SSO decryption
│   │   ├── payments/
│   │   │   ├── session/route.ts     # Session creation
│   │   │   ├── success/route.ts     # Payment success
│   │   │   ├── fail/route.ts        # Payment failure
│   │   │   ├── cancel/route.ts      # Payment cancel
│   │   │   ├── ipn/route.ts         # IPN webhook
│   │   │   ├── status/route.ts      # Status polling
│   │   │   └── query/route.ts       # GHL queryUrl
│   │   ├── settings/route.ts        # Settings save API
│   │   └── dashboard/data/route.ts  # Per-merchant dashboard data (SSO-scoped)
│   ├── pay/                         # Checkout iframe page
│   ├── settings/                    # Settings iframe page
│   ├── dashboard/                   # Per-merchant transactions view (GHL Custom Page)
│   ├── privacy/                     # Privacy Policy page
│   ├── terms/                       # Terms of Service page
│   └── page.tsx                     # Home/status page
├── lib/
│   ├── crypto/aes.ts                # AES-256-GCM encryption
│   ├── db/prisma.ts                 # Prisma singleton client
│   ├── ghl/
│   │   ├── client.ts                # GHL Connect API wrapper
│   │   ├── oauth.ts                 # OAuth token management
│   │   └── sso.ts                   # SSO decryption
│   └── sslcommerz/
│       ├── client.ts                # SSLCommerz API client
│       └── signature.ts             # IPN signature verification
├── prisma/
│   ├── schema.prisma                # Database schema
│   └── migrations/                  # Migration files
├── scripts/
│   ├── connect-location.js          # Manual location seed & GHL registration
│   └── verify-sandbox.mjs           # End-to-end API verification
├── proxy.ts                         # Rate limiting & security middleware
├── next.config.ts                   # Security headers & frame policy
└── .npmrc                           # pnpm build script allowlist
```

