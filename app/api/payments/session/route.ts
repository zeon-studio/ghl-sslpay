import { prisma } from "@/lib/db/prisma";
import { verifyPaymentLinkToken } from "@/lib/payments/payment-link-token";
import { initiatePaymentSession } from "@/lib/sslcommerz/client";
import { Prisma } from "@prisma/client";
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
      paymentToken,
      ghlCheckoutUrl,
      subscriptionId: ghlSubscriptionId, // optional — set for recurring cycle payments
    } = await request.json();

    if (!publishableKey && !paymentToken) {
      return NextResponse.json(
        { error: "Missing publishableKey or paymentToken" },
        { status: 400 },
      );
    }

    let signedPayment:
      | ReturnType<typeof verifyPaymentLinkToken>
      | null = null;

    if (paymentToken) {
      signedPayment = verifyPaymentLinkToken(String(paymentToken));
    }

    // Find location by signed payment token or publishable key.
    const provider = signedPayment
      ? await prisma.locationProvider.findUnique({
          where: { locationId: signedPayment.locationId },
        })
      : await prisma.locationProvider.findFirst({
          where: {
            OR: [
              { livePublishableKey: publishableKey },
              { testPublishableKey: publishableKey },
            ],
          },
        });

    if (!provider) {
      return NextResponse.json(
        { error: "Invalid publishableKey or paymentToken" },
        { status: 400 },
      );
    }

    const keyMode = signedPayment
      ? "signed_link"
      : provider.livePublishableKey === publishableKey
        ? "live"
        : "test";
    const environment = provider.sslczEnvironment as "sandbox" | "live";
    const requestedAmount = signedPayment?.amount ?? parseFloat(amount);
    const normalizedCurrency =
      signedPayment?.currency ??
      (typeof currency === "string" && currency.trim().length > 0
        ? currency.trim().toUpperCase()
        : "BDT");

    if (!provider.sslczStoreId || !provider.sslczStorePasswordEnc) {
      return NextResponse.json(
        { error: "SSLCommerz gateway is not fully configured by the merchant" },
        { status: 400 },
      );
    }

    // Generate a unique transaction ID for new checkouts. Signed renewal links
    // reuse their pre-created cycle transaction for reconciliation.
    const tranId =
      signedPayment?.tranId ??
      `ssl_${Date.now().toString().slice(-10)}_${crypto.randomBytes(4).toString("hex")}`;

    const existingSignedTransaction = signedPayment
      ? await prisma.transaction.findFirst({
          where: {
            tranId,
            locationId: provider.locationId,
            status: "PENDING",
          },
        })
      : null;

    if (signedPayment && !existingSignedTransaction) {
      return NextResponse.json(
        { error: "Payment link is invalid or has already been processed" },
        { status: 400 },
      );
    }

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
      amount: requestedAmount,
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
    const resolvedGhlSubscriptionId =
      signedPayment?.subscriptionId ?? ghlSubscriptionId;
    if (resolvedGhlSubscriptionId) {
      const sub = await prisma.subscription.findUnique({
        where: { ghlSubscriptionId: String(resolvedGhlSubscriptionId) },
      });
      if (sub && sub.locationId === provider.locationId) subscriptionDbId = sub.id;
    }

    const rawGatewayPayload = {
      ghlCheckoutUrl,
      sessionkey: sessionResponse.sessionkey,
      keyMode,
    };

    const transactionData: Prisma.TransactionCreateInput = {
      provider: { connect: { locationId: provider.locationId } },
      tranId,
      ghlOrderId,
      ghlTransactionId,
      amount: requestedAmount,
      currency: normalizedCurrency,
      status: "PENDING",
      ...(subscriptionDbId !== null && {
        subscription: { connect: { id: subscriptionDbId } },
      }),
      rawGatewayPayload,
    };

    if (existingSignedTransaction) {
      await prisma.transaction.update({
        where: { id: existingSignedTransaction.id },
        data: {
          ghlOrderId,
          ghlTransactionId,
          amount: requestedAmount,
          currency: normalizedCurrency,
          ...(subscriptionDbId !== null && { subscriptionId: subscriptionDbId }),
          rawGatewayPayload,
        },
      });
    } else {
      await prisma.transaction.create({ data: transactionData });
    }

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
