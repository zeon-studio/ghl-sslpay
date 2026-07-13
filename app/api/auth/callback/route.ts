import { exchangeCode } from "@/lib/ghl/oauth";
import { NextRequest, NextResponse } from "next/server";

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const code = searchParams.get("code");
  const error = searchParams.get("error");
  const state = searchParams.get("state");
  const expectedState = request.cookies.get("ghl_oauth_state")?.value;
  const redirectUri = request.cookies.get("ghl_oauth_redirect_uri")?.value;

  const clearOauthCookies = (response: NextResponse) => {
    response.cookies.set("ghl_oauth_state", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    response.cookies.set("ghl_oauth_redirect_uri", "", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 0,
      path: "/",
    });
    return response;
  };

  if (error) {
    return clearOauthCookies(
      NextResponse.json(
        { error: `GHL Installation Error: ${error}` },
        { status: 400 },
      ),
    );
  }

  if (!code) {
    return clearOauthCookies(
      NextResponse.json(
        { error: "Missing authorization code" },
        { status: 400 },
      ),
    );
  }

  if (!state || !expectedState || state !== expectedState) {
    return clearOauthCookies(
      NextResponse.json(
        {
          error:
            "Invalid OAuth state. Restart the GoHighLevel installation flow.",
        },
        { status: 400 },
      ),
    );
  }

  try {
    await exchangeCode(code, redirectUri);

    // Render a premium success page instructing the user that installation succeeded
    const successResponse = clearOauthCookies(
      new NextResponse(
        `<!DOCTYPE html>
      <html>
        <head>
          <title>App Installed Successfully</title>
          <style>
            body {
              font-family: -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif;
              display: flex;
              align-items: center;
              justify-content: center;
              height: 100vh;
              margin: 0;
              background: linear-gradient(135deg, #0f172a 0%, #1e1b4b 100%);
              color: #f1f5f9;
            }
            .card {
              background: rgba(30, 41, 59, 0.7);
              backdrop-filter: blur(16px);
              border: 1px solid rgba(255, 255, 255, 0.1);
              padding: 3rem;
              border-radius: 24px;
              box-shadow: 0 20px 25px -5px rgba(0, 0, 0, 0.3), 0 10px 10px -5px rgba(0, 0, 0, 0.3);
              text-align: center;
              max-width: 500px;
              width: 100%;
              animation: fadeIn 0.6s cubic-bezier(0.16, 1, 0.3, 1);
            }
            .steps {
              text-align: left;
              background: rgba(15, 23, 42, 0.6);
              border: 1px solid rgba(255, 255, 255, 0.08);
              border-radius: 16px;
              padding: 1.25rem 1.5rem;
              margin: 0 0 2rem 0;
            }
            .steps ol {
              margin: 0;
              padding: 0 0 0 1.25rem;
              color: #cbd5e1;
              font-size: 0.9rem;
              line-height: 1.9;
            }
            .steps li::marker {
              color: #3b82f6;
              font-weight: 700;
            }
            .steps strong {
              color: #ffffff;
            }
            @keyframes fadeIn {
              from { opacity: 0; transform: translateY(20px); }
              to { opacity: 1; transform: translateY(0); }
            }
            .icon-wrapper {
              width: 72px;
              height: 72px;
              background: rgba(16, 185, 129, 0.1);
              border: 1px solid rgba(16, 185, 129, 0.3);
              border-radius: 50%;
              display: flex;
              align-items: center;
              justify-content: center;
              margin: 0 auto 1.5rem auto;
              color: #10b981;
            }
            h1 {
              font-size: 1.75rem;
              font-weight: 700;
              margin: 0 0 1rem 0;
              color: #ffffff;
            }
            p {
              font-size: 1rem;
              color: #94a3b8;
              line-height: 1.6;
              margin: 0 0 2rem 0;
            }
            .btn {
              background: linear-gradient(90deg, #2563eb 0%, #3b82f6 100%);
              color: white;
              border: none;
              padding: 0.85rem 2rem;
              border-radius: 12px;
              font-size: 0.95rem;
              font-weight: 600;
              cursor: pointer;
              transition: transform 0.2s, box-shadow 0.2s;
              box-shadow: 0 4px 14px 0 rgba(37, 99, 235, 0.3);
            }
            .btn:hover {
              transform: translateY(-1px);
              box-shadow: 0 6px 20px 0 rgba(37, 99, 235, 0.4);
            }
            .btn:active {
              transform: translateY(0);
            }
          </style>
        </head>
        <body>
          <div class="card">
            <div class="icon-wrapper">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" stroke-width="2.5" stroke="currentColor" style="width: 36px; height: 36px;">
                <path stroke-linecap="round" stroke-linejoin="round" d="M4.5 12.75l6 6 9-13.5" />
              </svg>
            </div>
            <h1>Installation Successful!</h1>
            <p>SSLCommerz is now connected to your GoHighLevel account. One more step to start accepting payments — configure your store credentials:</p>
            <div class="steps">
              <ol>
                <li>Close this window and return to GoHighLevel</li>
                <li>Go to <strong>Payments &rarr; Integrations</strong></li>
                <li>Find <strong>SSLPay</strong> under Custom Providers</li>
                <li>Click <strong>Manage</strong> to open Settings</li>
                <li>Enter your SSLCommerz Store ID &amp; Password, then Save</li>
              </ol>
            </div>
            <button class="btn" onclick="window.close()">Close Window</button>
          </div>
        </body>
      </html>`,
        { headers: { "Content-Type": "text/html" } },
      ),
    );

    // Marks this browser (the one that just completed OAuth) so the public
    // landing page can greet it as connected — not a global "someone
    // installed this app somewhere" flag, just this visitor's own history.
    successResponse.cookies.set("ghl_installed", "true", {
      httpOnly: true,
      secure: process.env.NODE_ENV === "production",
      sameSite: "lax",
      maxAge: 60 * 60 * 24 * 365,
      path: "/",
    });

    return successResponse;
  } catch (err: unknown) {
    console.error("GHL OAuth callback error:", err);
    const rawMessage =
      err instanceof Error
        ? err.message
        : "Failed to exchange authorization code";
    const message = rawMessage.includes("invalid_grant")
      ? "Failed to exchange GoHighLevel authorization code. The code may have expired, already been used, or the redirect URI may not exactly match the one configured in your app. Restart the installation flow from GoHighLevel and confirm the callback URL matches GHL_REDIRECT_URI exactly."
      : rawMessage;
    return clearOauthCookies(
      NextResponse.json(
        { error: message, details: rawMessage },
        { status: 500 },
      ),
    );
  }
}
