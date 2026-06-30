import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { validateTransaction } from "@/lib/sslcommerz/client";

export async function POST(request: NextRequest) {
  let tranId = "";
  try {
    const formData = await request.formData();
    const payload: any = {};
    formData.forEach((value, key) => {
      payload[key] = value;
    });

    const valId = payload.val_id;
    tranId = payload.tran_id;

    // Log the success callback raw request
    await prisma.webhookLog.create({
      data: {
        source: "sslcz_success",
        tranId,
        payload,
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
        payload: validationResult,
        processed: true,
      },
    });

    const isValid = validationResult.status === "VALID" || validationResult.status === "VALIDATED";
    
    // Safety check: Validate amount
    const valAmount = parseFloat(validationResult.amount);
    const dbAmount = parseFloat(transaction.amount.toString());
    const isAmountMatch = Math.abs(valAmount - dbAmount) < 0.01;

    if (isValid && isAmountMatch) {
      // Update transaction status to VALID
      const updatedPayload = {
        ...(transaction.rawGatewayPayload as any || {}),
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
    } else {
      // Amount mismatch or invalid status
      console.error(`Validation failed. isValid: ${isValid}, isAmountMatch: ${isAmountMatch}`);
      await prisma.transaction.update({
        where: { tranId },
        data: {
          status: "FAILED",
          rawGatewayPayload: {
            ...(transaction.rawGatewayPayload as any || {}),
            validationError: validationResult,
          },
        },
      });
    }

    // Redirect user back to the GHL checkout URL
    const originalPayload = transaction.rawGatewayPayload as any;
    let checkoutUrl = originalPayload?.ghlCheckoutUrl || "https://app.gohighlevel.com";

    // Append orderId and transactionId for the iframe to retrieve and poll
    const url = new URL(checkoutUrl);
    url.searchParams.set("orderId", transaction.ghlOrderId || "");
    url.searchParams.set("transactionId", transaction.ghlTransactionId || "");

    return NextResponse.redirect(url.toString(), 303);
  } catch (err: any) {
    console.error("Success callback error:", err);
    // If we fail, try to redirect user back to GHL anyway
    return new NextResponse(
      `<html><body><h3>Payment processing error. Redirecting back to checkout...</h3><script>setTimeout(function(){ window.location.href = "https://app.gohighlevel.com"; }, 3000);</script></body></html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  }
}
