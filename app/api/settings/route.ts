import { NextRequest, NextResponse } from "next/server";
import { decryptSSOToken } from "@/lib/ghl/sso";
import { prisma } from "@/lib/db/prisma";
import { encrypt } from "@/lib/crypto/aes";
import { connectCustomProvider } from "@/lib/ghl/client";
import crypto from "crypto";

export async function POST(request: NextRequest) {
  try {
    const { token, sslczStoreId, sslczStorePassword, sslczEnvironment, providerType } = await request.json();

    if (!token) {
      return NextResponse.json({ error: "Missing SSO token" }, { status: 400 });
    }

    const context = decryptSSOToken(token);
    const locationId = context.activeLocation?.id;

    if (!locationId) {
      return NextResponse.json(
        { error: "Unauthorized: Missing active location context" },
        { status: 401 }
      );
    }

    // Retrieve existing provider configuration
    const existing = await prisma.locationProvider.findUnique({
      where: { locationId },
    });

    if (!existing) {
      return NextResponse.json(
        { error: "Application is not installed in this location. Please reinstall from GHL Marketplace." },
        { status: 404 }
      );
    }

    // Encrypt password if provided
    let sslczStorePasswordEnc = existing.sslczStorePasswordEnc;
    if (sslczStorePassword) {
      sslczStorePasswordEnc = encrypt(sslczStorePassword);
    } else if (!sslczStorePasswordEnc) {
      return NextResponse.json({ error: "Store Password is required" }, { status: 400 });
    }

    // Generate keys if not already present
    const liveApiKey = existing.liveApiKey || `live_key_${crypto.randomBytes(24).toString("hex")}`;
    const livePublishableKey = existing.livePublishableKey || `live_pub_${crypto.randomBytes(24).toString("hex")}`;
    const testApiKey = existing.testApiKey || `test_key_${crypto.randomBytes(24).toString("hex")}`;
    const testPublishableKey = existing.testPublishableKey || `test_pub_${crypto.randomBytes(24).toString("hex")}`;

    // Update settings in database
    await prisma.locationProvider.update({
      where: { locationId },
      data: {
        sslczStoreId,
        sslczStorePasswordEnc,
        sslczEnvironment,
        providerType,
        liveApiKey,
        livePublishableKey,
        testApiKey,
        testPublishableKey,
      },
    });

    // Call GHL Connect API to register this custom provider
    const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";
    
    const connectPayload = {
      name: "SSLCommerz",
      description: "Cards, bKash, Nagad, Rocket",
      imageUrl: `${APP_URL}/logo.png`,
      locationId,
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

    const ghlResponse = await connectCustomProvider(locationId, connectPayload);

    return NextResponse.json({
      success: true,
      message: "Settings saved and provider connected successfully",
      ghlResponse,
    });
  } catch (err: any) {
    console.error("Failed to save settings:", err);
    return NextResponse.json(
      { error: err.message || "Failed to save settings" },
      { status: 500 }
    );
  }
}
