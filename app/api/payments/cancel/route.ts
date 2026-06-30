import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";

export async function POST(request: NextRequest) {
  let tranId = "";
  try {
    const formData = await request.formData();
    const payload: any = {};
    formData.forEach((value, key) => {
      payload[key] = value;
    });

    tranId = payload.tran_id;

    // Log the cancel callback
    await prisma.webhookLog.create({
      data: {
        source: "sslcz_cancel",
        tranId,
        payload,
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

    // Update transaction to CANCELLED
    await prisma.transaction.update({
      where: { tranId },
      data: {
        status: "CANCELLED",
        rawGatewayPayload: {
          ...(transaction.rawGatewayPayload as any || {}),
          cancelResponse: payload,
        },
      },
    });

    // Redirect user back to the GHL checkout URL
    const originalPayload = transaction.rawGatewayPayload as any;
    let checkoutUrl = originalPayload?.ghlCheckoutUrl || "https://app.gohighlevel.com";

    const url = new URL(checkoutUrl);
    url.searchParams.set("orderId", transaction.ghlOrderId || "");
    url.searchParams.set("transactionId", transaction.ghlTransactionId || "");
    url.searchParams.set("status", "CANCELLED");

    return NextResponse.redirect(url.toString(), 303);
  } catch (err: any) {
    console.error("Cancel callback error:", err);
    return new NextResponse(
      `<html><body><h3>Payment cancelled. Redirecting back to checkout...</h3><script>setTimeout(function(){ window.location.href = "https://app.gohighlevel.com"; }, 3000);</script></body></html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  }
}
