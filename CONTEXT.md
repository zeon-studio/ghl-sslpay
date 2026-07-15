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

- **Subscription cancellation from GHL** — confirmed working as of 2026-07-13.
  - Root cause of "Failed to cancel the Custom Provider subscription": the `cancel_subscription` (and `verify`) response returned `status: "cancelled"` (British spelling). GHL's Custom Provider contract does an exact string match on `"canceled"` (American spelling) — every cancel call was silently rejected by GHL even though our DB update always succeeded.
  - Fixed in `app/api/payments/query/route.ts`: added `toGhlSubscriptionStatus()` helper mapping `CANCELLED` → `"canceled"`, used in both the `cancel_subscription` response and the `verify` response's `subscriptionStatus`/`subscriptionSnapshot.status`.
  - Also hardened: `cancel_subscription` uses `prisma.subscription.upsert()` instead of `.update()`, so cancelling a subscription that was never created in our DB (e.g. cancelled before any payment/verify call) no longer 500s.

- **Refund capability regression** — diagnosed and fixed 2026-07-13.
  - Refund action disappeared from the GHL Transactions list ⋮ menu after a location was reconnected via `scripts/connect-location.js`.
  - Root cause: that script's Step A/B (provider config + connect) never called `updateProviderCapabilities()` — reconnecting a location silently reset `supportsRefunds` to `false` on GHL's side, even though the DB and provider config looked correct.
  - Fixed: `scripts/connect-location.js` now has a Step C that PUTs `{ supportsRefunds: true, supportsSubscriptionSchedules: false }` to `/payments/custom-provider/capabilities` before the final verify step, matching what `app/api/settings/route.ts` and `app/api/admin/sync-provider/route.ts` already did.
  - If refunds ever disappear again, `node scripts/check-provider.js <locationId>` re-sends this PUT as a diagnostic/repair action.

---

## 🔒 Security Hardening (2026-07-13)

Audited the app for public-release readiness and found the root dashboard (`/`) had **zero authentication** — anyone with the app's URL could view every connected location, every transaction, and raw webhook log payloads, which include **live/test API keys in plaintext** (GHL sends `apiKey` in the `cancel_subscription`/`verify`/etc. request bodies we log verbatim to `WebhookLog`). Alongside it, two auth-bypass paths were reachable in production. All three are fixed:

1. **`test_sso_token` dev bypass reachable in production** — `app/api/auth/sso/route.ts` and `app/api/settings/route.ts` accepted the literal string `"test_sso_token"` as a full SSO bypass, hardcoded to target the real production `locationId` (`rqLIPNG5ot0rHYaQezOk`). Anyone hitting `/settings?sso_token=test_sso_token` in production could overwrite that location's live SSLCommerz credentials without ever going through real GHL SSO.
   - Fixed: both routes now gate `token === "test_sso_token"` behind `ALLOW_TEST_SSO_TOKEN = process.env.NODE_ENV !== "production"`.
   - The "⚙️ Setup Settings Panel" dev link in `DashboardTabs.tsx` (which used this token) is now also hidden when `NODE_ENV === "production"`.

2. **`/api/admin/sync-provider` had no auth at all** — any POST request could re-register provider config + capabilities for all connected locations.
   - Fixed: gated behind `SHOW_SYNC_PROVIDER=true`; returns 404 otherwise. This is an on/off switch, not real auth — it's a solo-owner endpoint, so keep `SHOW_SYNC_PROVIDER=false` in production except when you're actively using it.

3. **Root dashboard (`/`) fully public** — now gated behind a shared secret.
   - `app/page.tsx` reads `?key=` from `searchParams` and compares it to `process.env.ADMIN_DASHBOARD_KEY`.
   - No match (or `ADMIN_DASHBOARD_KEY` unset) → renders a minimal public landing (`PublicLanding` component: logo, tagline, "🔌 Connect with GoHighLevel" CTA linking to `/api/auth/ghl`). No transaction/location/webhook DB queries run in this path.
   - This page has no way to know *who* is visiting, so it never shows "Connected" based on global DB state (a `locationProvider.count() > 0` check was tried and reverted — it showed "Connected" to every anonymous visitor once *any* customer installed, which is wrong). Instead, `app/api/auth/callback/route.ts` sets a per-browser `ghl_installed=true` cookie (httpOnly, 1yr) the moment OAuth succeeds for that visitor; `/` reads it via `cookies()` to greet that same browser as connected on return visits. Nobody else's browser is affected.
   - Match → renders the existing full `DashboardTabs` admin view (Overview/Locations, Transactions, Webhook & API Logs).
   - This is intentionally a simple query-string shared secret, not a session/cookie system — good enough for solo/admin use, but the key can end up in browser history and server access logs. Revisit with proper auth (or at least a cookie set once, so the key isn't repeatedly in the URL) if more than one admin needs access.

New env vars (see `.env.example`): `ADMIN_DASHBOARD_KEY` (unset = dashboard shows public landing only), `SHOW_SYNC_PROVIDER` (unset/`false` = sync endpoint returns 404).

---

## 👤 Per-Merchant Transactions (2026-07-13, revised same day)

The `/` dashboard (above) is a global, owner-only, all-locations view gated by `ADMIN_DASHBOARD_KEY`. Merchants (each GHL sub-account) needed their own view showing **only their own transactions**.

**First attempt:** a standalone `app/dashboard/page.tsx`, wired up as GHL's **Custom Page** (App Settings → Custom Page — the app only gets one slot). This surfaced two real SSO bugs against production (below), then hit an architecture problem: GHL's docs say the same single Custom Page slot is *also* what loads when a merchant clicks "Manage Integration" under Payments → Integrations to configure store credentials — so pointing that one slot at `/dashboard` broke settings, and pointing it at `/settings` would have left `/dashboard` with no way to load without a second, manually-configured Custom Menu Link.

**Resolved by merging them.** `app/dashboard/page.tsx` was deleted. `app/settings/page.tsx` now fetches this location's transactions (via the same `app/api/dashboard/data/route.ts` endpoint, unchanged) right after SSO auth succeeds, and renders them below the settings form. One page, one Custom Page slot, no separate merchant-facing setup step required. The **Custom Page slot should be set to `/settings`**, not `/dashboard`.

- **`app/api/dashboard/data/route.ts`** — kept as-is. Decrypts the SSO token via `decryptSSOToken()` (same as `/api/auth/sso`; `test_sso_token` bypass is dev-only, same `ALLOW_TEST_SSO_TOKEN` guard) to get `locationId`, then queries `Transaction` and `LocationProvider` **filtered by that `locationId` only**. Also fetches the location's display name via `getLocationDetails()` (`lib/ghl/locations.ts`) — best-effort, never blocks the page if it fails.
- Deliberately excludes `rawGatewayPayload` and raw webhook logs from the merchant response — those are debugging surfaces for you, not a customer-facing feature.

### Bugs found getting this working against real GHL (2026-07-13)

1. **`GHL_SSO_KEY` was set to the same value as `GHL_CLIENT_SECRET`.** GHL Marketplace apps have a separate **Shared Secret** (Build → Manage → Secrets → "Shared secret key", distinct from the Client ID/Secret in "Client keys") — that's the actual SSO decryption key. Because `/settings` had only ever been exercised via the `test_sso_token` dev bypass or a URL-passed token, this had never been caught — the Custom Page was the first real production SSO decrypt attempt. Symptom was `error:1C800064:Provider routines::bad decrypt` from `decryptSSOToken()` in `lib/ghl/sso.ts`.
2. **`activeLocation` shape was wrong.** `GHLUserContext.activeLocation` was typed/used as a nested `{ id: string }` object everywhere (`lib/ghl/sso.ts`, `app/api/auth/sso/route.ts`, `app/api/settings/route.ts`, `app/api/dashboard/data/route.ts`, `app/settings/page.tsx`), matching an assumption never verified against real data. Per [GHL's user-context docs](https://marketplace.gohighlevel.com/docs/other/user-context-marketplace-apps), `activeLocation` is actually a **flat location-id string**. Fixed everywhere: `context.activeLocation` directly, no `.id`. The `test_sso_token` mock contexts were updated to match.
3. **`extractLocations()` (`lib/ghl/locations.ts`) didn't handle a singular wrapped object.** `GET /locations/{id}` returns `{"location": {...}}` — an object, not an array — but the extraction loop only recursed into array values for the `location`/`data`/etc. keys, so location-name lookups silently returned nothing (no error, just an empty result). Fixed to recurse into object values too.
4. **The "Provider Capability" selector implied One-Time/Recurring/SaaS Mode were mutually exclusive.** They aren't — nothing in the checkout/session code gates on `providerType`; one-time payments always work regardless of this setting, which only controls the `supportsSubscriptionSchedules` capability sent to GHL and which info callout displays. Relabeled to "Additional Capability" with explicit copy ("One-time payments always work...") to stop it looking like a restrictive toggle.

Bugs 1–2 applied equally to `/settings`, they just never surfaced there because it was never tested against a real decrypted GHL token until the Custom Page was.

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
- [x] **Subscription Cancellation** — Confirmed working 2026-07-13 (see spelling-bug fix above).
- [x] **Admin Sync Endpoint** (`/api/admin/sync-provider`) — re-registers provider + capabilities with GHL using current `.env` URLs. Now auth-gated.
- [x] **Dashboard/admin-endpoint auth hardening** — see Security Hardening section above.
- [ ] **Multi-currency Support** — allow per-location currency configuration beyond BDT
- [ ] **Webhook Retry Logic** — auto-retry failed IPN processing
- [ ] **GHL Marketplace Webhook** — register `subscription.charged` / `subscription.cancelled` webhooks to sync subscription state back to GHL automatically

---

## ⚠️ Incident: migrations never ran on Vercel deploys (2026-07-13)

Switching the Vercel project to a fresh Neon database (`ep-flat-sea-aiqijf7u...`) surfaced that `prisma migrate deploy` was never part of the build pipeline — `package.json`'s `build` script was just `next build`, and `postinstall` only ran `prisma generate` (client codegen, not schema migration). Every table existed in the *old* database only because migrations had been run manually against it at some point; the new database came up completely empty and every query failed (`The table \`public.AgencyInstallation\` does not exist`, then would've failed the same way for every other table).

Fixed: `"build": "prisma migrate deploy && next build"` — runs all pending migrations before every build, idempotent (no-ops if already up to date), so this can't silently recur when switching databases or adding new migrations. Also manually ran `prisma migrate deploy` against the new database to apply all 3 existing migrations and unblock the connected project immediately. Note the new database starts empty — no `LocationProvider`/`Transaction`/etc. rows carried over from the old one, so previously-connected locations need to reinstall and reconfigure settings.

---

## 🚦 Public Release Checklist

**Blocking — must do before going live:**
- [x] **Swap Tunnelmole for a stable production domain.** Done 2026-07-13 — deployed to Vercel at `https://sslpay.zeon.studio`, `NEXT_PUBLIC_APP_URL`/`GHL_REDIRECT_URI` updated, provider re-registered. Also found and fixed two SSO bugs surfaced by the first real (non-tunnel) GHL round-trip: wrong `GHL_SSO_KEY` (was using Client Secret instead of the separate Shared Secret) and wrong `activeLocation` shape (flat string, not `{id}`) — see "Per-Merchant Dashboard" section above.
- [x] **Live SSLCommerz mode is per-merchant, self-service, already built** — this is a multi-tenant app; each installer (GHL sub-account) sets their own Store ID/Password and toggles Sandbox/Live independently via `/settings` (`app/settings/page.tsx`, the "Gateway Environment" selector). Nothing global to switch — no action needed here, confirmed by design 2026-07-13.
- [x] **`ADMIN_DASHBOARD_KEY`** set in production. `SHOW_SYNC_PROVIDER` should stay `false` except when actively re-syncing a location.
- [x] **SSLCommerz IPN IP allowlist — deliberately skipped.** Decision made 2026-07-13: rely on MD5 signature verification alone (`lib/sslcommerz/signature.ts`) rather than IP allowlisting. `proxy.ts`'s enforcement block stays commented out; `SSLCZ_ALLOWED_IPS` placeholder ranges are unused. Revisit only if signature verification alone proves insufficient.
- [x] **One-time purchase confirmed working end-to-end on production domain** (`sslpay.zeon.studio`) 2026-07-13 — real funnel purchase, GHL order marked Completed. Still not done: subscription create/cancel and refund re-verification on this exact domain (they were verified pre-domain-switch and the underlying code hasn't changed, but haven't been re-run against `sslpay.zeon.studio` specifically).

**Should do soon after / recommended:**
- [x] **In-memory rate limiter — deliberately left as-is.** Decision made 2026-07-13: it's a no-op on Vercel (serverless functions don't share memory, so the `Map`-based counter resets constantly), but every endpoint it covers already has independent real auth (signature/apiKey/SSO checks) — rate limiting is a volumetric-abuse layer, not the auth boundary. Not worth the Upstash setup cost (`@upstash/ratelimit` + `@upstash/redis`, new account, new env vars) before there's evidence of actual abuse. Revisit if logs show abuse/unexpected traffic.
- [x] **`?key=` admin auth — confirmed fine as-is** 2026-07-13. Single-operator use case, no need for cookie-based login.
- [x] **Privacy Policy / Terms of Service pages** — created `app/privacy/page.tsx` and `app/terms/page.tsx` 2026-07-13, live at `/privacy` and `/terms`. Content is a reasonable draft covering what this app actually collects (GHL OAuth tokens, SSLCommerz store credentials, transaction/webhook records) — **not reviewed by a lawyer**, revise before relying on it. Still need: submit the app version for GHL Marketplace review, add support contact/app icon/screenshots to the listing (outside this repo).
- [x] **`/api/subscriptions` removed** 2026-07-13 — confirmed nothing called it (not GHL's queryUrl contract, not this codebase); GHL's `query` route already handles `create_subscription`/`cancel_subscription`. Deleted `app/api/subscriptions/route.ts`, updated README.

**Not blocking, tracked for later:**
- [ ] Multi-currency support (see above)
- [ ] Webhook retry logic for failed IPN processing
- [ ] `subscription.charged` / `subscription.cancelled` GHL Marketplace webhooks for automatic state sync
