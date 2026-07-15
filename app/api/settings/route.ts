import { encrypt } from "@/lib/crypto/aes";
import { prisma } from "@/lib/db/prisma";
import { connectCustomProvider, createProviderConfig, updateProviderCapabilities } from "@/lib/ghl/client";
import { decryptSSOToken } from "@/lib/ghl/sso";
import { provisionLocationFromAgency } from "@/lib/ghl/oauth";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

// test_sso_token bypasses real GHL SSO verification and targets a hardcoded
// locationId — must never be honored outside local development.
const ALLOW_TEST_SSO_TOKEN = process.env.NODE_ENV !== "production";

export async function POST(request: NextRequest) {
  try {
    const {
      token,
      sslczStoreId,
      sslczStorePassword,
      sslczEnvironment,
      providerType,
    } = await request.json();

    if (!token) {
      return NextResponse.json({ error: "Missing SSO token" }, { status: 400 });
    }

    let context;
    if (token === "test_sso_token" && ALLOW_TEST_SSO_TOKEN) {
      context = {
        activeLocation: "rqLIPNG5ot0rHYaQezOk",
        user: {
          name: "Sandbox Tester",
          email: "test@example.com",
        },
      };
    } else {
      context = decryptSSOToken(token);
    }

    const locationId = context.activeLocation;

    if (!locationId) {
      return NextResponse.json(
        {
          error:
            "Open SSLPay from a sub-account/location. Custom payment provider settings are configured per location, not directly at agency level.",
        },
        { status: 401 },
      );
    }

    // Retrieve existing provider configuration
    let existing = await prisma.locationProvider.findUnique({
      where: { locationId },
    });

    if (!existing) {
      if (token === "test_sso_token" && ALLOW_TEST_SSO_TOKEN) {
        // Auto-create a mock provider row for development sandbox
        existing = await prisma.locationProvider.create({
          data: {
            locationId,
            ghlAccessToken: "mock_access_token",
            ghlRefreshToken: "mock_refresh_token",
            ghlTokenExpiresAt: new Date(Date.now() + 3600 * 1000),
            sslczStoreId: "",
            sslczStorePasswordEnc: "",
            liveApiKey: "",
            livePublishableKey: "",
            testApiKey: "",
            testPublishableKey: "",
          },
        });
      } else if (context.companyId) {
        // The app may only be installed at the agency level so far — mint a
        // location-scoped token from the agency token and provision this
        // location on the fly instead of failing outright.
        try {
          existing = await provisionLocationFromAgency(
            context.companyId,
            locationId,
          );
        } catch (err) {
          console.error("Failed to provision location from agency token:", err);
          return NextResponse.json(
            {
              error:
                "Application is not installed in this location. Please reinstall from your CRM's app marketplace.",
            },
            { status: 404 },
          );
        }
      } else {
        return NextResponse.json(
          {
            error:
              "Application is not installed in this location. Please reinstall from your CRM's app marketplace.",
          },
          { status: 404 },
        );
      }
    }

    // Encrypt password if provided
    let sslczStorePasswordEnc = existing.sslczStorePasswordEnc;
    if (sslczStorePassword) {
      sslczStorePasswordEnc = encrypt(sslczStorePassword);
    } else if (!sslczStorePasswordEnc) {
      return NextResponse.json(
        { error: "Store Password is required" },
        { status: 400 },
      );
    }

    // Generate keys if not already present
    const liveApiKey =
      existing.liveApiKey ||
      `live_key_${crypto.randomBytes(24).toString("hex")}`;
    const livePublishableKey =
      existing.livePublishableKey ||
      `live_pub_${crypto.randomBytes(24).toString("hex")}`;
    const testApiKey =
      existing.testApiKey ||
      `test_key_${crypto.randomBytes(24).toString("hex")}`;
    const testPublishableKey =
      existing.testPublishableKey ||
      `test_pub_${crypto.randomBytes(24).toString("hex")}`;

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
      live: {
        apiKey: liveApiKey,
        publishableKey: livePublishableKey,
      },
      test: {
        apiKey: testApiKey,
        publishableKey: testPublishableKey,
      },
    };

    let ghlResponse = null;
    if (token === "test_sso_token" && ALLOW_TEST_SSO_TOKEN) {
      // test_sso_token is a dev bypass — never call real GHL API with a mock token
      ghlResponse = {
        message: "Mock GHL Connect Success (Bypassed for test_sso_token)",
      };
    } else {
      // Step A: ensure base provider config exists (prevents 422)
      await createProviderConfig(locationId, {
        name: "SSLPay",
        description: "Cards, bKash, Nagad, Rocket",
        imageUrl: `${APP_URL}/logo.png`,
        paymentsUrl: `${APP_URL}/pay`,
        queryUrl: `${APP_URL}/api/payments/query`,
        supportsSubscriptionSchedule: providerType !== "OneTime",
        supportsRefund: true,
        supportsSubscription: providerType !== "OneTime",
      });
      // Step B: register API keys for this location
      ghlResponse = await connectCustomProvider(locationId, connectPayload);
      // Step C: update provider capabilities in GHL
      await updateProviderCapabilities(locationId, {
        supportsRefunds: true,
        supportsSubscriptionSchedules: providerType !== "OneTime",
      });
    }

    return NextResponse.json({
      success: true,
      message: "Settings saved and provider connected successfully",
      ghlResponse,
    });
  } catch (err: unknown) {
    console.error("Failed to save settings:", err);
    const message =
      err instanceof Error ? err.message : "Failed to save settings";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
