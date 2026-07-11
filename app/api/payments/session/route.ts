import { prisma } from "@/lib/db/prisma";
import { initiatePaymentSession } from "@/lib/sslcommerz/client";
import crypto from "crypto";
import { NextRequest, NextResponse } from "next/server";

export async function POST(request: NextRequest) {
  try {
    const {
      amount,
      currency,
      ghlOrderId,
      ghlTransactionId,
      customer,
      publishableKey,
      ghlCheckoutUrl,
      subscriptionId: ghlSubscriptionId, // optional — set for recurring cycle payments
    } = await request.json();

    if (!publishableKey) {
      return NextResponse.json(
        { error: "Missing publishableKey" },
        { status: 400 },
      );
    }

    // Find location by publishable key
    const provider = await prisma.locationProvider.findFirst({
      where: {
        OR: [
          { livePublishableKey: publishableKey },
          { testPublishableKey: publishableKey },
        ],
      },
    });

    if (!provider) {
      return NextResponse.json(
        { error: "Invalid publishableKey" },
        { status: 400 },
      );
    }

    const keyMode =
      provider.livePublishableKey === publishableKey ? "live" : "test";
    const environment = provider.sslczEnvironment as "sandbox" | "live";
    const normalizedCurrency =
      typeof currency === "string" && currency.trim().length > 0
        ? currency.trim().toUpperCase()
        : "BDT";

    if (!provider.sslczStoreId || !provider.sslczStorePasswordEnc) {
      return NextResponse.json(
        { error: "SSLCommerz gateway is not fully configured by the merchant" },
        { status: 400 },
      );
    }

    // Generate unique transaction ID for SSLCommerz (max 30 chars)
    const tranId = `ssl_${Date.now().toString().slice(-10)}_${crypto.randomBytes(4).toString("hex")}`;

    // Use the configured public app URL for SSLCommerz callbacks.
    // NEXT_PUBLIC_APP_URL is the canonical production URL (e.g. https://your-domain.com).
    // Falling back to request origin ensures it still works locally in dev.
    const APP_URL =
      process.env.NEXT_PUBLIC_APP_URL ||
      request.headers.get("origin") ||
      request.nextUrl.origin;
    const successUrl = `${APP_URL}/api/payments/success?tran_id=${tranId}`;
    const failUrl    = `${APP_URL}/api/payments/fail?tran_id=${tranId}`;
    const cancelUrl  = `${APP_URL}/api/payments/cancel?tran_id=${tranId}`;
    const ipnUrl     = `${APP_URL}/api/payments/ipn`;

    // Create SSLCommerz Session
    const sessionResponse = await initiatePaymentSession({
      storeId: provider.sslczStoreId,
      storePasswordEnc: provider.sslczStorePasswordEnc,
      environment,
      amount: parseFloat(amount),
      currency: normalizedCurrency,
      tranId,
      successUrl,
      failUrl,
      cancelUrl,
      ipnUrl,
      customerName: customer?.name || "Customer",
      customerEmail: customer?.email || "customer@example.com",
      customerPhone: customer?.phone || "01700000000",
    });

    if (
      sessionResponse.status !== "SUCCESS" ||
      !sessionResponse.GatewayPageURL
    ) {
      return NextResponse.json(
        {
          error: `SSLCommerz failed to initiate session: ${sessionResponse.failedreason || "Unknown error"}`,
          gatewayEnvironment: environment,
          keyMode,
        },
        { status: 400 },
      );
    }

    // If this is a recurring cycle payment, resolve the Subscription record
    let subscriptionDbId: number | null = null;
    if (ghlSubscriptionId) {
      const sub = await prisma.subscription.findUnique({
        where: { ghlSubscriptionId: String(ghlSubscriptionId) },
      });
      if (sub) subscriptionDbId = sub.id;
    }

    // Save pending transaction in database
    await prisma.transaction.create({
      data: {
        locationId: provider.locationId,
        tranId,
        ghlOrderId,
        ghlTransactionId,
        amount: parseFloat(amount),
        currency: normalizedCurrency,
        status: "PENDING",
        ...(subscriptionDbId !== null && { subscriptionId: subscriptionDbId }),
        rawGatewayPayload: {
          ghlCheckoutUrl,
          sessionkey: sessionResponse.sessionkey,
        },
      },
    });

    return NextResponse.json({
      gatewayPageUrl: sessionResponse.GatewayPageURL,
      tranId,
    });
  } catch (err: unknown) {
    console.error("Session creation error:", err);
    const message =
      err instanceof Error ? err.message : "Failed to initiate payment session";
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
