import crypto from "crypto";
import { prisma } from "./lib/db/prisma";
import { encrypt } from "./lib/crypto/aes";
import { connectCustomProvider } from "./lib/ghl/client";

async function main() {
  const locationId = "rqLIPNG5ot0rHYaQezOk";
  const sslczStoreId = "zeons6a4369dfb801d";
  const storePasswordPlain = "zeons6a4369dfb801d@ssl";
  const sslczEnvironment = "sandbox";

  console.log(`Connecting location ${locationId}...`);

  // Find existing provider
  const existing = await prisma.locationProvider.findUnique({
    where: { locationId },
  });

  if (!existing) {
    throw new Error(`LocationProvider not found for location: ${locationId}`);
  }

  // Encrypt store password
  const sslczStorePasswordEnc = encrypt(storePasswordPlain);

  // Generate API and publishable keys if they don't exist
  const testApiKey = existing.testApiKey || `test_key_${crypto.randomBytes(24).toString("hex")}`;
  const testPublishableKey = existing.testPublishableKey || `test_pub_${crypto.randomBytes(24).toString("hex")}`;
  const liveApiKey = existing.liveApiKey || `live_key_${crypto.randomBytes(24).toString("hex")}`;
  const livePublishableKey = existing.livePublishableKey || `live_pub_${crypto.randomBytes(24).toString("hex")}`;

  // Update in database first
  await prisma.locationProvider.update({
    where: { locationId },
    data: {
      sslczStoreId,
      sslczStorePasswordEnc,
      sslczEnvironment,
      providerType: "OneTime",
      testApiKey,
      testPublishableKey,
      liveApiKey,
      livePublishableKey,
    },
  });

  console.log("Database record updated successfully.");

  // Construct connect payload for GHL API
  const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "https://b43ih3-ip-144-48-163-118.tunnelmole.net";
  const connectPayload = {
    name: "SSLCommerz",
    description: "Cards, bKash, Nagad, Rocket",
    imageUrl: `${APP_URL}/logo.png`,
    paymentsUrl: `${APP_URL}/pay`,
    queryUrl: `${APP_URL}/api/payments/query`,
    live: {
      apiKey: liveApiKey,
      publishableKey: livePublishableKey,
    },
    test: {
      apiKey: testApiKey,
      publishableKey: testPublishableKey,
    },
  };

  console.log("Calling GHL connectCustomProvider with payload:", JSON.stringify(connectPayload, null, 2));

  const ghlResponse = await connectCustomProvider(locationId, connectPayload);
  
  console.log("GoHighLevel connect response:");
  console.log(JSON.stringify(ghlResponse, null, 2));
  console.log("\nSUCCESS! Custom provider is connected and registered on GoHighLevel.");
  console.log(`Your test publishable key is: ${testPublishableKey}`);
}

main()
  .catch((e) => {
    console.error("Connection failed:", e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
