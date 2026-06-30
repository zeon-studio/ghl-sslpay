import { NextRequest, NextResponse } from "next/server";
import { prisma } from "@/lib/db/prisma";
import { Prisma } from "@prisma/client";
import { z } from "zod";

const CreateSubscriptionSchema = z.object({
  apiKey: z.string(),
  ghlSubscriptionId: z.string(),
  locationId: z.string(),
  pattern: z.enum(["ghl_manual", "tokenized_off_session", "saas_mode"]).default("ghl_manual"),
  metadata: z.record(z.string(), z.unknown()).optional(),
});

const CancelSubscriptionSchema = z.object({
  apiKey: z.string(),
  ghlSubscriptionId: z.string(),
});

/** POST /api/subscriptions — create a new subscription record */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = CreateSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { apiKey, ghlSubscriptionId, locationId, pattern, metadata } = parsed.data;

  // Validate API key
  const provider = await prisma.locationProvider.findFirst({
    where: {
      locationId,
      OR: [{ liveApiKey: apiKey }, { testApiKey: apiKey }],
    },
  });

  if (!provider) {
    return NextResponse.json(
      { success: false, message: "Unauthorized: Invalid apiKey for this location" },
      { status: 401 }
    );
  }

  // If off-session tokenization is requested, gate it with an error
  if (pattern === "tokenized_off_session") {
    return NextResponse.json({
      success: false,
      message:
        "Tokenized off-session charges require SSLCommerz explicit approval. " +
        "This pattern is not yet enabled for this merchant. " +
        "Please contact SSLCommerz Bangladesh to activate card tokenization.",
    });
  }

  try {
    // Upsert subscription record
    const subscription = await prisma.subscription.upsert({
      where: { ghlSubscriptionId },
      update: {
        status: "ACTIVE",
        pattern,
        metadata: (metadata ?? null) as Prisma.InputJsonValue,
      },
      create: {
        locationId,
        ghlSubscriptionId,
        pattern,
        status: "ACTIVE",
        metadata: (metadata ?? null) as Prisma.InputJsonValue,
      },
    });

    return NextResponse.json({ success: true, subscriptionId: subscription.id });
  } catch (err: unknown) {
    console.error("Subscription create error:", err);
    const message = err instanceof Error ? err.message : "Failed to create subscription";
    return NextResponse.json(
      { success: false, message },
      { status: 500 }
    );
  }
}

/** DELETE /api/subscriptions — cancel an existing subscription */
export async function DELETE(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "Invalid JSON body" }, { status: 400 });
  }

  const parsed = CancelSubscriptionSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Invalid request payload", details: parsed.error.issues },
      { status: 400 }
    );
  }

  const { apiKey, ghlSubscriptionId } = parsed.data;

  // Validate API key by checking the subscription's locationProvider
  const subscription = await prisma.subscription.findUnique({
    where: { ghlSubscriptionId },
    include: { provider: true },
  });

  if (!subscription) {
    return NextResponse.json({ success: false, message: "Subscription not found" }, { status: 404 });
  }

  const { provider } = subscription;
  if (provider.liveApiKey !== apiKey && provider.testApiKey !== apiKey) {
    return NextResponse.json(
      { success: false, message: "Unauthorized: Invalid apiKey" },
      { status: 401 }
    );
  }

  try {
    await prisma.subscription.update({
      where: { ghlSubscriptionId },
      data: { status: "CANCELLED" },
    });

    return NextResponse.json({ success: true, message: "Subscription cancelled" });
  } catch (err: unknown) {
    console.error("Subscription cancel error:", err);
    const message = err instanceof Error ? err.message : "Failed to cancel subscription";
    return NextResponse.json(
      { success: false, message },
      { status: 500 }
    );
  }
}
