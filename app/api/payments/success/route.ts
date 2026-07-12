import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { validateTransaction } from "@/lib/sslcommerz/client";
import { Prisma } from "@prisma/client";

export async function POST(request: NextRequest) {
  let tranId = "";
  try {
    const formData = await request.formData();
    const payload: Record<string, FormDataEntryValue> = {};
    formData.forEach((value, key) => {
      payload[key] = value;
    });

    const valId = String(payload.val_id ?? "");
    tranId = String(payload.tran_id ?? "");

    // Log the success callback raw request
    await prisma.webhookLog.create({
      data: {
        source: "sslcz_success",
        tranId,
        payload: payload as Prisma.InputJsonValue,
      },
    });

    if (!valId || !tranId) {
      return NextResponse.json({ error: "Missing val_id or tran_id" }, { status: 400 });
    }

    // Lookup transaction
    const transaction = await prisma.transaction.findUnique({
      where: { tranId },
      include: { provider: true },
    });

    if (!transaction) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }

    const { provider } = transaction;

    // Call Validation API server-to-server
    const validationResult = await validateTransaction(
      valId,
      provider.sslczStoreId,
      provider.sslczStorePasswordEnc,
      provider.sslczEnvironment as "sandbox" | "live"
    );

    // Save full validation response
    await prisma.webhookLog.create({
      data: {
        source: "sslcz_validation",
        tranId,
        payload: validationResult as Prisma.InputJsonValue,
        processed: true,
      },
    });

    const isValid = validationResult.status === "VALID" || validationResult.status === "VALIDATED";

    // Safety check: Validate amount
    const valAmount = parseFloat(validationResult.amount);
    const dbAmount = parseFloat(transaction.amount.toString());
    const isAmountMatch = Math.abs(valAmount - dbAmount) < 0.01;

    const existingPayload = (transaction.rawGatewayPayload ?? {}) as Prisma.JsonObject;

    if (isValid && isAmountMatch) {
      await prisma.transaction.update({
        where: { tranId },
        data: {
          status: "VALID",
          valId,
          cardType: validationResult.card_type,
          bankTranId: validationResult.bank_tran_id,
          rawGatewayPayload: {
            ...existingPayload,
            validationResponse: validationResult as Prisma.InputJsonValue,
          },
        },
      });
    } else {
      // Amount mismatch or invalid status
      console.error(`Validation failed. isValid: ${isValid}, isAmountMatch: ${isAmountMatch}`);
      await prisma.transaction.update({
        where: { tranId },
        data: {
          status: "FAILED",
          rawGatewayPayload: {
            ...existingPayload,
            validationError: validationResult as Prisma.InputJsonValue,
          },
        },
      });
    }

    // Redirect user back to the GHL checkout URL
    const checkoutUrl = String(existingPayload?.ghlCheckoutUrl ?? "https://app.gohighlevel.com");

    // Append orderId and transactionId for the iframe to retrieve and poll
    const url = new URL(checkoutUrl);
    url.searchParams.set("orderId", transaction.ghlOrderId || "");
    url.searchParams.set("transactionId", transaction.ghlTransactionId || transaction.tranId);

    return NextResponse.redirect(url.toString(), 303);
  } catch (err: unknown) {
    console.error("Success callback error:", err);
    // If we fail, try to redirect user back to GHL anyway
    return new NextResponse(
      `<html><body><h3>Payment processing error. Redirecting back to checkout...</h3><script>setTimeout(function(){ window.location.href = "https://app.gohighlevel.com"; }, 3000);</script></body></html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  }
}
