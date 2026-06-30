# Build Prompt: SSLCommerz Custom Payment Provider Middleware for GoHighLevel

> **How to use this document:** Paste this entire file as the initial project brief to your AI coding agent (Claude Code, Cursor, etc.). It is self-contained — architecture, schemas, API contracts, and a phased task list are all included. Treat each numbered section as a build phase; do not skip the security-critical items in Section 6.

---

## 1. Project Summary

Build a multi-tenant middleware web application that registers **SSLCommerz** (a Bangladesh Bank–licensed, PCI DSS Level 1 payment gateway) as a **Custom Payment Provider** inside **GoHighLevel (GHL)**. GHL does not process payments natively — it delegates to external gateways via a structured "Bring Your Own Payment Provider" API. This middleware is the secure translator between:

- GHL's iframe-based, asynchronous checkout UI (order forms, funnels, invoices, calendars), and
- SSLCommerz's redirection-based V4 transaction engine.

The middleware must support **all three GHL payment provider operating patterns**:

1. **One-time transactions** (`OneTime` provider type)
2. **GHL-managed manual/recurring subscriptions**, including optional off-session card-on-file charges via `charge_payment`
3. **Custom Payment Provider in SaaS Mode** — agency-level sub-account billing, plan attachment, and wallet top-ups

The target market is Bangladeshi GHL agencies/sub-accounts who need BDT-native checkout (cards, bKash, Nagad, Rocket) where GHL's native gateways don't operate.

---

## 2. Mandated Tech Stack

- **Framework:** Next.js 14+ (App Router), TypeScript, single repo containing both the frontend (settings panel + checkout iframe pages) and backend (API routes / route handlers).
- **Database:** PostgreSQL. Use **Prisma** as the ORM for type safety and migrations unless you have a strong, stated reason to use raw SQL — if so, justify it before proceeding.
- **Encryption:** Node's built-in `crypto` module, AES-256-GCM for any stored secret (SSLCommerz Store Password, API keys).
- **Validation:** `zod` for all incoming request payload validation (GHL webhooks, SSLCommerz callbacks, IPN, settings form).
- **Deployment target:** Platform-agnostic Node hosting (Vercel, a VPS, or a container) — do not hardcode assumptions about serverless cold starts; the IPN and queryUrl endpoints must respond reliably and quickly (GHL/SSLCommerz will time out and retry on slow responses).
- **Package/repo name placeholder:** `ssl-ghl-bridge` — rename as preferred.

Do not introduce a second backend framework, a second database, or a microservices split for v1. Keep this a single deployable Next.js application.

---

## 3. High-Level Architecture (4 Layers)

1. **GoHighLevel Developer Portal** — where the app profile, OAuth scopes, redirect URI, and SSO key are registered. You will need the developer to manually create this app in the GHL Marketplace dashboard; your code consumes the resulting Client ID, Client Secret, and SSO key as environment variables.
2. **Middleware Backend** (Next.js API routes) — handles OAuth token exchange/refresh, maps GHL `locationId` → merchant SSLCommerz credentials, processes webhooks, validates transactions server-to-server.
3. **Merchant Settings Panel** (Next.js page, loaded by GHL inside an iframe as a "Custom Page") — lets a sub-account admin authenticate via GHL SSO, enter their SSLCommerz Store ID/Password, and toggle sandbox/live mode.
4. **Checkout Iframe** (public Next.js page, loaded inside GHL's checkout funnel/order-form iframe at purchase time) — runs the `postMessage` handshake with the GHL parent window and triggers the top-level redirect to SSLCommerz's hosted payment page.

```
Customer Browser
   └─ GHL Parent Window (funnel/invoice/checkout)
        └─ iframe: paymentsUrl  (Layer 4 — your checkout page)
                │
                ▼ (server calls)
        Your Middleware Backend (Layer 2)
                │
                ▼
        SSLCommerz V4 API (sandbox/live)
```

---

## 4. GoHighLevel App Registration Requirements

The agent should scaffold the app assuming the following will be configured in the GHL Developer Portal (document these as setup instructions in the README — the agent cannot do this part itself, it's a manual portal step):

**Required OAuth scopes:**

| Scope | Access | Purpose |
|---|---|---|
| `payments/custom-provider.readonly` | Read | Retrieve active gateway config for a location |
| `payments/custom-provider.write` | Write | Register/update/disconnect the custom provider config |
| `payments/orders.readonly` | Read | Inspect invoice/checkout order data (pricing, tax) |
| `payments/orders.write` | Write | Update order status, trigger success states |
| `payments/transactions.readonly` | Read | Query historical transactions for reporting/audit |
| `payments/subscriptions.readonly` | Read | Read active subscription schemas/schedules |
| `products.readonly` | Read | Verify product entities linked to checkout |
| `products/prices.readonly` | Read | Validate pricing server-side (anti price-tampering) |

**OAuth redirect URI:** `https://<your-domain>/api/oauth/callback`

The agent must build the OAuth authorization-code exchange flow (`/api/oauth/callback`) that swaps the code for access + refresh tokens and persists them per `locationId`, plus a token-refresh routine (cron or on-demand-with-retry) since GHL access tokens expire.

---

## 5. Database Schema (PostgreSQL via Prisma)

Use this as the starting schema; extend as needed but keep encryption and the SaaS-mode fields intact.

```prisma
model LocationProvider {
  id                  Int      @id @default(autoincrement())
  locationId          String   @unique
  ghlAccessToken      String
  ghlRefreshToken     String
  ghlTokenExpiresAt   DateTime
  sslczStoreId        String
  sslczStorePasswordEnc String   // AES-256-GCM ciphertext, never store plaintext
  sslczEnvironment    String   @default("sandbox") // "sandbox" | "live"
  providerType        String   @default("OneTime") // "OneTime" | "Recurring" | "SaaSMode"
  liveApiKey          String   // middleware-generated, used to authenticate queryUrl calls
  livePublishableKey  String
  testApiKey          String
  testPublishableKey  String
  createdAt           DateTime @default(now())
  updatedAt           DateTime @updatedAt

  transactions  Transaction[]
  subscriptions Subscription[]
}

model Transaction {
  id               Int      @id @default(autoincrement())
  locationId       String
  tranId           String   @unique   // your generated tran_id sent to SSLCommerz
  valId            String?            // SSLCommerz val_id once available
  ghlOrderId       String?
  ghlTransactionId String?
  amount           Decimal  @db.Decimal(10, 2)
  currency         String   @default("BDT")
  status           String   @default("PENDING") // PENDING | VALID | FAILED | CANCELLED
  cardType         String?
  bankTranId       String?
  rawGatewayPayload Json?
  createdAt        DateTime @default(now())
  updatedAt        DateTime @updatedAt

  provider LocationProvider @relation(fields: [locationId], references: [locationId])

  @@index([locationId])
}

model Subscription {
  id                Int      @id @default(autoincrement())
  locationId        String
  ghlSubscriptionId String   @unique
  pattern           String   // "ghl_manual" | "tokenized_off_session" | "saas_mode"
  status            String   @default("ACTIVE") // ACTIVE | PAUSED | CANCELLED
  nextChargeAt      DateTime?
  metadata          Json?
  createdAt         DateTime @default(now())
  updatedAt         DateTime @updatedAt

  provider LocationProvider @relation(fields: [locationId], references: [locationId])

  @@index([locationId])
}

model WebhookLog {
  id          Int      @id @default(autoincrement())
  source      String   // "ghl_query" | "sslcz_ipn" | "sslcz_success" | "sslcz_fail" | "sslcz_cancel"
  locationId  String?
  tranId      String?
  payload     Json
  processed   Boolean  @default(false)
  error       String?
  createdAt   DateTime @default(now())
}
```

Notes for the agent:
- `sslczStorePasswordEnc` must be encrypted with AES-256-GCM before insert and decrypted only in-memory, immediately before use in an outbound API call. Never log the decrypted value.
- `WebhookLog` exists so every inbound IPN/callback/query is durably recorded before processing — this gives you replay/debug capability and idempotency protection.

---

## 6. Security Requirements (Non-Negotiable)

These come directly from the project's source analysis and must be enforced, not treated as optional hardening:

1. **Never trust client-side/frontend events to confirm payment success.** Every transaction status change must be confirmed via a server-to-server call to the SSLCommerz Validation API before the database (and GHL) are updated.
2. **Implement the IPN listener as the source of truth**, not just the success-redirect callback — customers can lose connection or close the browser mid-redirect, and the IPN is the only guaranteed delivery mechanism.
3. **Encrypt all merchant secrets at rest** (AES-256-GCM) — Store Password and any generated API keys.
4. **Verify the GHL SSO token** on every load of the settings panel; decrypt using the SSO key from the developer portal and confirm `locationId`, role, and permissions before rendering any merchant data.
5. **Validate the `apiKey` on every `queryUrl` request** from GHL before processing.
6. **Restrict ingress on verification/IPN endpoints to SSLCommerz's published IP ranges** where your hosting platform allows IP allowlisting (document this as a deploy-time config step if the platform is serverless/edge and can't easily allowlist).
7. **Rate-limit and signature-validate the IPN endpoint** independently of IP restriction, since IP allowlisting alone is not sufficient defense-in-depth.

---

## 7. Module-by-Module Build Spec

### 7.1 OAuth & App Install Flow
- `GET /api/oauth/callback?code=...` — exchange code for `access_token`/`refresh_token`, upsert `LocationProvider` row keyed by `locationId`.
- Token refresh utility, called lazily before any GHL API call if `ghlTokenExpiresAt` is within a 5-minute buffer.

### 7.2 Merchant Settings Panel (`/settings`, loaded as a GHL Custom Page iframe)
- On load, read the SSO token GHL appends to the URL, decrypt with the SSO key, extract `locationId`/role.
- Render a form: Store ID, Store Password (write-only, masked), sandbox/live toggle, provider type selector (One-Time / Recurring / SaaS Mode — gate the latter two behind a confirmation that the merchant understands the limitations in 7.8).
- On submit:
  - Encrypt and persist credentials.
  - Generate `liveApiKey`/`testApiKey`/`livePublishableKey`/`testPublishableKey` if not already present.
  - Call the **GHL Connect API** to register the provider with this payload:

| Field | Type | Required | Notes |
|---|---|---|---|
| `name` | String | Yes | Merchant-facing gateway name |
| `description` | String | Yes | Short tagline (cards, bKash, Nagad, Rocket) |
| `imageUrl` | URL | Yes | Public HTTPS logo URL |
| `locationId` | String | Yes | GHL sub-account ID |
| `paymentsUrl` | URL | Yes | Your checkout iframe endpoint (Section 7.3) |
| `queryUrl` | URL | Yes | Your verification endpoint (Section 7.7) |
| `live.apiKey` | String | Yes | |
| `live.publishableKey` | String | Yes | |
| `test.apiKey` | String | Yes | |
| `test.publishableKey` | String | Yes | |

### 7.3 Checkout Iframe Engine (`/pay`, public, loaded inside GHL's checkout iframe)

Implement this exact `postMessage` handshake (event names are fixed by the GHL platform contract — do not rename them):

| Step | Source → Target | Event | Payload |
|---|---|---|---|
| 1 | Iframe → Parent | `custom_provider_ready` | (none — signals the iframe is loaded) |
| 2 | Parent → Iframe | `payment_initiate_props` | order ID, transaction ID, amount, currency, customer profile, product metadata |
| 3 | Iframe → Backend | internal fetch | request a payment session (Section 7.4) |
| 4 | Iframe | — | `window.top.location.href = GatewayPageURL` (top-level redirect — nested iframe redirects are blocked by browser sandboxing) |
| 5 | Iframe → Parent | `custom_element_success_response` | `chargeId` (the SSLCommerz `val_id`) on confirmed success |
| 5b | Iframe → Parent | `custom_element_error_response` | error message on decline/failure |
| 5c | Iframe → Parent | `custom_element_close_response` | sent if the user cancels/closes the payment window |

Build the polling or websocket mechanism the iframe uses post-redirect to learn whether the backend has confirmed `VALID` status (the customer returns to your `success_url`/`fail_url`/`cancel_url`, not directly to the iframe — design the iframe to poll your backend by `tranId` until it observes a terminal status, then emit the appropriate event above).

### 7.4 SSLCommerz Session Creation (`POST` server-side, called from the checkout flow)

Endpoint: `https://sandbox.sslcommerz.com/gwprocess/v4/api.php` (sandbox) or `https://securepay.sslcommerz.com/gwprocess/v4/api.php` (live).

| Param | Type | Required | Notes |
|---|---|---|---|
| `store_id` | string(30) | Yes | |
| `store_passwd` | string(30) | Yes | Decrypt just-in-time |
| `total_amount` | decimal(10,2) | Yes | BDT 10.00–500,000.00 |
| `currency` | string(3) | Yes | e.g. `BDT`, `USD` |
| `tran_id` | string(30) | Yes | Unique — generate server-side, store in `Transaction.tranId` before the call |
| `success_url` | string(255) | Yes | `/api/payments/success` |
| `fail_url` | string(255) | Yes | `/api/payments/fail` |
| `cancel_url` | string(255) | Yes | `/api/payments/cancel` |
| `ipn_url` | string(255) | No (build it anyway) | `/api/payments/ipn` |
| `cus_name` / `cus_email` / `cus_phone` | string | Yes | Parsed from GHL customer profile in `payment_initiate_props` |
| `shipping_method` | string(50) | Yes | `"NO"` for virtual/SaaS products |
| `product_name` / `product_category` / `product_profile` | string | Yes | `product_profile` should be `non-physical-goods` for SaaS plans |

Response includes `GatewayPageURL` — return this to the checkout iframe for the top-level redirect (Section 7.3, step 4).

### 7.5 Callback & Verification Endpoints
- `POST/GET /api/payments/success`, `/fail`, `/cancel` — receive the redirect, extract `val_id` (on success), and **immediately call the SSLCommerz Validation API server-to-server** before touching the database:

```
GET https://sandbox.sslcommerz.com/validator/api/validationserverAPI.php
    ?val_id={val_id}&store_id={store_id}&store_passwd={store_passwd}&format=json
```

Treat the transaction as valid **only** if the response `status` is `VALID` or `VALIDATED`. Persist the full response (`tran_date`, `amount`, `store_amount`, `bank_tran_id`, `card_type`, `error`, etc.) into `Transaction.rawGatewayPayload` and update `status`.

### 7.6 IPN Listener (`POST /api/payments/ipn`)
- Treat as the authoritative source of truth, independent of whether the success-redirect ever fired.
- Verify payload signature using the store password.
- Re-run the same Validation API call as 7.5.
- Idempotent: if `Transaction.status` is already terminal (`VALID`/`FAILED`), log to `WebhookLog` and short-circuit rather than reprocessing side effects.

### 7.7 `queryUrl` Handler (`POST /api/payments/query`) — called BY GHL

| Param | Type | Purpose |
|---|---|---|
| `type` | string | `"verify"` \| `"charge_payment"` \| `"refund"` |
| `transactionId` | string | |
| `apiKey` | string | Validate against `LocationProvider.liveApiKey`/`testApiKey` |
| `chargeId` | string | the SSLCommerz `val_id` |
| `subscriptionId` | string | present for recurring/SaaS-mode requests |

- Validate `apiKey` first; reject with 401 if invalid.
- For `"verify"`: look up the transaction by `transactionId`/`chargeId`, confirm `status === VALID`, respond `{"success": true}` (or `{"success": false, "message": "..."}`).
- For `"charge_payment"` (Pattern 2/3 off-session charge): see 7.8.
- This endpoint must respond quickly and idempotently — GHL will retry on timeout/non-2xx.

### 7.8 Subscription / SaaS Mode Support (build all three)

**Pattern 1 — One-Time:** `providerType = "OneTime"` in the GHL Connect registration; no recurring logic required. This is the default and the fallback if a merchant disables recurring billing.

**Pattern 2 — GHL-Managed Manual Subscriptions:** GHL owns the billing schedule and either (a) sends the customer a manual invoice link per cycle (no extra work for you beyond standard one-time checkout), or (b) calls your `queryUrl` with `type: "charge_payment"` for off-session card-on-file charges. Since **SSLCommerz does not natively support card tokenization for off-session charges**, implement this path as:
  - If the merchant has *not* enabled tokenization: reject `charge_payment` requests with a clear error directing GHL to fall back to manual invoicing.
  - If tokenization is available/approved by SSLCommerz for that merchant: store the token reference (not raw card data) returned at first checkout, and use it to initiate off-session sessions on `charge_payment`. Flag this as requiring SSLCommerz's explicit gateway approval — document this as a manual prerequisite, don't assume it's available by default.

**Pattern 3 — SaaS Mode:** Register the provider with `Recurring & Off Session` capability and `SaaS Mode` enabled in the GHL Connect payload. Build the handlers for:
  - Initial agency/sub-account checkout (same flow as 7.3–7.5).
  - GHL-coordinated downstream sub-account creation and plan attachment (your middleware just needs to return success/failure correctly from `queryUrl` — GHL owns the orchestration).
  - Wallet top-ups as a variant of the one-time flow with a different `product_profile`/metadata tag so they're distinguishable in reporting.

Build a `Subscription.pattern` field (already in the schema) so reporting and the settings panel can show which pattern is active per location.

---

## 8. Environment Variables

```
GHL_CLIENT_ID=
GHL_CLIENT_SECRET=
GHL_SSO_KEY=
GHL_OAUTH_REDIRECT_URI=
DATABASE_URL=postgresql://...
ENCRYPTION_KEY=          # 32-byte key for AES-256-GCM, base64-encoded
SSLCZ_SANDBOX_BASE_URL=https://sandbox.sslcommerz.com
SSLCZ_LIVE_BASE_URL=https://securepay.sslcommerz.com
APP_BASE_URL=            # public URL of this deployment, used to build success/fail/cancel/ipn/query URLs
```

---

## 9. Suggested Folder Structure

```
/app
  /settings/page.tsx              # merchant settings panel (iframe)
  /pay/page.tsx                   # checkout iframe page
  /api
    /oauth/callback/route.ts
    /payments
      /success/route.ts
      /fail/route.ts
      /cancel/route.ts
      /ipn/route.ts
      /query/route.ts
      /session/route.ts           # internal: creates SSLCommerz session, called by /pay
/lib
  /ghl
    client.ts                     # GHL API wrapper (orders, products, connect API)
    sso.ts                        # SSO token decrypt/verify
    oauth.ts                      # token exchange + refresh
  /sslcommerz
    client.ts                     # session creation + validation API calls
    signature.ts                  # IPN signature verification
  /crypto
    aes.ts                        # AES-256-GCM encrypt/decrypt helpers
  /db
    prisma.ts
/prisma/schema.prisma
```

---

## 10. Testing Plan

- Sandbox test cards: Visa `4111111111111111`, Mastercard `5111111111111111`.
- Scenarios to cover before calling v1 done:
  1. Successful one-time payment end-to-end (checkout → SSLCommerz → success redirect → validation → GHL `queryUrl` confirms → invoice marked paid).
  2. Failed/declined payment → `fail_url` → status reflected correctly, no false-positive success.
  3. User abandons mid-checkout → `cancel_url` handled, no orphaned `PENDING` transactions left unresolved (add a cleanup/expiry job).
  4. Browser closed before redirect completes → IPN alone drives the status update, confirm the polling iframe still eventually reflects the correct terminal state on next load.
  5. Replay/duplicate IPN → idempotency holds, no double-processing.
  6. Invalid/forged `queryUrl` request (bad `apiKey`) → rejected with 401, never returns `{"success": true}`.
  7. SSO token tampering on the settings panel URL → access denied.
  8. Each of the three subscription patterns at least smoke-tested in sandbox.

---

## 11. Build Phases (Task List for the Agent)

1. **Scaffold:** Next.js + TypeScript project, Prisma + Postgres connection, base folder structure, env var loading/validation.
2. **OAuth:** `/api/oauth/callback`, token storage, refresh utility.
3. **Encryption + DB:** Prisma schema migration, AES-256-GCM helpers, `LocationProvider` CRUD.
4. **Settings Panel:** SSO verify, credential form, GHL Connect API registration call.
5. **Checkout Engine:** `/pay` page, `postMessage` handshake, session creation call to SSLCommerz, top-level redirect.
6. **Callbacks + Validation:** success/fail/cancel routes, SSLCommerz Validation API integration, status persistence.
7. **IPN Listener:** signature verification, idempotent processing, `WebhookLog` writes.
8. **`queryUrl` Handler:** `verify` type fully working end-to-end first; then `charge_payment`/`refund`.
9. **Subscription Patterns:** Pattern 1 default, then Pattern 2 (manual + gated tokenized charge), then Pattern 3 (SaaS Mode registration + handlers).
10. **Security Hardening:** IP allowlisting where the host platform supports it, rate limiting on IPN/query endpoints, audit log review.
11. **Sandbox Test Pass:** run through every scenario in Section 10.
12. **Production Prep:** live credentials wiring, README with the manual GHL Developer Portal setup steps, deployment instructions.

Work through these phases sequentially. After each phase, summarize what was built and any open questions before proceeding — particularly flag if SSLCommerz tokenization approval status is unknown, since Pattern 2's off-session charge path depends on it.

---

## 12. Definition of Done (v1)

- [ ] OAuth install flow works for a fresh GHL location.
- [ ] Settings panel authenticates via SSO and successfully registers the provider via the Connect API.
- [ ] A test sandbox payment completes end-to-end and the GHL invoice is marked paid.
- [ ] A failed/cancelled payment is handled without false success states.
- [ ] IPN-only completion path (no success redirect) still resolves correctly.
- [ ] `queryUrl` rejects invalid `apiKey` requests.
- [ ] All merchant secrets are encrypted at rest; none appear in logs.
- [ ] All three subscription patterns are registered/selectable, with Pattern 2's tokenized path explicitly gated and documented as dependent on SSLCommerz approval.
- [ ] README documents the manual GHL Marketplace app registration steps (scopes, redirect URI, SSO key).

---

## 13. Operating Principles for the Agent (carry through every phase)

1. Never confirm a payment based on a client-side/frontend event alone — server-to-server validation against SSLCommerz is mandatory every time.
2. The IPN listener is the reliability backstop, not an optional extra.
3. Encrypt every merchant secret at rest; decrypt only just-in-time, never log plaintext.
4. Validate every inbound webhook/query signature or API key before acting on it.
5. Keep the checkout iframe's only privileged action as the top-level redirect — all sensitive logic (session creation, validation) happens server-side.
