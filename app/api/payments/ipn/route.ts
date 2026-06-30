import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { validateTransaction } from "@/lib/sslcommerz/client";
import { verifyIPNSignature } from "@/lib/sslcommerz/signature";
import { decrypt } from "@/lib/crypto/aes";

export async function POST(request: NextRequest) {
  let tranId = "";
  try {
    const formData = await request.formData();
    const payload: any = {};
    formData.forEach((value, key) => {
      payload[key] = value;
    });

    tranId = payload.tran_id;
    const valId = payload.val_id;

    // Log the raw IPN webhook payload
    const log = await prisma.webhookLog.create({
      data: {
        source: "sslcz_ipn",
        tranId,
        payload,
      },
    });

    if (!tranId || !valId) {
      return NextResponse.json({ error: "Missing tran_id or val_id" }, { status: 400 });
    }

    // Lookup transaction
    const transaction = await prisma.transaction.findUnique({
      where: { tranId },
      include: { provider: true },
    });

    if (!transaction) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }

    // Idempotency: short-circuit if status is already in terminal state
    if (["VALID", "FAILED", "CANCELLED"].includes(transaction.status)) {
      await prisma.webhookLog.update({
        where: { id: log.id },
        data: { processed: true, error: "Duplicate IPN: Transaction already in terminal state" },
      });
      return NextResponse.json({ success: true, message: "Transaction already processed" });
    }

    const { provider } = transaction;

    // Decrypt merchant password and verify the IPN MD5 signature
    const storePasswordPlain = decrypt(provider.sslczStorePasswordEnc);
    const isSignatureValid = verifyIPNSignature(payload, storePasswordPlain);

    if (!isSignatureValid) {
      await prisma.webhookLog.update({
        where: { id: log.id },
        data: { error: "Signature verification failed" },
      });
      return NextResponse.json({ error: "Invalid signature" }, { status: 400 });
    }

    // Call Validation API server-to-server
    const validationResult = await validateTransaction(
      valId,
      provider.sslczStoreId,
      provider.sslczStorePasswordEnc,
      provider.sslczEnvironment as "sandbox" | "live"
    );

    const isValid = validationResult.status === "VALID" || validationResult.status === "VALIDATED";
    
    // Safety check: Validate amount matches what was originally requested
    const valAmount = parseFloat(validationResult.amount);
    const dbAmount = parseFloat(transaction.amount.toString());
    const isAmountMatch = Math.abs(valAmount - dbAmount) < 0.01;

    if (isValid && isAmountMatch) {
      const updatedPayload = {
        ...(transaction.rawGatewayPayload as any || {}),
        ipnResponse: payload,
        validationResponse: validationResult,
      };

      await prisma.transaction.update({
        where: { tranId },
        data: {
          status: "VALID",
          valId,
          cardType: validationResult.card_type,
          bankTranId: validationResult.bank_tran_id,
          rawGatewayPayload: updatedPayload,
        },
      });

      await prisma.webhookLog.update({
        where: { id: log.id },
        data: { processed: true },
      });

      return NextResponse.json({ success: true, message: "Payment verified and recorded" });
    } else {
      console.error(`IPN Validation failed. isValid: ${isValid}, isAmountMatch: ${isAmountMatch}`);
      await prisma.transaction.update({
        where: { tranId },
        data: {
          status: "FAILED",
          rawGatewayPayload: {
            ...(transaction.rawGatewayPayload as any || {}),
            ipnResponse: payload,
            validationError: validationResult,
          },
        },
      });

      await prisma.webhookLog.update({
        where: { id: log.id },
        data: { error: "Validation check failed (status invalid or amount mismatch)" },
      });

      return NextResponse.json({ error: "Validation failed" }, { status: 400 });
    }
  } catch (err: any) {
    console.error("IPN callback processing error:", err);
    return NextResponse.json(
      { error: err.message || "Failed to process IPN webhook" },
      { status: 500 }
    );
  }
}
