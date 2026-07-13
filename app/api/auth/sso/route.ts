import { NextRequest, NextResponse } from "next/server";
import { decryptSSOToken } from "@/lib/ghl/sso";
import { prisma } from "@/lib/db/prisma";
import {
  searchAgencyLocations,
  type GHLLocationSummary,
} from "@/lib/ghl/locations";

// test_sso_token bypasses real GHL SSO verification and targets a hardcoded
// locationId — must never be honored outside local development.
const ALLOW_TEST_SSO_TOKEN = process.env.NODE_ENV !== "production";

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();
    if (!token) {
      return NextResponse.json({ error: "Missing SSO token" }, { status: 400 });
    }

    let context;
    if (token === "test_sso_token" && ALLOW_TEST_SSO_TOKEN) {
      context = {
        activeLocation: {
          id: "rqLIPNG5ot0rHYaQezOk", // Match the actual active location for convenience
        },
        user: {
          name: "Sandbox Tester",
          email: "test@example.com",
        },
      };
    } else {
      context = decryptSSOToken(token);
    }

    const locationId = context.activeLocation?.id;

    if (!locationId) {
      const companyId =
        typeof context.companyId === "string" ? context.companyId : null;
      let agencyLocations: GHLLocationSummary[] = [];
      let agencyLocationError: string | null = null;

      if (companyId) {
        try {
          agencyLocations = await searchAgencyLocations(companyId);
        } catch (err: unknown) {
          agencyLocationError =
            err instanceof Error ? err.message : "Failed to load agency locations";
        }
      }

      return NextResponse.json({
        success: false,
        requiresLocation: true,
        context,
        agencyLocations,
        agencyLocationError,
        error:
          "Open SSLPay from a sub-account/location. Custom payment provider settings are configured per location, not directly at agency level.",
      });
    }

    // Lookup existing settings
    const provider = await prisma.locationProvider.findUnique({
      where: { locationId },
    });

    return NextResponse.json({
      success: true,
      context,
      settings: provider
        ? {
            sslczStoreId: provider.sslczStoreId,
            sslczEnvironment: provider.sslczEnvironment,
            providerType: provider.providerType,
            hasPassword: !!provider.sslczStorePasswordEnc,
          }
        : null,
    });
  } catch (err: unknown) {
    console.error("SSO decryption error:", err);
    const message = err instanceof Error ? err.message : "Failed to authenticate SSO";
    return NextResponse.json(
      { error: message },
      { status: 401 }
    );
  }
}
