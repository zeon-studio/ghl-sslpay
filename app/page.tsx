import Link from "next/link";
import "./home.css";

export default function HomePage() {
  // Read basic config from environment variables (safe server-side check)
  const isGhlConfigured = !!(
    process.env.GHL_CLIENT_ID && process.env.GHL_CLIENT_SECRET
  );
  const isSsoConfigured = !!process.env.GHL_SSO_KEY;
  const isDbConfigured = !!process.env.DATABASE_URL;
  const isEncryptionConfigured = !!process.env.ENCRYPTION_KEY;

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
                  the Connect endpoint:
                </p>
                <div className="code-block">
                  {`curl -X POST "https://services.leadconnectorhq.com/payments/custom-provider/connect" \\
  -H "Authorization: Bearer <GHL_ACCESS_TOKEN>" \\
  -H "Content-Type: application/json" \\
  -d '{
    "name": "SSLCommerz",
    "description": "SSLCommerz payment gateway for Bangladesh",
    "imageUrl": "${appUrl}/logo.png",
    "settingsUrl": "${appUrl}/settings",
    "checkoutUrl": "${appUrl}/pay",
    "queryUrl": "${appUrl}/api/payments/query",
    "liveMode": false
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
