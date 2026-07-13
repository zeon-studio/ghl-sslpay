import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { decryptSSOToken } from "@/lib/ghl/sso";
import { getLocationDetails } from "@/lib/ghl/locations";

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
      context = { activeLocation: "rqLIPNG5ot0rHYaQezOk" };
    } else {
      context = decryptSSOToken(token);
    }

    const locationId = context.activeLocation;
    if (!locationId) {
      return NextResponse.json(
        {
          error:
            "Open this dashboard from a GoHighLevel sub-account/location.",
        },
        { status: 401 },
      );
    }

    // Every query below is scoped to this location only — a merchant must
    // never be able to see another location's transactions.
    const provider = await prisma.locationProvider.findUnique({
      where: { locationId },
    });

    if (!provider) {
      return NextResponse.json(
        { error: "Application is not installed in this location." },
        { status: 404 },
      );
    }

    const transactions = await prisma.transaction.findMany({
      where: { locationId },
      orderBy: { createdAt: "desc" },
      take: 50,
    });

    // Best-effort — GHL doesn't include the location name in the SSO
    // context, so fetch it separately. Never block the dashboard on this.
    let locationName: string | undefined;
    try {
      const details = await getLocationDetails(locationId);
      locationName = details?.name;
    } catch (err) {
      console.error("Failed to fetch location name:", err);
    }

    return NextResponse.json({
      success: true,
      locationId,
      locationName,
      provider: {
        sslczStoreId: provider.sslczStoreId,
        sslczEnvironment: provider.sslczEnvironment,
        providerType: provider.providerType,
      },
      transactions: transactions.map((tx) => ({
        id: tx.id,
        tranId: tx.tranId,
        valId: tx.valId,
        ghlOrderId: tx.ghlOrderId,
        ghlTransactionId: tx.ghlTransactionId,
        amount: tx.amount.toString(),
        currency: tx.currency,
        status: tx.status,
        cardType: tx.cardType,
        bankTranId: tx.bankTranId,
        createdAt: tx.createdAt.toISOString(),
      })),
    });
  } catch (err: unknown) {
    console.error("Dashboard data error:", err);
    const message =
      err instanceof Error ? err.message : "Failed to load dashboard data";
    return NextResponse.json({ error: message }, { status: 401 });
  }
}
