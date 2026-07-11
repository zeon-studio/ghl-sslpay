# GHL SSLPay Gateway — Context

This document summarizes the current architecture, implementation status, configuration, and recent updates of the **SSLCommerz Custom Payment Provider for GoHighLevel (GHL)**. Paste this directly into a new chat session to continue development.

---

## ✅ Verified Working

- **One-time product purchase via GHL Funnel (Sub-Account)** — end-to-end payment flow tested and confirmed working in sandbox mode as of 2026-07-09.
  - SSLCommerz popup opens correctly from within the GHL order form iframe
  - Payment completes → success URL is hit → GHL order is marked **Paid**
  - IPN fires asynchronously → signature verified → transaction updated to `VALID` in DB
  - Webhook + transaction appear in the admin dashboard

- **Refund via GHL Payments dashboard** — confirmed working as of 2026-07-11.
  - Refund button appears in the **⋮ three-dot menu on the Transactions list page** (not the detail page)
  - GHL calls `POST /api/payments/query` with `type: "refund"` → SSLCommerz refund initiated → transaction marked `REFUNDED` in DB → WebhookLog created
  - `supportsRefunds: true` capability registered via `PUT /payments/custom-provider/capabilities`
  - ⚠️ "Payment Details: Not Available" on the transaction *detail* page is a **GHL cosmetic limitation** for custom payment providers — it does not affect refund functionality

- **Subscription (Recurring) via GHL Funnel** — confirmed working as of 2026-07-11.
  - Customer purchases a recurring product → payment goes through SSLCommerz normally
  - Subscription shows **Active** in GHL Payments → Subscriptions
  - **Key GHL behavior**: GHL sends `type: "verify"` with `subscriptionId` as the primary subscription activation step (not `create_subscription` alone)
  - Our `verify` handler auto-upserts the `Subscription` row and links the transaction when `subscriptionId` is present in the verify call
  - `subscriptionSnapshot` returned in verify response → GHL reads `status: "active"` → marks subscription Active
  - Both `create_subscription` and `cancel_subscription` types are also handled in the query route

---

## 🚀 Accomplishments (Chronological)

### Phase 1 — Core Implementation
1. **Clean Code & Build Stability**: Removed unnecessary files, fixed TypeScript/linter warnings in `proxy.ts` and verified the project compiles in production mode (`pnpm run build && pnpm run start`).
2. **Tailwind Migration**: Converted all page layouts (`app/page.tsx`, `app/settings/page.tsx`, `app/pay/page.tsx`) to utility-first Tailwind CSS, with dark-mode premium visuals. Removed legacy CSS files (`settings.css`, `pay.css`, `home.css`).
3. **Robust GHL Connection Flow**: Re-implemented GHL API client using **GHL Custom Provider API v3** in two sequential steps:
   - **Step A**: Creates/updates base provider profile (`/payments/custom-provider/provider`)
   - **Step B**: Registers API credentials (`/payments/custom-provider/connect`)
4. **CLI Admin Tools**: Created `scripts/connect-location.js` — seeds merchant credentials and registers a location directly from terminal.

### Phase 2 — IPN, Security & Validation
5. **IPN Handler** (`/api/payments/ipn`): Full implementation with:
   - Raw payload logged to `WebhookLog` table immediately on arrival
   - Idempotency guard — skips transactions already in terminal state (`VALID`, `FAILED`, `CANCELLED`)
   - MD5 signature verification via `verifyIPNSignature()`
   - Server-to-server validation call back to SSLCommerz
   - Amount tamper protection — rejects if `val_amount` differs from DB amount by >0.01
6. **AES-256-GCM Encryption**: All merchant credentials stored encrypted at-rest using `ENCRYPTION_KEY`.
7. **IPN URL Fix** (`app/api/payments/session/route.ts`): Changed callback URL construction to prefer `NEXT_PUBLIC_APP_URL` env var over the browser `origin` header:
   ```ts
   const APP_URL =
     process.env.NEXT_PUBLIC_APP_URL ||
     request.headers.get("origin") ||
     request.nextUrl.origin;
   ```

### Phase 3 — Dashboard & Code Quality
8. **Dashboard Tabs Refactor**: Extracted `app/components/DashboardTabs.tsx` — a fully client-side tabbed dashboard with:
   - 🌐 **Overview & Locations tab** — integration status grid (DB, GHL, SSO, Encryption) + connected sub-account locations list + quick action buttons
   - 💳 **Transactions tab** — table of all payment records with status badges, card type, amount, and formatted timestamps
   - 📋 **Webhook & API Logs tab** — table of all raw IPN/webhook payloads with expandable JSON detail panel
9. **TypeScript & Lint Cleanup** (`DashboardTabs.tsx`): Replaced `any` types with `unknown`, replaced arbitrary Tailwind values with standard tokens, removed all `[SSLPay]` debug console logs.

### Phase 4 — Refund & Recurring Payments
10. **Refund Flow** (`app/api/payments/query/route.ts` + `lib/sslcommerz/client.ts`):
    - Added `initiateRefund()` to SSLCommerz client — correct `merchantTransIDvalidationAPI.php` endpoint, GET method, auto-generated `refund_trans_id`
    - Idempotency guard: returns success if already `REFUNDED`, clear error for non-VALID states
    - Logs every refund API response to `WebhookLog` (source: `sslcz_refund`)
    - Returns `refundRefId` in response for GHL reconciliation
    - **`verify` response enriched** with `amount`, `currency`, `paymentMethodType`, `paymentMethodDetails` — GHL uses these on the transactions list page
    - `verify` lookup now has 3 OR fallbacks: `ghlTransactionId`, `valId`, `tranId` — robust against any chargeId format GHL may send
    - `REFUNDED` status also returns `success: true` from verify (so GHL renders it correctly as refunded)
    - Capabilities registered via `PUT /payments/custom-provider/capabilities` — **confirmed end-to-end working** 2026-07-11
11. **Recurring / Subscription Billing** (GHL Manual Invoice approach):
    - `verify` response now includes `subscriptionSnapshot` (id, status, createdAt, nextCharge) when the transaction belongs to a subscription — GHL uses this as the source of truth
    - `charge_payment` creates a PENDING transaction for the billing cycle and returns a `paymentLink` — GHL surfaces this in the invoice email; customer clicks → pays through SSLCommerz normally
    - `subscriptionId` FK added to `Transaction` model; `amount`/`currency`/`transactions` added to `Subscription` model — migration applied to NeonDB
    - `/api/payments/session` accepts optional `subscriptionId` and links the created transaction to the subscription record
    - `/pay` page extracts `subscriptionId` from both URL params (direct payment link) and GHL postMessage payload, forwards it to the session API
    - Settings page: `Recurring` mode now shows a sky-blue info callout explaining the manual invoice approach; `SaaSMode` retains the yellow tokenization warning

---

## 🏗️ Architecture Overview

```
GoHighLevel Platform
        │
        │  OAuth / SSO iframe
        ▼
  /api/auth/callback      ← GHL OAuth token exchange & DB registration
  /settings               ← Settings config page (Store ID, Password, Mode, Capability)
        │
        │  GHL Order Form mounts Checkout iframe
        ▼
  /pay                    ← Handshake & Popup handler (prevents iframe-busting breaks)
        │
        │  Opens popup → redirects to SSLCommerz hosted payment page
        ▼
  SSLCommerz Gateway
        │
        ├── /api/payments/success   ← Validates payment + redirects popup back to /pay
        ├── /api/payments/fail      ← Logs failure + redirects popup back to /pay
        ├── /api/payments/cancel    ← Logs cancellation + redirects popup back to /pay
        └── /api/payments/ipn       ← Async webhook (signature check, idempotent, amount check)
        │
        │  GHL polls queryUrl to check status
        ▼
  /api/payments/query     ← verify / charge_payment / refund handler (v3 compliant)
```

---

## 📁 Key File Map

| File | Purpose |
|------|---------|
| [app/page.tsx](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/app/page.tsx) | Root page — fetches data server-side, renders `<DashboardTabs />` |
| [app/components/DashboardTabs.tsx](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/app/components/DashboardTabs.tsx) | Client-side tabbed dashboard (Overview, Transactions, Webhooks) |
| [app/settings/page.tsx](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/app/settings/page.tsx) | Embedded merchant settings (Store ID, password, mode, capability) |
| [app/pay/page.tsx](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/app/pay/page.tsx) | Checkout handler — popup manager, polls `/api/payments/status` |
| [app/api/payments/session/route.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/app/api/payments/session/route.ts) | Creates SSLCommerz session, returns `GatewayUrl` |
| [app/api/payments/ipn/route.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/app/api/payments/ipn/route.ts) | Handles async IPN from SSLCommerz |
| [app/api/payments/success/route.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/app/api/payments/success/route.ts) | Server-to-server validation on redirect |
| [app/api/payments/query/route.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/app/api/payments/query/route.ts) | GHL polling endpoint — verify / charge / refund |
| [lib/ghl/client.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/lib/ghl/client.ts) | GHL API v3 wrapper (provider creation, credential connect, capabilities) |
| [lib/sslcommerz/client.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/lib/sslcommerz/client.ts) | SSLCommerz session initiation + transaction validation + refund |
| [lib/sslcommerz/signature.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/lib/sslcommerz/signature.ts) | MD5 IPN signature verification |
| [lib/crypto/aes.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/lib/crypto/aes.ts) | AES-256-GCM encrypt/decrypt for merchant credentials |
| [scripts/connect-location.js](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/scripts/connect-location.js) | CLI tool to seed a location and register it with GHL |
| [scripts/check-provider.js](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/scripts/check-provider.js) | Diagnostic: inspect GHL provider config + test capabilities endpoint |
| [proxy.ts](file:///Users/somrat/Development/GoHighLevel/ghl-sslpay/proxy.ts) | Security layer — rate limiting, IP extraction |

---

## ⚙️ Environment Variables (`.env`)

| Variable | Purpose |
|----------|---------|
| `NEXT_PUBLIC_APP_URL` | **Critical** — canonical public URL used for all SSLCommerz callback URLs (success, fail, cancel, IPN). Must match the IPN URL registered in SSLCommerz panel. |
| `GHL_CLIENT_ID` | GoHighLevel OAuth app client ID |
| `GHL_CLIENT_SECRET` | GoHighLevel OAuth app client secret |
| `GHL_APP_VERSION_ID` | GHL marketplace app version ID |
| `GHL_REDIRECT_URI` | OAuth callback URL (`${APP_URL}/api/auth/callback`) |
| `DATABASE_URL` / `NEONDB_CONNECTION_STRING` | PostgreSQL (NeonDB) connection string |
| `ENCRYPTION_KEY` | AES-256-GCM key for encrypting merchant credentials |
| `GHL_SSO_KEY` | SSO signature verification key |
| `SSLCZ_SANDBOX_BASE_URL` | `https://sandbox.sslcommerz.com` |
| `SSLCZ_LIVE_BASE_URL` | `https://securepay.sslcommerz.com` |

---

## 🔒 Security Architecture

- **AES-256-GCM Encryption**: Merchant Store ID and Password stored encrypted in PostgreSQL.
- **IPN Signature Verification**: MD5 hash of `val_id + amount + store_passwd + currency + status` verified before processing.
- **Idempotency Guard**: IPN handler skips transactions already in `VALID`, `FAILED`, or `CANCELLED` state.
- **Amount Tamper Check**: Rejects IPN if validation amount differs from stored amount by more than ±0.01.
- **CSP Headers**: Restricted to GHL origins to prevent clickjacking.

---

## 🔔 IPN Configuration

IPN URL is **programmatically passed** to SSLCommerz at session creation (from `NEXT_PUBLIC_APP_URL`).
Additionally, set the fallback URL in the **SSLCommerz Merchant Panel** → HTTP Listener:

```
https://your-production-domain.com/api/payments/ipn
```

For **local development** with Tunnelmole:
```bash
# Terminal 1
pnpm dev

# Terminal 2
npx tunnelmole 3000   # or: tm --port 3000
```
Update `.env` → `NEXT_PUBLIC_APP_URL` and SSLCommerz panel whenever the tunnel URL changes.

---

## 🏁 Running Locally

```bash
# Start dev server
pnpm dev

# Production build check
pnpm run build

# Seed a test location
node scripts/connect-location.js <locationId> <storeId> <storePassword> sandbox
```

---

## 🗺️ What's Next (Potential Improvements)

- [x] **Refund Flow** — `initiateRefund()` in SSLCommerz client, correct endpoint + idempotency + audit log. GHL refund button confirmed working from Transactions list page.
- [x] **Subscription / Recurring Payments** — Confirmed working end-to-end 2026-07-11. Subscription shows **Active** in GHL after checkout.
- [x] **Admin Sync Endpoint** (`/api/admin/sync-provider`) — re-registers provider + capabilities with GHL using current `.env` URLs
- [ ] **Multi-currency Support** — allow per-location currency configuration beyond BDT
- [ ] **Webhook Retry Logic** — auto-retry failed IPN processing
- [ ] **Production Hardening** — swap Tunnelmole for a stable domain, enable live SSLCommerz mode
- [ ] **GHL Marketplace Webhook** — register `subscription.charged` / `subscription.cancelled` webhooks to sync subscription state back to GHL automatically
