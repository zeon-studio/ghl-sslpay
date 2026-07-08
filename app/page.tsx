import { prisma } from "@/lib/db/prisma";
import Link from "next/link";
import SyncProviderButton from "./components/SyncProviderButton";
import "./home.css";

export default async function HomePage() {
  // Read basic config from environment variables (safe server-side check)
  const isGhlConfigured = !!(
    process.env.GHL_CLIENT_ID && process.env.GHL_CLIENT_SECRET
  );
  const isSsoConfigured = !!process.env.GHL_SSO_KEY;
  const isDbConfigured = !!process.env.DATABASE_URL;
  const isEncryptionConfigured = !!process.env.ENCRYPTION_KEY;

  // Retrieve connected sub-account locations from the database
  let connectedLocations: Array<import("@prisma/client").LocationProvider> = [];
  try {
    if (isDbConfigured) {
      connectedLocations = await prisma.locationProvider.findMany({
        orderBy: { createdAt: "desc" },
      });
    }
  } catch (err) {
    console.error("Failed to fetch location providers:", err);
  }

  const appUrl = process.env.NEXT_PUBLIC_APP_URL || "http://localhost:3000";

  return (
    <div className="home-container">
      <div className="home-card">
        {/* Header */}
        <header className="home-header">
          <div className="home-title">
            <h1>GHL SSLPay Gateway</h1>
            <p>SSLCommerz Custom Payment Provider for GoHighLevel</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="https://sandbox.sslcommerz.com/gwprocess/images/logo.png"
            alt="SSLCommerz Logo"
            className="home-logo"
          />
        </header>

        {/* Quick Links */}
        <div className="quick-links">
          <a href="/api/auth/ghl" className="link-btn primary">
            🔌 Connect Platform
          </a>
          <Link href="/settings?sso_token=test_sso_token" className="link-btn">
            ⚙️ Setup Settings Panel
          </Link>
          <Link
            href="/pay?amount=100&currency=BDT&transactionId=sandbox_test"
            className="link-btn"
          >
            💳 Try Checkout Iframe
          </Link>
          <a
            href="https://github.com/somrat/GoHighLevel"
            target="_blank"
            rel="noreferrer"
            className="link-btn"
          >
            📂 View Code Repository
          </a>
        </div>

        {/* Integration Status Grid */}
        <section className="status-grid">
          <div className="status-card">
            <div className="status-title">
              <span>🗄️</span> Database State
            </div>
            <div
              className={`status-value ${isDbConfigured ? "connected" : ""}`}
            >
              {isDbConfigured ? "Connected" : "Missing Database URL"}
            </div>
            <p className="status-desc">
              Prisma client configured with PostgreSQL driver adapter and
              connection pooling.
            </p>
          </div>

          <div className="status-card">
            <div className="status-title">
              <span>🔑</span> GHL OAuth Setup
            </div>
            <div
              className={`status-value ${isGhlConfigured ? "connected" : ""}`}
            >
              {isGhlConfigured ? "Configured" : "Missing OAuth Credentials"}
            </div>
            <p className="status-desc">
              OAuth tokens exchanged and refreshed dynamically using location
              details.
            </p>
          </div>

          <div className="status-card">
            <div className="status-title">
              <span>🔐</span> SSO Key Decryption
            </div>
            <div
              className={`status-value ${isSsoConfigured ? "connected" : ""}`}
            >
              {isSsoConfigured ? "Active" : "Key Not Set"}
            </div>
            <p className="status-desc">
              AES-256-CBC decryptor deriving EVP keys using OpenSSL layout.
            </p>
          </div>

          <div className="status-card">
            <div className="status-title">
              <span>🔒</span> Credential Protection
            </div>
            <div
              className={`status-value ${isEncryptionConfigured ? "connected" : ""}`}
            >
              {isEncryptionConfigured ? "Active" : "Key Not Set"}
            </div>
            <p className="status-desc">
              Merchant gateway secrets encrypted at rest using AES-256-GCM
              authenticated cipher.
            </p>
          </div>

          <div className="status-card">
            <div className="status-title">
              <span>🛡️</span> Security Hardening
            </div>
            <div className="status-value connected">Enabled</div>
            <p className="status-desc">
              Rate limiting (Next.js proxy middleware) & frame policies
              configured.
            </p>
          </div>
        </section>

        <section className="doc-section locations-section">
          <div
            style={{
              display: "flex",
              justifyContent: "space-between",
              alignItems: "center",
              marginBottom: "1.5rem",
            }}
          >
            <h2 style={{ margin: 0 }}>
              <span>🔌</span> Connected GoHighLevel Locations
            </h2>
            {connectedLocations.length > 0 && (
              <div>
                <p
                  style={{
                    fontSize: "0.75rem",
                    color: "#64748b",
                    margin: "0 0 0.35rem 0",
                  }}
                >
                  Sync all to current URL
                </p>
                <SyncProviderButton />
              </div>
            )}
          </div>
          {connectedLocations.length === 0 ? (
            <div className="no-locations-card">
              <p style={{ color: "#94a3b8", margin: 0 }}>
                No sub-account locations connected yet. Click &quot;Connect
                Platform&quot; above to authorize the integration.
              </p>
            </div>
          ) : (
            <div
              className="locations-list"
              style={{ display: "flex", flexDirection: "column", gap: "1rem" }}
            >
              {connectedLocations.map(
                (loc: {
                  id: number;
                  locationId: string;
                  sslczStoreId: string;
                  sslczStorePasswordEnc: string;
                  sslczEnvironment: string;
                  testPublishableKey: string;
                  livePublishableKey: string;
                  createdAt: Date;
                }) => {
                  const hasSslCredentials = !!(
                    loc.sslczStoreId && loc.sslczStorePasswordEnc
                  );
                  return (
                    <div
                      key={loc.id}
                      className="location-item-card"
                      style={{
                        background: "rgba(255, 255, 255, 0.02)",
                        border: "1px solid rgba(255, 255, 255, 0.06)",
                        borderRadius: "12px",
                        padding: "1.25rem",
                        display: "flex",
                        flexDirection: "column",
                        gap: "0.75rem",
                      }}
                    >
                      <div
                        style={{
                          display: "flex",
                          justifyContent: "space-between",
                          alignItems: "center",
                        }}
                      >
                        <div>
                          <span
                            style={{ fontSize: "0.85rem", color: "#64748b" }}
                          >
                            Location ID:
                          </span>
                          <code
                            style={{
                              marginLeft: "0.5rem",
                              color: "#38bdf8",
                              background: "rgba(56, 189, 248, 0.1)",
                              padding: "0.2rem 0.5rem",
                              borderRadius: "4px",
                            }}
                          >
                            {loc.locationId}
                          </code>
                        </div>
                        <span
                          style={{
                            fontSize: "0.75rem",
                            fontWeight: 600,
                            padding: "0.25rem 0.6rem",
                            borderRadius: "20px",
                            background: hasSslCredentials
                              ? "rgba(16, 185, 129, 0.1)"
                              : "rgba(234, 179, 8, 0.1)",
                            color: hasSslCredentials ? "#10b981" : "#eab308",
                          }}
                        >
                          {hasSslCredentials
                            ? "Configured"
                            : "Credentials Missing"}
                        </span>
                      </div>
                      <div
                        style={{
                          display: "grid",
                          gridTemplateColumns:
                            "repeat(auto-fit, minmax(200px, 1fr))",
                          gap: "0.75rem",
                          fontSize: "0.85rem",
                          color: "#94a3b8",
                        }}
                      >
                        <div>
                          <strong>Environment:</strong>{" "}
                          <span
                            style={{
                              textTransform: "capitalize",
                              color: "#ffffff",
                            }}
                          >
                            {loc.sslczEnvironment || "N/A"}
                          </span>
                        </div>
                        <div>
                          <strong>Test Key:</strong>{" "}
                          <code style={{ color: "#e2e8f0" }}>
                            {loc.testPublishableKey || "N/A"}
                          </code>
                        </div>
                        <div>
                          <strong>Live Key:</strong>{" "}
                          <code style={{ color: "#e2e8f0" }}>
                            {loc.livePublishableKey || "N/A"}
                          </code>
                        </div>
                      </div>
                      {/* Per-location sync button */}
                      <div
                        style={{
                          borderTop: "1px solid rgba(255,255,255,0.05)",
                          paddingTop: "0.75rem",
                        }}
                      >
                        <SyncProviderButton locationId={loc.locationId} />
                      </div>
                    </div>
                  );
                },
              )}
            </div>
          )}
        </section>

        {/* Step-by-Step Setup Guide */}
        <section className="doc-section">
          <h2>
            <span>🚀</span> GoHighLevel Custom Provider Registration
          </h2>
          <div className="doc-list">
            <div className="doc-item">
              <div className="doc-number">1</div>
              <div className="doc-content">
                <h3>Define App Details</h3>
                <p>
                  Register the following redirect endpoint URL inside your
                  GoHighLevel developer portal:
                </p>
                <div className="code-block">{`${appUrl}/api/auth/callback`}</div>
              </div>
            </div>

            <div className="doc-item">
              <div className="doc-number">2</div>
              <div className="doc-content">
                <h3>Automatic Iframe Configuration</h3>
                <p>
                  GHL mounts the settings panel in the Location settings. When
                  the merchant inputs their SSLCommerz credentials and saves,
                  the integration automatically triggers the Connect API.
                </p>
              </div>
            </div>

            <div className="doc-item">
              <div className="doc-number">3</div>
              <div className="doc-content">
                <h3>Manual Connect Endpoint (Optional)</h3>
                <p>
                  To manually connect or register the payment provider, trigger
                  the two-step provider endpoints:
                </p>
                <div className="code-block">
                  {`# Step A: create/update provider integration\n
curl -X POST "https://services.leadconnectorhq.com/payments/custom-provider/provider?locationId=<LOCATION_ID>" \\
  -H "Authorization: Bearer <GHL_ACCESS_TOKEN>" \\
  -H "Version: v3" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "SSLCommerz",
    "description": "SSLCommerz payment gateway for Bangladesh",
    "imageUrl": "${appUrl}/logo.png",
    "paymentsUrl": "${appUrl}/pay",
    "queryUrl": "${appUrl}/api/payments/query",
    "supportsSubscriptionSchedule": false
  }'

# Step B: connect location API keys
curl -X POST "https://services.leadconnectorhq.com/payments/custom-provider/connect?locationId=<LOCATION_ID>" \\
  -H "Authorization: Bearer <GHL_ACCESS_TOKEN>" \\
  -H "Version: v3" \\
  -H "Content-Type: application/json" \\
  -d '{
    "live": {
      "apiKey": "live_key_xxx",
      "publishableKey": "live_pub_xxx"
    },
    "test": {
      "apiKey": "test_key_xxx",
      "publishableKey": "test_pub_xxx"
    }
  }'`}
                </div>
              </div>
            </div>
          </div>
        </section>
      </div>
    </div>
  );
}
