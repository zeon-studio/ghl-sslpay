const { Client } = require("pg");
const crypto = require("crypto");

// Load env variables
require("dotenv").config();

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

async function main() {
  const locationId = "rqLIPNG5ot0rHYaQezOk";
  const sslczStoreId = "zeons6a4369dfb801d";
  const storePasswordPlain = "zeons6a4369dfb801d@ssl";
  const sslczEnvironment = "sandbox";

  console.log(`Connecting location ${locationId} directly...`);

  const dbClient = new Client({
    connectionString: process.env.DATABASE_URL,
  });
  await dbClient.connect();

  // 1. Get existing provider record
  const getRes = await dbClient.query(
    'SELECT * FROM "LocationProvider" WHERE "locationId" = $1;',
    [locationId],
  );
  if (getRes.rows.length === 0) {
    throw new Error(`LocationProvider not found for location: ${locationId}`);
  }
  const existing = getRes.rows[0];

  // 2. Generate keys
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
      "sslczStoreId" = $1,
      "sslczStorePasswordEnc" = $2,
      "sslczEnvironment" = $3,
      "providerType" = $4,
      "testApiKey" = $5,
      "testPublishableKey" = $6,
      "liveApiKey" = $7,
      "livePublishableKey" = $8,
      "updatedAt" = NOW()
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

  console.log("Database updated successfully.");

  // 4. Call GHL APIs: first create the provider config, then connect
  const APP_URL =
    process.env.NEXT_PUBLIC_APP_URL ||
    "https://b43ih3-ip-144-48-163-118.tunnelmole.net";
  const token = existing.ghlAccessToken;

  const GHL_BASE = "https://services.leadconnectorhq.com";
  const headers = {
    Authorization: `Bearer ${token}`,
    Version: "v3",
    "Content-Type": "application/json",
  };

  // Step A: Create (or update) the provider config — this is what sets the "base config"
  const providerConfigPayload = {
    name: "SSLPay",
    description: "Cards, bKash, Nagad, Rocket",
    imageUrl: `${APP_URL}/logo.png`,
    paymentsUrl: `${APP_URL}/pay`,
    queryUrl: `${APP_URL}/api/payments/query`,
    supportsSubscriptionSchedule: existing.providerType !== "OneTime",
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
  console.log("Provider Config Status:", providerRes.status);
  console.log("Provider Config Response:", providerText);

  if (!providerRes.ok && providerRes.status !== 409) {
    // 409 = already exists, which is fine
    console.error("Failed to create provider config. Cannot proceed.");
    await dbClient.end();
    return;
  }

  // Step B: Connect the provider with API keys
  const connectPayload = {
    live: {
      apiKey: liveApiKey,
      publishableKey: livePublishableKey,
    },
    test: {
      apiKey: testApiKey,
      publishableKey: testPublishableKey,
    },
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
  console.log("GHL Connect Status:", ghlResponse.status);
  console.log("GHL Connect Response:", resText);

  // Step C: Fetch effective provider config to verify GHL has persisted activation details
  console.log("\nStep 3: Fetching effective provider config from GHL...");
  const verifyRes = await fetch(
    `${GHL_BASE}/payments/custom-provider/connect?locationId=${locationId}`,
    {
      method: "GET",
      headers,
    },
  );
  const verifyText = await verifyRes.text();
  console.log("GHL Verify Status:", verifyRes.status);
  console.log("GHL Verify Response:", verifyText);

  await dbClient.end();

  if (ghlResponse.ok) {
    console.log(
      "\nSUCCESS! Custom provider is connected and registered on GoHighLevel.",
    );
    console.log(`Your test publishable key is: ${testPublishableKey}`);
  } else {
    console.error("GHL Connect request failed.");
  }
}

main().catch(console.error);
