import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";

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
    const where: Prisma.TransactionWhereInput = {
      OR: [
        orderId ? { ghlOrderId: orderId } : undefined,
        transactionId ? { ghlTransactionId: transactionId } : undefined,
        transactionId ? { tranId: transactionId } : undefined,
      ].filter((x): x is NonNullable<typeof x> => x !== undefined),
    };

    const transaction = await prisma.transaction.findFirst({
      where,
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
  } catch (err: unknown) {
    console.error("Error retrieving status:", err);
    const message = err instanceof Error ? err.message : "Failed to retrieve status";
    return NextResponse.json(
      { error: message },
      { status: 500 }
    );
  }
}
