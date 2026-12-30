#!/usr/bin/env node
/**
 * scripts/check-provider.js
 *
 * Diagnostic: reads the GHL custom provider config + capabilities for a location.
 * Usage: node scripts/check-provider.js [locationId]
 */

const { Client } = require("pg");
const { readFileSync } = require("fs");
const { join } = require("path");
const { withVerifiedSsl } = require("../lib/db/connection-url.ts");

// Load .env manually (dotenv not installed)
const envPath = join(__dirname, "../.env");
const envLines = readFileSync(envPath, "utf8").split("\n");
for (const line of envLines) {
  const trimmed = line.trim();
  if (!trimmed || trimmed.startsWith("#")) continue;
  const eqIdx = trimmed.indexOf("=");
  if (eqIdx === -1) continue;
  const key = trimmed.slice(0, eqIdx).trim();
  const val = trimmed.slice(eqIdx + 1).trim().replace(/^"|"$/g, "");
  if (!process.env[key]) process.env[key] = val;
}

const locationId = process.argv[2] || "rqLIPNG5ot0rHYaQezOk";
const GHL_BASE = "https://services.leadconnectorhq.com";

async function main() {
  console.log(`\nChecking GHL provider for location: ${locationId}\n`);

  if (!process.env.DATABASE_URL) {
    throw new Error("DATABASE_URL environment variable is not defined");
  }
  const dbClient = new Client({
    connectionString: withVerifiedSsl(process.env.DATABASE_URL),
  });
  await dbClient.connect();

  const res = await dbClient.query(
    'SELECT "ghlAccessToken", "updatedAt" FROM "LocationProvider" WHERE "locationId" = $1 LIMIT 1',
    [locationId]
  );
  await dbClient.end();

  if (res.rows.length === 0) {
    console.error("❌ LocationProvider row not found in DB");
    process.exit(1);
  }

  const { ghlAccessToken: token, updatedAt } = res.rows[0];
  console.log("✅ Found token (updatedAt:", updatedAt, ")\n");

  const headers = {
    Authorization: `Bearer ${token}`,
    Version: "2021-07-28",
    "Content-Type": "application/json",
  };

  // 1. GET the provider config
  console.log("--- GET /payments/custom-provider/provider ---");
  const providerRes = await fetch(
    `${GHL_BASE}/payments/custom-provider/provider?locationId=${locationId}`,
    { method: "GET", headers }
  );
  console.log("Status:", providerRes.status);
  const providerBody = await providerRes.json().catch(() => providerRes.text());
  console.log(JSON.stringify(providerBody, null, 2));

  // 2. GET the connect/capabilities config
  console.log("\n--- GET /payments/custom-provider/connect ---");
  const connectRes = await fetch(
    `${GHL_BASE}/payments/custom-provider/connect?locationId=${locationId}`,
    { method: "GET", headers }
  );
  console.log("Status:", connectRes.status);
  const connectBody = await connectRes.json().catch(() => connectRes.text());
  console.log(JSON.stringify(connectBody, null, 2));
  // 3. PUT capabilities
  console.log("\n--- PUT /payments/custom-provider/capabilities ---");
  const capsPayload = {
    supportsRefunds: true,
    supportsSubscriptionSchedules: false,
  };
  console.log("Sending:", JSON.stringify(capsPayload));
  const capsRes = await fetch(
    `${GHL_BASE}/payments/custom-provider/capabilities?locationId=${locationId}`,
    {
      method: "PUT",
      headers,
      body: JSON.stringify(capsPayload),
    }
  );
  console.log("Status:", capsRes.status);
  const capsBody = await capsRes.json().catch(() => capsRes.text());
  console.log(JSON.stringify(capsBody, null, 2));

  // 4. Also try with Version: v3
  console.log("\n--- PUT /payments/custom-provider/capabilities (Version: v3) ---");
  const capsRes2 = await fetch(
    `${GHL_BASE}/payments/custom-provider/capabilities?locationId=${locationId}`,
    {
      method: "PUT",
      headers: { ...headers, Version: "v3" },
      body: JSON.stringify(capsPayload),
    }
  );
  console.log("Status:", capsRes2.status);
  const capsBody2 = await capsRes2.json().catch(() => capsRes2.text());
  console.log(JSON.stringify(capsBody2, null, 2));
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
