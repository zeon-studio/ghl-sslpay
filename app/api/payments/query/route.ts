import { prisma } from "@/lib/db/prisma";
import { initiateRefund } from "@/lib/sslcommerz/client";
import { Prisma } from "@prisma/client";
import { NextRequest, NextResponse } from "next/server";
import { z } from "zod";

const QuerySchema = z.object({
  type: z.enum(["verify", "charge_payment", "refund"]),
  transactionId: z.string().optional(),
  apiKey: z.string(),
  chargeId: z.string().optional(), // SSLCommerz val_id
  subscriptionId: z.string().optional(),
  refundAmount: z.number().optional(),
});

export async function POST(request: NextRequest) {
  let bodyRaw: unknown;

  try {
    bodyRaw = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = QuerySchema.safeParse(bodyRaw);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parsed.error.issues },
      { status: 400 },
    );
  }

  const { type, transactionId, apiKey, chargeId, refundAmount } = parsed.data;

  // Find provider by apiKey — check both live and test keys
  const provider = await prisma.locationProvider.findFirst({
    where: {
      OR: [{ liveApiKey: apiKey }, { testApiKey: apiKey }],
    },
  });

  if (!provider) {
    return NextResponse.json(
      { success: false, message: "Unauthorized: Invalid apiKey" },
      { status: 401 },
    );
  }

  const environment = provider.sslczEnvironment as "sandbox" | "live";

  // Log this query request for audit
  await prisma.webhookLog.create({
    data: {
      source: "ghl_query",
      locationId: provider.locationId,
      tranId: transactionId,
      payload: bodyRaw as Prisma.InputJsonValue,
    },
  });

  // --- Handle: verify ---
  if (type === "verify") {
    const transaction = await prisma.transaction.findFirst({
      where: {
        OR: [
          transactionId ? { ghlTransactionId: transactionId } : undefined,
          chargeId ? { valId: chargeId } : undefined,
          chargeId ? { tranId: chargeId } : undefined, // fallback: chargeId may be our internal tranId
        ].filter((x): x is NonNullable<typeof x> => x !== undefined),
      },
      include: { subscription: true },
    });

    if (!transaction) {
      return NextResponse.json({
        success: false,
        message: "Transaction not found",
      });
    }

    if (transaction.status === "VALID" || transaction.status === "REFUNDED") {
      // Build subscription snapshot if this charge belongs to a subscription
      const sub = transaction.subscription;
      const subscriptionSnapshot = sub
        ? {
            id: sub.ghlSubscriptionId,
            status: sub.status.toLowerCase(),
            createdAt: Math.floor(sub.createdAt.getTime() / 1000),
            nextCharge: sub.nextChargeAt
              ? Math.floor(sub.nextChargeAt.getTime() / 1000)
              : null,
          }
        : undefined;

      return NextResponse.json({
        success: true,
        chargeId: transaction.valId,
        // Payment details — GHL uses these to populate the "Payment Details"
        // section on the transaction page and to enable the Refund action.
        amount: parseFloat(transaction.amount.toString()),
        currency: transaction.currency,
        paymentMethodType: transaction.cardType ?? "card",
        paymentMethodDetails: {
          cardType: transaction.cardType ?? "SSLCommerz",
          bankTranId: transaction.bankTranId ?? undefined,
        },
        ...(transaction.status === "REFUNDED" && { refunded: true }),
        ...(sub && {
          subscriptionStatus: sub.status.toLowerCase(),
          subscriptionSnapshot,
        }),
      });
    }

    return NextResponse.json({
      success: false,
      message: `Transaction status: ${transaction.status}`,
    });
  }

  // --- Handle: charge_payment ---
  if (type === "charge_payment") {
    // SSLCommerz does not support off-session tokenized charges natively.
    // Strategy: create a pending transaction for this cycle, return a hosted
    // payment link. GHL surfaces this link in the invoice email to the customer.
    const { subscriptionId: ghlSubscriptionId } = parsed.data;

    if (!ghlSubscriptionId) {
      return NextResponse.json({
        success: false,
        message: "Missing subscriptionId for charge_payment",
      });
    }

    const subscription = await prisma.subscription.findUnique({
      where: { ghlSubscriptionId },
    });

    if (!subscription || subscription.status !== "ACTIVE") {
      return NextResponse.json({
        success: false,
        message: "Subscription not found or not active",
      });
    }

    const cycleAmount =
      refundAmount ?? // GHL may pass the cycle amount as refundAmount
      parseFloat((subscription.amount ?? "0").toString());

    if (!cycleAmount || cycleAmount <= 0) {
      return NextResponse.json({
        success: false,
        message: "Cannot determine cycle amount for this subscription",
      });
    }

    // Create a PENDING transaction for this billing cycle
    const cycleTranId = `cyc_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
    const cycleTx = await prisma.transaction.create({
      data: {
        locationId: provider.locationId,
        tranId: cycleTranId,
        amount: cycleAmount,
        currency: subscription.currency,
        status: "PENDING",
        subscriptionId: subscription.id,
        ghlTransactionId: transactionId ?? null,
      },
    });

    // Build a payment link the customer can use to complete this cycle
    const APP_URL = process.env.NEXT_PUBLIC_APP_URL ?? "";
    const paymentLink =
      `${APP_URL}/pay` +
      `?amount=${cycleAmount}` +
      `&currency=${subscription.currency}` +
      `&transactionId=${cycleTx.tranId}` +
      `&subscriptionId=${ghlSubscriptionId}`;

    // Log for audit trail
    await prisma.webhookLog.create({
      data: {
        source: "ghl_charge_payment",
        locationId: provider.locationId,
        tranId: cycleTranId,
        payload: bodyRaw as Prisma.InputJsonValue,
        error: "Pending customer action — payment link generated",
      },
    });

    return NextResponse.json({
      success: false, // instructs GHL to send the invoice link to the customer
      paymentLink,
    });
  }

  // --- Handle: refund ---
  if (type === "refund") {
    if (!chargeId) {
      return NextResponse.json(
        { success: false, message: "Missing chargeId (val_id) for refund" },
        { status: 400 },
      );
    }

    const transaction = await prisma.transaction.findFirst({
      where: { valId: chargeId },
    });

    if (!transaction) {
      return NextResponse.json({
        success: false,
        message: "Transaction not found",
      });
    }

    // Idempotency: already refunded
    if (transaction.status === "REFUNDED") {
      return NextResponse.json({
        success: true,
        message: "Transaction has already been refunded",
      });
    }

    if (transaction.status !== "VALID") {
      return NextResponse.json({
        success: false,
        message: `Cannot refund: transaction status is ${transaction.status}`,
      });
    }

    // Initiate SSLCommerz refund
    try {
      const rawPayload = (transaction.rawGatewayPayload ?? {}) as Record<
        string,
        Record<string, string>
      >;
      const bankTranId =
        transaction.bankTranId || rawPayload?.validationResponse?.bank_tran_id;

      if (!bankTranId) {
        return NextResponse.json({
          success: false,
          message: "Missing bank_tran_id — cannot initiate refund without it",
        });
      }

      const amountToRefund =
        refundAmount ?? parseFloat(transaction.amount.toString());

      const refundResult = await initiateRefund({
        storeId: provider.sslczStoreId,
        storePasswordEnc: provider.sslczStorePasswordEnc,
        environment,
        bankTranId,
        refundAmount: amountToRefund,
      });

      const isSuccess =
        refundResult.APIConnect === "DONE" || refundResult.status === "success";

      // Log the refund API response
      await prisma.webhookLog.create({
        data: {
          source: "sslcz_refund",
          locationId: provider.locationId,
          tranId: transaction.tranId,
          payload: refundResult as unknown as Prisma.InputJsonValue,
          processed: isSuccess,
          error: isSuccess ? null : (refundResult.errorReason ?? "Refund failed"),
        },
      });

      if (isSuccess) {
        await prisma.transaction.update({
          where: { id: transaction.id },
          data: {
            status: "REFUNDED",
            rawGatewayPayload: {
              ...(rawPayload ?? {}),
              refundResponse: refundResult as unknown as Prisma.InputJsonValue,
            },
          },
        });

        return NextResponse.json({
          success: true,
          message: "Refund initiated successfully",
          refundRefId: refundResult.refund_ref_id,
        });
      } else {
        return NextResponse.json({
          success: false,
          message: refundResult.errorReason ?? "Refund request failed",
        });
      }
    } catch (err: unknown) {
      console.error("Refund API error:", err);
      const message =
        err instanceof Error ? err.message : "Refund request failed";
      return NextResponse.json({ success: false, message });
    }
  }

  return NextResponse.json(
    { success: false, message: "Unknown request type" },
    { status: 400 },
  );
}
