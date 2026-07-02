import { getAccessToken } from "./oauth";

const GHL_API_BASE_URL = process.env.GHL_API_BASE_URL || "https://services.leadconnectorhq.com";

export interface ConnectProviderPayload {
  name: string;
  description: string;
  imageUrl: string;
  paymentsUrl: string;
  queryUrl: string;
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
 * Registers/connects the custom payment provider configuration for a location
 * in GoHighLevel using the Connect API.
 */
export async function connectCustomProvider(locationId: string, payload: ConnectProviderPayload) {
  const token = await getAccessToken(locationId);

  const response = await fetch(`${GHL_API_BASE_URL}/payments/custom-provider/connect?locationId=${locationId}`, {
    method: "POST",
    headers: {
      "Authorization": `Bearer ${token}`,
      "Version": "2021-07-28",
      "Content-Type": "application/json",
    },
    body: JSON.stringify(payload),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`Failed to connect custom payment provider in GHL: ${response.status} - ${errText}`);
  }

  return await response.json();
}
