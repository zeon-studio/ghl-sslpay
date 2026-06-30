import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";

export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const orderId = searchParams.get("orderId");
    const transactionId = searchParams.get("transactionId");

    if (!orderId && !transactionId) {
      return NextResponse.json(
        { error: "Missing orderId or transactionId query parameter" },
        { status: 400 }
      );
    }

    // Lookup transaction by either ghlOrderId or ghlTransactionId
    const transaction = await prisma.transaction.findFirst({
      where: {
        OR: [
          orderId ? { ghlOrderId: orderId } : undefined,
          transactionId ? { ghlTransactionId: transactionId } : undefined,
        ].filter(Boolean) as any,
      },
      orderBy: {
        createdAt: "desc", // Retrieve the most recent payment attempt
      },
    });

    if (!transaction) {
      return NextResponse.json({ error: "Transaction not found" }, { status: 404 });
    }

    return NextResponse.json({
      status: transaction.status,
      valId: transaction.valId,
      tranId: transaction.tranId,
    });
  } catch (err: any) {
    console.error("Error retrieving status:", err);
    return NextResponse.json(
      { error: err.message || "Failed to retrieve status" },
      { status: 500 }
    );
  }
}
