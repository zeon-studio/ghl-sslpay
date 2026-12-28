interface OAuthCredentials {
  clientId: string;
  clientSecret: string;
}

/**
 * Client keys to try, in order. During a key rotation the replacement key goes in
 * GHL_NEW_CLIENT_ID and GHL_NEW_CLIENT_SECRET while the current key stays in place.
 */
export function getOAuthCredentials(): OAuthCredentials[] {
  return [
    [process.env.GHL_NEW_CLIENT_ID, process.env.GHL_NEW_CLIENT_SECRET],
    [process.env.GHL_CLIENT_ID, process.env.GHL_CLIENT_SECRET],
  ].flatMap(([id, secret]) => {
    const clientId = id?.trim();
    const clientSecret = secret?.trim();
    return clientId && clientSecret ? [{ clientId, clientSecret }] : [];
  });
}

/** The client ID to start a new authorization with. */
export function getAuthorizationClientId(): string | undefined {
  return getOAuthCredentials()[0]?.clientId ?? process.env.GHL_CLIENT_ID;
}

/** The provider answered and refused the grant, so no tokens were issued. */
export function isRejectedGrant(status: number | undefined): boolean {
  return status !== undefined && [400, 401, 403, 422].includes(status);
}

/**
 * Requests tokens with each client key until one is accepted. Only a definite
 * rejection moves on to the next key. Timeouts and server errors are ambiguous
 * and may have consumed the single-use grant.
 */
export async function requestOAuthToken(
  url: string,
  grant: Record<string, string>,
  signal?: AbortSignal,
): Promise<Response> {
  let response: Response | undefined;
  for (const { clientId, clientSecret } of getOAuthCredentials()) {
    response = await fetch(url, {
      method: "POST",
      headers: {
        "Content-Type": "application/x-www-form-urlencoded",
        Accept: "application/json",
      },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        ...grant,
      }),
      signal,
    });
    if (!isRejectedGrant(response.status)) break;
  }
  if (!response) throw new Error("OAuth client credentials are not configured");
  return response;
}
