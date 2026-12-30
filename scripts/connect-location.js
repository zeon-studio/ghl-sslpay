#!/usr/bin/env node
/**
 * scripts/connect-location.js
 *
 * One-off admin tool: seeds SSLCommerz credentials for a LocationProvider row
 * and calls the GHL API (provider config → connect → verify) for a given location.
 *
 * Usage:
 *   node scripts/connect-location.js <locationId> <storeId> <storePassword> [sandbox|live]
 *
 * Example:
 *   node scripts/connect-location.js rqLIPNG5ot0rHYaQezOk zeons6a4369dfb801d "zeons6a4369dfb801d@ssl" sandbox
 *
 * Required env vars (from .env):
 *   DATABASE_URL, ENCRYPTION_KEY, NEXT_PUBLIC_APP_URL
 */

const { Client } = require("pg");
const crypto = require("crypto");
const { withVerifiedSsl } = require("../lib/db/connection-url.ts");

require("dotenv").config();

// ── CLI args ─────────────────────────────────────────────────────────────────
const [, , locationId, sslczStoreId, storePasswordPlain, envArg] = process.argv;

if (!locationId || !sslczStoreId || !storePasswordPlain) {
  console.error(
    "Usage: node scripts/connect-location.js <locationId> <storeId> <storePassword> [sandbox|live]",
  );
  process.exit(1);
}

const sslczEnvironment = envArg === "live" ? "live" : "sandbox";

// ── Encryption ───────────────────────────────────────────────────────────────
const ENCRYPTION_KEY = process.env.ENCRYPTION_KEY;
if (!ENCRYPTION_KEY) {
  throw new Error("ENCRYPTION_KEY environment variable is not defined");
}
const key = Buffer.from(ENCRYPTION_KEY, "base64");

function encrypt(text) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv("aes-256-gcm", key, iv);
  let encrypted = cipher.update(text, "utf8", "hex");
  encrypted += cipher.final("hex");
  const authTag = cipher.getAuthTag().toString("hex");
  return `${iv.toString("hex")}:${authTag}:${encrypted}`;
}

// ── Main ─────────────────────────────────────────────────────────────────────
async function main() {
  console.log(`\nConnecting location ${locationId} (${sslczEnvironment})...\n`);

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL environment variable is not defined");
  }
  const dbClient = new Client({
    connectionString: withVerifiedSsl(process.env.DATABASE_URL),
  });
  await dbClient.connect();

  // 1. Fetch existing provider record
  const getRes = await dbClient.query(
    'SELECT * FROM "LocationProvider" WHERE "locationId" = $1;',
    [locationId],
  );
  if (getRes.rows.length === 0) {
    throw new Error(`LocationProvider not found for location: ${locationId}`);
  }
  const existing = getRes.rows[0];

  // 2. Generate or reuse API keys
  const testApiKey =
    existing.testApiKey || `test_key_${crypto.randomBytes(24).toString("hex")}`;
  const testPublishableKey =
    existing.testPublishableKey ||
    `test_pub_${crypto.randomBytes(24).toString("hex")}`;
  const liveApiKey =
    existing.liveApiKey || `live_key_${crypto.randomBytes(24).toString("hex")}`;
  const livePublishableKey =
    existing.livePublishableKey ||
    `live_pub_${crypto.randomBytes(24).toString("hex")}`;

  const sslczStorePasswordEnc = encrypt(storePasswordPlain);

  // 3. Update DB
  await dbClient.query(
    `
    UPDATE "LocationProvider"
    SET
      "sslczStoreId"          = $1,
      "sslczStorePasswordEnc" = $2,
      "sslczEnvironment"      = $3,
      "providerType"          = $4,
      "testApiKey"            = $5,
      "testPublishableKey"    = $6,
      "liveApiKey"            = $7,
      "livePublishableKey"    = $8,
      "updatedAt"             = NOW()
    WHERE "locationId" = $9;
  `,
    [
      sslczStoreId,
      sslczStorePasswordEnc,
      sslczEnvironment,
      "OneTime",
      testApiKey,
      testPublishableKey,
      liveApiKey,
      livePublishableKey,
      locationId,
    ],
  );

  console.log("✅ Database updated successfully.");

  // 4. Call GHL APIs
  const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
  const token = existing.ghlAccessToken;

  if (!token) {
    console.warn(
      "\n⚠️  No ghlAccessToken found for this location. Skipping GHL API calls.",
    );
    await dbClient.end();
    console.log(`\nTest publishable key: ${testPublishableKey}`);
    return;
  }

  const GHL_BASE = "https://services.leadconnectorhq.com";
  const headers = {
    Authorization: `Bearer ${token}`,
    Version: "2021-07-28",
    "Content-Type": "application/json",
  };

  // Step A: Create / update the provider base config
  const providerConfigPayload = {
    name: "SSLPay",
    description: "Cards, bKash, Nagad, Rocket",
    imageUrl: `${APP_URL}/logo.png`,
    paymentsUrl: `${APP_URL}/pay`,
    queryUrl: `${APP_URL}/api/payments/query`,
    supportsSubscriptionSchedule: false,
  };

  console.log("Step 1: Creating/updating GHL provider config...");
  const providerRes = await fetch(
    `${GHL_BASE}/payments/custom-provider/provider?locationId=${locationId}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(providerConfigPayload),
    },
  );
  const providerText = await providerRes.text();
  console.log("  Status :", providerRes.status);
  console.log("  Response:", providerText);

  if (!providerRes.ok && providerRes.status !== 409) {
    console.error("\n❌ Failed to create provider config. Aborting.");
    await dbClient.end();
    return;
  }

  // Step B: Connect provider with API keys
  const connectPayload = {
    live: { apiKey: liveApiKey, publishableKey: livePublishableKey },
    test: { apiKey: testApiKey, publishableKey: testPublishableKey },
  };

  console.log("\nStep 2: Calling GHL connect endpoint...");
  const ghlResponse = await fetch(
    `${GHL_BASE}/payments/custom-provider/connect?locationId=${locationId}`,
    {
      method: "POST",
      headers,
      body: JSON.stringify(connectPayload),
    },
  );
  const resText = await ghlResponse.text();
  console.log("  Status :", ghlResponse.status);
  console.log("  Response:", resText);

  // Step C: Register capabilities (refunds, subscription schedules)
  const capabilitiesPayload = {
    supportsRefunds: true,
    supportsSubscriptionSchedules: false,
  };

  console.log("\nStep 3: Updating GHL provider capabilities...");
  const capsRes = await fetch(
    `${GHL_BASE}/payments/custom-provider/capabilities?locationId=${locationId}`,
    {
      method: "PUT",
      headers,
      body: JSON.stringify(capabilitiesPayload),
    },
  );
  const capsText = await capsRes.text();
  console.log("  Status :", capsRes.status);
  console.log("  Response:", capsText);

  // Step D: Verify the stored config
  console.log("\nStep 4: Verifying GHL provider config...");
  const verifyRes = await fetch(
    `${GHL_BASE}/payments/custom-provider/connect?locationId=${locationId}`,
    { method: "GET", headers },
  );
  const verifyText = await verifyRes.text();
  console.log("  Status :", verifyRes.status);
  console.log("  Response:", verifyText);

  await dbClient.end();

  if (ghlResponse.ok) {
    console.log(
      "\n✅ SUCCESS! Custom provider is connected and registered on GoHighLevel.",
    );
    console.log(`   Test publishable key: ${testPublishableKey}`);
  } else {
    console.error("\n❌ GHL Connect request failed. See response above.");
    process.exit(1);
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
