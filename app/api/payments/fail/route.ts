import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";

export async function POST(request: NextRequest) {
  let tranId = "";
  try {
    const formData = await request.formData();
    const payload: Record<string, FormDataEntryValue> = {};
    formData.forEach((value, key) => {
      payload[key] = value;
    });

    tranId = String(payload.tran_id ?? "");

    // Log the fail callback
    await prisma.webhookLog.create({
      data: {
        source: "sslcz_fail",
        tranId,
        payload: payload as Prisma.InputJsonValue,
      },
    });

    if (!tranId) {
      return NextResponse.json({ error: "Missing tran_id" }, { status: 400 });
    }

    // Lookup transaction
    const transaction = await prisma.transaction.findUnique({
      where: { tranId },
    });

    if (!transaction) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }

    // Update transaction to FAILED
    const existing = (transaction.rawGatewayPayload ?? {}) as Prisma.JsonObject;
    await prisma.transaction.update({
      where: { tranId },
      data: {
        status: "FAILED",
        rawGatewayPayload: {
          ...existing,
          failResponse: payload as Prisma.InputJsonValue,
        },
      },
    });

    // Redirect user back to the GHL checkout URL
    const originalPayload = (transaction.rawGatewayPayload ?? {}) as Prisma.JsonObject;
    const checkoutUrl = String(originalPayload?.ghlCheckoutUrl ?? "https://app.gohighlevel.com");

    const url = new URL(checkoutUrl);
    url.searchParams.set("orderId", transaction.ghlOrderId || "");
    url.searchParams.set("transactionId", transaction.ghlTransactionId || transaction.tranId);
    url.searchParams.set("status", "FAILED");

    return NextResponse.redirect(url.toString(), 303);
  } catch (err: unknown) {
    console.error("Fail callback error:", err);
    return new NextResponse(
      `<html><body><h3>Payment failed. Redirecting back to checkout...</h3><script>setTimeout(function(){ window.location.href = "https://app.gohighlevel.com"; }, 3000);</script></body></html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  }
}
