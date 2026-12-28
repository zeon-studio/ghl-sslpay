import { getAuthorizationClientId } from "@/lib/ghl/oauth-token";
import { NextResponse } from "next/server";

export async function GET() {
  try {
    const base =
      process.env.GHL_BASE_URL || "https://marketplace.gohighlevel.com";
    const redirectUri =
      process.env.GHL_REDIRECT_URI ||
      `${process.env.NEXT_PUBLIC_APP_URL}/api/auth/callback`;
    const clientId = getAuthorizationClientId();

    if (!clientId) {
      return NextResponse.json(
        { error: "Missing GHL_CLIENT_ID environment variable" },
        { status: 500 },
      );
    }

    const scopes = [
      "payments/orders.readonly",
      "payments/orders.write",
      "payments/subscriptions.readonly",
      "payments/transactions.readonly",
      "payments/custom-provider.readonly",
      "payments/custom-provider.write",
      "products.readonly",
      "products/prices.readonly",
      "locations.readonly",
    ].join(" ");

    const state = crypto.randomUUID();

    const versionId = process.env.GHL_APP_VERSION_ID || clientId.split("-")[0];

    const params = new URLSearchParams({
      response_type: "code",
      redirect_uri: redirectUri,
      client_id: clientId,
      scope: scopes,
      state,
      version_id: versionId,
    });

    const authUrl = `${base}/oauth/chooselocation?${params.toString()}`;
    const response = NextResponse.redirect(authUrl);

    // Save CSRF state token in cookie
    response.cookies.set("ghl_oauth_state", state, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 10, // 10 minutes
      path: "/",
    });

    response.cookies.set("ghl_oauth_redirect_uri", redirectUri, {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 10,
      path: "/",
    });

    return response;
  } catch (err: unknown) {
    console.error("GHL OAuth initiation error:", err);
    return NextResponse.json(
      { error: "Failed to initiate OAuth flow" },
      { status: 500 },
    );
  }
}
