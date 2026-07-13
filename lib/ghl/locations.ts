import { getAccessToken, getAgencyAccessToken } from "./oauth";

const GHL_API_BASE_URL =
  process.env.GHL_API_BASE_URL || "https://services.leadconnectorhq.com";

export interface GHLLocationSummary {
  id: string;
  name?: string;
  address?: string;
  city?: string;
  state?: string;
  country?: string;
}

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === "object"
    ? (value as Record<string, unknown>)
    : null;
}

function normalizeLocation(value: unknown): GHLLocationSummary | null {
  const record = asRecord(value);
  if (!record) return null;

  const id =
    typeof record.id === "string"
      ? record.id
      : typeof record.locationId === "string"
        ? record.locationId
        : undefined;

  if (!id) return null;

  return {
    id,
    name: typeof record.name === "string" ? record.name : undefined,
    address: typeof record.address === "string" ? record.address : undefined,
    city: typeof record.city === "string" ? record.city : undefined,
    state: typeof record.state === "string" ? record.state : undefined,
    country: typeof record.country === "string" ? record.country : undefined,
  };
}

function extractLocations(payload: unknown): GHLLocationSummary[] {
  if (Array.isArray(payload)) {
    return payload.flatMap((item) => {
      const location = normalizeLocation(item);
      return location ? [location] : [];
    });
  }

  const record = asRecord(payload);
  if (!record) return [];

  for (const key of ["locations", "location", "data", "items", "results"]) {
    const value = record[key];
    // GHL wraps a single-location response as { location: {...} } (an
    // object, not an array) — recurse into it either way.
    if (Array.isArray(value) || asRecord(value)) {
      return extractLocations(value);
    }
  }

  const single = normalizeLocation(record);
  return single ? [single] : [];
}

export async function getLocationDetails(
  locationId: string,
): Promise<GHLLocationSummary | null> {
  const token = await getAccessToken(locationId);

  const response = await fetch(`${GHL_API_BASE_URL}/locations/${locationId}`, {
    headers: {
      Authorization: `Bearer ${token}`,
      Version: "v3",
      Accept: "application/json",
    },
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Failed to fetch GHL location details: ${response.status} - ${errText}`,
    );
  }

  const locations = extractLocations(await response.json());
  return locations[0] ?? null;
}

export async function searchAgencyLocations(companyId: string) {
  const token = await getAgencyAccessToken(companyId);
  const query = new URLSearchParams({
    companyId,
    limit: "50",
  });

  const response = await fetch(
    `${GHL_API_BASE_URL}/locations/search?${query.toString()}`,
    {
      headers: {
        Authorization: `Bearer ${token}`,
        Version: "v3",
        Accept: "application/json",
      },
    },
  );

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(
      `Failed to search GHL locations: ${response.status} - ${errText}`,
    );
  }

  return extractLocations(await response.json());
}
