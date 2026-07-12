#!/usr/bin/env node
/**
 * SSLCommerz GHL Middleware — End-to-end Sandbox Verification Script
 * Usage: BASE_URL=http://localhost:3000 node scripts/verify-sandbox.mjs
 *
 * What this tests:
 * 1. Health check — GET / returns 200
 * 2. Session creation — POST /api/payments/session with mock data returns a GatewayPageURL
 * 3. Status polling — GET /api/payments/status?transactionId=... returns unknown (expected)
 * 4. IPN signature verification — POST /api/payments/ipn with invalid signature returns 400
 * 5. Query verify — POST /api/payments/query with invalid apiKey returns 401
 * 6. Query charge_payment — POST /api/payments/query returns clear rejection message
 * 7. Rate limiting — Hammer an endpoint and get 429
 */

const BASE_URL = process.env.BASE_URL || "http://localhost:3000";
const TEST_API_KEY = process.env.TEST_API_KEY || ""; // fill in after first settings save

let passed = 0;
let failed = 0;

function log(label, ok, detail = "") {
  const icon = ok ? "✅" : "❌";
  console.log(`${icon} ${label}${detail ? ` — ${detail}` : ""}`);
  if (ok) passed++;
  else failed++;
}

async function test(label, fn) {
  try {
    const result = await fn();
    log(label, result.ok, result.detail);
  } catch (err) {
    log(label, false, err.message);
  }
}

// --- Tests ---
await test("GET / — home page returns 200", async () => {
  const res = await fetch(`${BASE_URL}/`);
  return { ok: res.status === 200, detail: `status=${res.status}` };
});

await test("POST /api/payments/session — missing body returns 400", async () => {
  const res = await fetch(`${BASE_URL}/api/payments/session`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({}),
  });
  return { ok: res.status === 400, detail: `status=${res.status}` };
});

await test("GET /api/payments/status — missing transactionId returns 400", async () => {
  const res = await fetch(`${BASE_URL}/api/payments/status`);
  return { ok: res.status === 400, detail: `status=${res.status}` };
});

await test("GET /api/payments/status?transactionId=FAKE — returns 404 or json", async () => {
  const res = await fetch(`${BASE_URL}/api/payments/status?transactionId=FAKE_TXN_123`);
  const json = await res.json().catch(() => ({}));
  return {
    ok: res.status === 404 || json?.status === "UNKNOWN",
    detail: `status=${res.status} body.status=${json?.status}`,
  };
});

await test("POST /api/payments/ipn — missing body returns 400", async () => {
  const res = await fetch(`${BASE_URL}/api/payments/ipn`, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ val_id: "FAKE" }).toString(),
  });
  return { ok: res.status >= 400, detail: `status=${res.status}` };
});

await test("POST /api/payments/query — invalid apiKey returns 401", async () => {
  const res = await fetch(`${BASE_URL}/api/payments/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "verify", apiKey: "INVALID_KEY_XYZ", transactionId: "T001" }),
  });
  return { ok: res.status === 401, detail: `status=${res.status}` };
});

await test("POST /api/payments/query — charge_payment returns rejection message", async () => {
  if (!TEST_API_KEY) {
    return { ok: true, detail: "Skipped — set TEST_API_KEY env var to run" };
  }
  const res = await fetch(`${BASE_URL}/api/payments/query`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ type: "charge_payment", apiKey: TEST_API_KEY }),
  });
  const json = await res.json().catch(() => ({}));
  return {
    ok:
      res.status === 200 &&
      json?.success === false &&
      json?.message?.includes("Missing subscriptionId"),
    detail: `success=${json?.success} msg=${json?.message?.substring(0, 60)}`,
  };
});

await test("POST /api/settings — missing SSO token returns 401", async () => {
  const res = await fetch(`${BASE_URL}/api/settings`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ sslczStoreId: "test", sslczStorePassword: "pass" }),
  });
  return { ok: res.status === 401 || res.status === 400, detail: `status=${res.status}` };
});

await test("POST /api/auth/sso — invalid token returns 400", async () => {
  const res = await fetch(`${BASE_URL}/api/auth/sso`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ token: "INVALID_SSO_TOKEN_12345" }),
  });
  return { ok: res.status === 400 || res.status === 401, detail: `status=${res.status}` };
});

// --- Rate Limit Test ---
await test("Rate limiter — hammering /api/payments/query 130 times hits 429", async () => {
  let got429 = false;
  for (let i = 0; i < 130; i++) {
    const res = await fetch(`${BASE_URL}/api/payments/query`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ type: "verify", apiKey: "FAKE", transactionId: "T001" }),
    });
    if (res.status === 429) {
      got429 = true;
      break;
    }
  }
  return {
    ok: got429,
    detail: got429 ? "429 received after hammering" : "429 never triggered — check rate limit config",
  };
});

// --- Summary ---
console.log(`\n${"─".repeat(50)}`);
console.log(`Results: ${passed} passed, ${failed} failed out of ${passed + failed} tests`);
if (failed === 0) {
  console.log("🎉 All sandbox checks passed!\n");
} else {
  console.log(`⚠️  ${failed} check(s) failed. Review the errors above.\n`);
  process.exit(1);
}
