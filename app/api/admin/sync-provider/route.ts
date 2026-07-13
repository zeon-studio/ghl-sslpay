import { prisma } from "@/lib/db/prisma";
import { connectCustomProvider, createProviderConfig, updateProviderCapabilities } from "@/lib/ghl/client";
import { NextRequest, NextResponse } from "next/server";

const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export async function POST(request: NextRequest) {
  if (process.env.SHOW_SYNC_PROVIDER !== "true") {
    return NextResponse.json({ error: "Not found" }, { status: 404 });
  }

  try {
    const body = await request.json().catch(() => ({}));
    const targetLocationId: string | undefined = body.locationId;

    // Fetch all (or specific) locations
    const locations = await prisma.locationProvider.findMany({
      where: targetLocationId ? { locationId: targetLocationId } : undefined,
    });

    if (locations.length === 0) {
      return NextResponse.json(
        { error: "No connected locations found." },
        { status: 404 },
      );
    }

    const results: {
      locationId: string;
      status: "ok" | "error";
      message: string;
    }[] = [];

    for (const loc of locations) {
      try {
        const basePayload = {
          name: "SSLPay",
          description: "Cards, bKash, Nagad, Rocket",
          imageUrl: `${APP_URL}/logo.png`,
          paymentsUrl: `${APP_URL}/pay`,
          queryUrl: `${APP_URL}/api/payments/query`,
        };
        await createProviderConfig(loc.locationId, {
          ...basePayload,
          supportsSubscriptionSchedule: loc.providerType !== "OneTime",
          supportsRefund: true,
          supportsSubscription: loc.providerType !== "OneTime",
        });
        // Step B: connect API keys
        await connectCustomProvider(loc.locationId, {
          live: {
            apiKey: loc.liveApiKey,
            publishableKey: loc.livePublishableKey,
          },
          test: {
            apiKey: loc.testApiKey,
            publishableKey: loc.testPublishableKey,
          },
        });
        // Step C: update provider capabilities
        await updateProviderCapabilities(loc.locationId, {
          supportsRefunds: true,
          supportsSubscriptionSchedules: loc.providerType !== "OneTime",
        });
        results.push({
          locationId: loc.locationId,
          status: "ok",
          message: "Synced successfully",
        });
      } catch (err: unknown) {
        const msg = err instanceof Error ? err.message : "Unknown error";
        results.push({
          locationId: loc.locationId,
          status: "error",
          message: msg,
        });
      }
    }

    const hasErrors = results.some((r) => r.status === "error");
    return NextResponse.json(
      { success: !hasErrors, results, syncedUrl: `${APP_URL}/pay` },
      { status: hasErrors ? 207 : 200 },
    );
  } catch (err: unknown) {
    const message =
      err instanceof Error ? err.message : "Failed to sync provider";
    console.error("Sync provider error:", err);
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
