import { prisma } from "../db/prisma";

const GHL_CLIENT_ID = process.env.GHL_CLIENT_ID;
const GHL_CLIENT_SECRET = process.env.GHL_CLIENT_SECRET;
const GHL_REDIRECT_URI = process.env.GHL_REDIRECT_URI;
const GHL_API_BASE_URL =
  process.env.GHL_API_BASE_URL || "https://services.leadconnectorhq.com";

if (!GHL_CLIENT_ID || !GHL_CLIENT_SECRET || !GHL_REDIRECT_URI) {
  throw new Error("Missing GHL OAuth environment variables");
}

interface GHLTokenResponse {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope?: string;
  userType?: "Company" | "Location" | string;
  companyId?: string;
  locationId?: string;
  userId?: string;
}

/**
 * Exchanges authorization code for access and refresh tokens.
 * Location tokens are stored on LocationProvider; Company tokens are stored on
 * AgencyInstallation so agency users can discover their sub-accounts.
 */
export async function exchangeCode(code: string, redirectUri?: string) {
  const resolvedRedirectUri = redirectUri || GHL_REDIRECT_URI!;

  const params = new URLSearchParams({
    client_id: GHL_CLIENT_ID!,
    client_secret: GHL_CLIENT_SECRET!,
    grant_type: "authorization_code",
    code,
    redirect_uri: resolvedRedirectUri,
  });

  const response = await fetch(`${GHL_API_BASE_URL}/oauth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Failed to exchange GHL authorization code: ${response.status} - ${errText}`,
    );
  }

  const data = (await response.json()) as GHLTokenResponse;
  const expiresAt = new Date(Date.now() + data.expires_in * 1000);

  if (data.userType === "Company") {
    if (!data.companyId) {
      throw new Error("OAuth token response is missing companyId");
    }

    return await prisma.agencyInstallation.upsert({
      where: { companyId: data.companyId },
      update: {
        ghlAccessToken: data.access_token,
        ghlRefreshToken: data.refresh_token,
        ghlTokenExpiresAt: expiresAt,
        userId: data.userId,
        scope: data.scope,
      },
      create: {
        companyId: data.companyId,
        ghlAccessToken: data.access_token,
        ghlRefreshToken: data.refresh_token,
        ghlTokenExpiresAt: expiresAt,
        userId: data.userId,
        scope: data.scope,
      },
    });
  }

  const locationId = data.locationId;
  if (!locationId) {
    throw new Error("OAuth token response is missing locationId");
  }

  return await prisma.locationProvider.upsert({
    where: { locationId },
    update: {
      ghlAccessToken: data.access_token,
      ghlRefreshToken: data.refresh_token,
      ghlTokenExpiresAt: expiresAt,
    },
    create: {
      locationId,
      ghlAccessToken: data.access_token,
      ghlRefreshToken: data.refresh_token,
      ghlTokenExpiresAt: expiresAt,
      sslczStoreId: "",
      sslczStorePasswordEnc: "",
      liveApiKey: "",
      livePublishableKey: "",
      testApiKey: "",
      testPublishableKey: "",
    },
  });
}

/**
 * Retrieves a valid GHL access token, automatically refreshing it if expired or
 * close to expiring (within a 5-minute buffer).
 */
export async function getAccessToken(locationId: string): Promise<string> {
  const provider = await prisma.locationProvider.findUnique({
    where: { locationId },
  });

  if (!provider) {
    throw new Error(`LocationProvider not found for locationId: ${locationId}`);
  }

  // Token expires within 5 minutes
  const bufferTime = 5 * 60 * 1000;
  if (provider.ghlTokenExpiresAt.getTime() - Date.now() < bufferTime) {
    return await refreshAccessToken(locationId, provider.ghlRefreshToken);
  }

  return provider.ghlAccessToken;
}

export async function getAgencyAccessToken(companyId: string): Promise<string> {
  const agency = await prisma.agencyInstallation.findUnique({
    where: { companyId },
  });

  if (!agency) {
    throw new Error(`AgencyInstallation not found for companyId: ${companyId}`);
  }

  const bufferTime = 5 * 60 * 1000;
  if (agency.ghlTokenExpiresAt.getTime() - Date.now() < bufferTime) {
    return await refreshAgencyAccessToken(companyId, agency.ghlRefreshToken);
  }

  return agency.ghlAccessToken;
}

/**
 * Mints a location-scoped access token from an agency-level token and
 * upserts a LocationProvider row for it. Needed because installing the app
 * at the agency level only creates an AgencyInstallation (Company token) —
 * no LocationProvider exists for any specific sub-account until this runs,
 * so opening Settings for a location the merchant hasn't touched yet would
 * otherwise fail with "Application is not installed in this location."
 */
export async function provisionLocationFromAgency(
  companyId: string,
  locationId: string,
) {
  const agencyToken = await getAgencyAccessToken(companyId);

  const params = new URLSearchParams({ companyId, locationId });

  const response = await fetch(`${GHL_API_BASE_URL}/oauth/locationToken`, {
    method: "POST",
    headers: {
      Authorization: `Bearer ${agencyToken}`,
      "Content-Type": "application/x-www-form-urlencoded",
      Version: "2021-07-28",
    },
    body: params.toString(),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Failed to provision location token for ${locationId}: ${response.status} - ${errText}`,
    );
  }

  const data = (await response.json()) as GHLTokenResponse;
  const expiresAt = new Date(Date.now() + data.expires_in * 1000);

  return await prisma.locationProvider.upsert({
    where: { locationId },
    update: {
      ghlAccessToken: data.access_token,
      ghlRefreshToken: data.refresh_token,
      ghlTokenExpiresAt: expiresAt,
    },
    create: {
      locationId,
      ghlAccessToken: data.access_token,
      ghlRefreshToken: data.refresh_token,
      ghlTokenExpiresAt: expiresAt,
      sslczStoreId: "",
      sslczStorePasswordEnc: "",
      liveApiKey: "",
      livePublishableKey: "",
      testApiKey: "",
      testPublishableKey: "",
    },
  });
}

/**
 * Internal helper to exchange a GHL refresh token for a new set of tokens.
 */
async function refreshAccessToken(
  locationId: string,
  refreshToken: string,
): Promise<string> {
  const params = new URLSearchParams({
    client_id: GHL_CLIENT_ID!,
    client_secret: GHL_CLIENT_SECRET!,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });

  const response = await fetch(`${GHL_API_BASE_URL}/oauth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Failed to refresh GHL access token for location ${locationId}: ${response.status} - ${errText}`,
    );
  }

  const data = await response.json();
  const expiresAt = new Date(Date.now() + data.expires_in * 1000);

  const updated = await prisma.locationProvider.update({
    where: { locationId },
    data: {
      ghlAccessToken: data.access_token,
      ghlRefreshToken: data.refresh_token,
      ghlTokenExpiresAt: expiresAt,
    },
  });

  return updated.ghlAccessToken;
}

async function refreshAgencyAccessToken(
  companyId: string,
  refreshToken: string,
): Promise<string> {
  const params = new URLSearchParams({
    client_id: GHL_CLIENT_ID!,
    client_secret: GHL_CLIENT_SECRET!,
    grant_type: "refresh_token",
    refresh_token: refreshToken,
  });

  const response = await fetch(`${GHL_API_BASE_URL}/oauth/token`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: params.toString(),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Failed to refresh GHL agency access token for company ${companyId}: ${response.status} - ${errText}`,
    );
  }

  const data = (await response.json()) as GHLTokenResponse;
  const expiresAt = new Date(Date.now() + data.expires_in * 1000);

  const updated = await prisma.agencyInstallation.update({
    where: { companyId },
    data: {
      ghlAccessToken: data.access_token,
      ghlRefreshToken: data.refresh_token,
      ghlTokenExpiresAt: expiresAt,
      userId: data.userId,
      scope: data.scope,
    },
  });

  return updated.ghlAccessToken;
}
