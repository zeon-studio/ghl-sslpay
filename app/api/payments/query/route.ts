import { decrypt } from "@/lib/crypto/aes";
import { prisma } from "@/lib/db/prisma";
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
        ].filter((x): x is NonNullable<typeof x> => x !== undefined),
      },
    });

    if (!transaction) {
      return NextResponse.json({
        success: false,
        message: "Transaction not found",
      });
    }

    if (transaction.status === "VALID") {
      return NextResponse.json({ success: true, chargeId: transaction.valId });
    }

    return NextResponse.json({
      success: false,
      message: `Transaction status: ${transaction.status}`,
    });
  }

  // --- Handle: charge_payment ---
  if (type === "charge_payment") {
    // SSLCommerz does not natively support off-session tokenized charges
    // Unless the merchant has been explicitly approved for tokenization by SSLCommerz.
    // We reject with a clear message for GHL to fall back to manual invoicing.
    return NextResponse.json({
      success: false,
      message:
        "Off-session charge_payment is not supported. SSLCommerz requires explicit tokenization approval from SSLCommerz Bangladesh. Please configure GHL to use manual invoice-per-cycle billing for this subscription.",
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

    if (!transaction || transaction.status !== "VALID") {
      return NextResponse.json({
        success: false,
        message: "Transaction not found or not in VALID state for refund",
      });
    }

    // Initiate SSLCommerz refund
    try {
      const SSLCZ_BASE_URL =
        environment === "live"
          ? process.env.SSLCZ_LIVE_BASE_URL ||
            "https://securepay.sslcommerz.com"
          : process.env.SSLCZ_SANDBOX_BASE_URL ||
            "https://sandbox.sslcommerz.com";

      const storePassword = decrypt(provider.sslczStorePasswordEnc);
      const amountToRefund =
        refundAmount ?? parseFloat(transaction.amount.toString());

      const rawPayload = (transaction.rawGatewayPayload ?? {}) as Record<
        string,
        Record<string, string>
      >;
      const bankTranId =
        transaction.bankTranId || rawPayload?.validationResponse?.bank_tran_id;

      if (!bankTranId) {
        return NextResponse.json({
          success: false,
          message: "Missing bank_tran_id for refund request",
        });
      }

      const refundParams = new URLSearchParams({
        store_id: provider.sslczStoreId,
        store_passwd: storePassword,
        bank_tran_id: bankTranId,
        refund_amount: amountToRefund.toFixed(2),
        refund_remarks: "GHL-initiated refund",
        format: "json",
      });

      const refundResponse = await fetch(
        `${SSLCZ_BASE_URL}/validator/api/merchantTransValAPI.php`,
        {
          method: "POST",
          headers: { "Content-Type": "application/x-www-form-urlencoded" },
          body: refundParams.toString(),
        },
      );

      const refundData = await refundResponse.json();

      if (refundData.APIConnect === "DONE" || refundData.status === "success") {
        // Update transaction status in database
        await prisma.transaction.update({
          where: { id: transaction.id },
          data: {
            status: "REFUNDED",
            rawGatewayPayload: {
              ...(rawPayload || {}),
              refundResponse: refundData,
            },
          },
        });

        return NextResponse.json({
          success: true,
          message: "Refund initiated successfully",
        });
      } else {
        return NextResponse.json({
          success: false,
          message: refundData.errorReason || "Refund request failed",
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
