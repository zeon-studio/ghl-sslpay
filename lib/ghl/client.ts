import { getAccessToken } from "./oauth";

const GHL_API_BASE_URL =
  process.env.GHL_API_BASE_URL || "https://services.leadconnectorhq.com";

export interface ProviderConfigPayload {
  name: string;
  description: string;
  imageUrl: string;
  paymentsUrl: string;
  queryUrl: string;
  supportsSubscriptionSchedule: boolean;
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

  // 409 = already exists — that's fine, treat as success
  if (!response.ok && response.status !== 409) {
    const errText = await response.text();
    throw new Error(
      `Failed to create GHL provider base config: ${response.status} - ${errText}`,
    );
  }

  return response.status === 409
    ? { alreadyExists: true }
    : await response.json();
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
