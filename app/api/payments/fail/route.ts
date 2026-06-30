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

    // Log the fail callback
    await prisma.webhookLog.create({
      data: {
        source: "sslcz_fail",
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

    // Update transaction to FAILED
    await prisma.transaction.update({
      where: { tranId },
      data: {
        status: "FAILED",
        rawGatewayPayload: {
          ...(transaction.rawGatewayPayload as any || {}),
          failResponse: payload,
        },
      },
    });

    // Redirect user back to the GHL checkout URL
    const originalPayload = transaction.rawGatewayPayload as any;
    let checkoutUrl = originalPayload?.ghlCheckoutUrl || "https://app.gohighlevel.com";

    const url = new URL(checkoutUrl);
    url.searchParams.set("orderId", transaction.ghlOrderId || "");
    url.searchParams.set("transactionId", transaction.ghlTransactionId || "");
    url.searchParams.set("status", "FAILED");

    return NextResponse.redirect(url.toString(), 303);
  } catch (err: any) {
    console.error("Fail callback error:", err);
    return new NextResponse(
      `<html><body><h3>Payment failed. Redirecting back to checkout...</h3><script>setTimeout(function(){ window.location.href = "https://app.gohighlevel.com"; }, 3000);</script></body></html>`,
      { headers: { "Content-Type": "text/html" } }
    );
  }
}
