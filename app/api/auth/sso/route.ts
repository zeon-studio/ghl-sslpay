import { NextRequest, NextResponse } from "next/server";
import { decryptSSOToken } from "@/lib/ghl/sso";
import { prisma } from "@/lib/db/prisma";

export async function POST(request: NextRequest) {
  try {
    const { token } = await request.json();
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
  } catch (err: any) {
    console.error("SSO decryption error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to authenticate SSO" },
      { status: 401 }
    );
  }
}
