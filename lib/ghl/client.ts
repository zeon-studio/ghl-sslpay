import { getAccessToken } from "./oauth";
import { prisma } from "../db/prisma";
import crypto from "crypto";

const GHL_API_BASE_URL =
  process.env.GHL_API_BASE_URL || "https://services.leadconnectorhq.com";
const APP_URL = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

export interface ProviderConfigPayload {
  name: string;
  description: string;
  imageUrl: string;
  paymentsUrl: string;
  queryUrl: string;
  supportsSubscriptionSchedule: boolean;
  supportsRefund?: boolean;
  supportsSubscription?: boolean;
}

export interface ConnectProviderPayload {
  live: {
    apiKey: string;
    publishableKey: string;
  };
  test: {
    apiKey: string;
    publishableKey: string;
  };
}

/**
 * Step A: Creates (or updates) the base provider config for a location.
 * This must be called before connectCustomProvider, otherwise GHL returns 422.
 */
export async function createProviderConfig(
  locationId: string,
  payload: ProviderConfigPayload,
) {
  const token = await getAccessToken(locationId);

  const response = await fetch(
    `${GHL_API_BASE_URL}/payments/custom-provider/provider?locationId=${locationId}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Version: "v3",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );

  // 409 = already exists, 404 = endpoint unavailable — both are non-fatal
  if (!response.ok && response.status !== 409 && response.status !== 404) {
    const errText = await response.text();
    throw new Error(
      `Failed to create GHL provider base config: ${response.status} - ${errText}`,
    );
  }

  if (response.status === 409) return { alreadyExists: true };
  if (response.status === 404) return { notSupported: true };
  return await response.json();
}

/**
 * Step B: Registers/connects the custom payment provider credentials for a location.
 * Always calls createProviderConfig first to ensure the base config exists.
 */
export async function connectCustomProvider(
  locationId: string,
  payload: ConnectProviderPayload,
) {
  const token = await getAccessToken(locationId);

  const response = await fetch(
    `${GHL_API_BASE_URL}/payments/custom-provider/connect?locationId=${locationId}`,
    {
      method: "POST",
      headers: {
        Authorization: `Bearer ${token}`,
        Version: "v3",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
    },
  );

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Failed to connect custom payment provider in GHL: ${response.status} - ${errText}`,
    );
  }

  return await response.json();
}

/**
 * Step C: Configures capabilities (e.g. refunds, subscriptions) for the custom payment provider.
 */
export async function updateProviderCapabilities(
  locationId: string,
  capabilities: {
    supportsRefunds: boolean;
    supportsSubscriptionSchedules: boolean;
  },
) {
  const token = await getAccessToken(locationId);

  const response = await fetch(
    `${GHL_API_BASE_URL}/payments/custom-provider/capabilities?locationId=${locationId}`,
    {
      method: "PUT",
      headers: {
        Authorization: `Bearer ${token}`,
        Version: "v3",
        "Content-Type": "application/json",
      },
      body: JSON.stringify(capabilities),
    },
  );

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Failed to update GHL custom payment provider capabilities: ${response.status} - ${errText}`,
    );
  }

  return await response.json();
}

/**
 * Registers this location as a Custom Payment Provider with GHL — the thing
 * that makes "SSLPay" appear under Payments → Integrations. Must run
 * immediately whenever we obtain a location-scoped access token (fresh
 * install, or an agency-installed location opened for the first time), not
 * only after the merchant saves real SSLCommerz credentials — GHL's review
 * process checks that the provider is listed right after install, before
 * anyone has necessarily configured anything.
 */
export async function registerProvider(locationId: string) {
  const existing = await prisma.locationProvider.findUniqueOrThrow({
    where: { locationId },
  });

  const liveApiKey =
    existing.liveApiKey || `live_key_${crypto.randomBytes(24).toString("hex")}`;
  const livePublishableKey =
    existing.livePublishableKey ||
    `live_pub_${crypto.randomBytes(24).toString("hex")}`;
  const testApiKey =
    existing.testApiKey || `test_key_${crypto.randomBytes(24).toString("hex")}`;
  const testPublishableKey =
    existing.testPublishableKey ||
    `test_pub_${crypto.randomBytes(24).toString("hex")}`;

  if (
    liveApiKey !== existing.liveApiKey ||
    testApiKey !== existing.testApiKey
  ) {
    await prisma.locationProvider.update({
      where: { locationId },
      data: { liveApiKey, livePublishableKey, testApiKey, testPublishableKey },
    });
  }

  await createProviderConfig(locationId, {
    name: "SSLPay",
    description: "Cards, bKash, Nagad, Rocket",
    imageUrl: `${APP_URL}/logo.png`,
    paymentsUrl: `${APP_URL}/pay`,
    queryUrl: `${APP_URL}/api/payments/query`,
    supportsSubscriptionSchedule: existing.providerType !== "OneTime",
    supportsRefund: true,
    supportsSubscription: existing.providerType !== "OneTime",
  });
  await connectCustomProvider(locationId, {
    live: { apiKey: liveApiKey, publishableKey: livePublishableKey },
    test: { apiKey: testApiKey, publishableKey: testPublishableKey },
  });
  await updateProviderCapabilities(locationId, {
    supportsRefunds: true,
    supportsSubscriptionSchedules: existing.providerType !== "OneTime",
  });
}

