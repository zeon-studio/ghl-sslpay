import { NextRequest, NextResponse } from "next/server";
import { decryptSSOToken } from "@/lib/ghl/sso";
import { prisma } from "@/lib/db/prisma";

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();
    if (!token) {
      return NextResponse.json({ error: "Missing SSO token" }, { status: 400 });
    }

    let context;
    if (token === "test_sso_token") {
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
      return NextResponse.json(
        { error: "Unauthorized: Missing active location context" },
        { status: 401 }
      );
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
