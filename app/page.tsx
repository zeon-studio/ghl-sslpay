import { prisma } from "@/lib/db/prisma";
import Link from "next/link";
import SyncProviderButton from "./components/SyncProviderButton";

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

  return (
    <div className="min-h-screen bg-zinc-950 text-slate-100 px-8 py-16 flex flex-col items-center font-sans">
      <div className="w-full max-w-225 bg-white/4 backdrop-blur-xl border border-white/8 rounded-3xl p-12 shadow-[0_20px_40px_rgba(0,0,0,0.4)]">

        {/* Header */}
        <header className="flex justify-between items-center border-b border-white/8 pb-8 mb-10">
          <div>
            <h1 className="text-4xl font-extrabold text-sky-400 tracking-tight mb-2">
              GHL SSLPay Gateway
            </h1>
            <p className="text-slate-400 text-base">
              SSLCommerz Custom Payment Provider for GoHighLevel
            </p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/logo.png" alt="SSLPay Logo" className="h-12 object-contain" />
        </header>

        {/* Quick Links */}
        <div className="flex gap-4 mb-12 flex-wrap">
          {connectedLocations.length > 0 ? (
            <a
              href="/api/auth/ghl"
              className="flex-1 min-w-50 flex items-center justify-center gap-3 bg-emerald-600 border border-emerald-600 shadow-[0_4px_14px_rgba(16,185,129,0.3)] px-6 py-4 rounded-xl text-white font-semibold no-underline transition-all duration-200 hover:bg-emerald-500 hover:-translate-y-px hover:shadow-[0_6px_20px_rgba(16,185,129,0.4)]"
            >
              ✅ Platform Connected
            </a>
          ) : (
            <a
              href="/api/auth/ghl"
              className="flex-1 min-w-50 flex items-center justify-center gap-3 bg-blue-600 border border-blue-600 shadow-[0_4px_14px_rgba(59,130,246,0.3)] px-6 py-4 rounded-xl text-white font-semibold no-underline transition-all duration-200 hover:bg-blue-500 hover:-translate-y-px hover:shadow-[0_6px_20px_rgba(59,130,246,0.4)]"
            >
              🔌 Connect Platform
            </a>
          )}
          <Link
            href="/settings?sso_token=test_sso_token"
            className="flex-1 min-w-50 flex items-center justify-center gap-3 bg-white/5 border border-white/10 px-6 py-4 rounded-xl text-white font-semibold no-underline transition-all duration-200 hover:bg-blue-500 hover:border-blue-500 hover:-translate-y-px"
          >
            ⚙️ Setup Settings Panel
          </Link>
          <Link
            href="/pay?amount=100&currency=BDT&transactionId=sandbox_test"
            className="flex-1 min-w-50 flex items-center justify-center gap-3 bg-white/5 border border-white/10 px-6 py-4 rounded-xl text-white font-semibold no-underline transition-all duration-200 hover:bg-blue-500 hover:border-blue-500 hover:-translate-y-px"
          >
            💳 Try Checkout Iframe
          </Link>
        </div>

        {/* Integration Status Grid */}
        <section className="grid grid-cols-[repeat(auto-fit,minmax(260px,1fr))] gap-6 mb-12">
          {[
            {
              icon: "🗄️",
              label: "Database State",
              ok: isDbConfigured,
              value: isDbConfigured ? "Connected" : "Missing Database URL",
              desc: "Prisma client configured with PostgreSQL driver adapter and connection pooling.",
            },
            {
              icon: "🔑",
              label: "GHL OAuth Setup",
              ok: isGhlConfigured,
              value: isGhlConfigured ? "Configured" : "Missing OAuth Credentials",
              desc: "OAuth tokens exchanged and refreshed dynamically using location details.",
            },
            {
              icon: "🔐",
              label: "SSO Key Decryption",
              ok: isSsoConfigured,
              value: isSsoConfigured ? "Active" : "Key Not Set",
              desc: "AES-256-CBC decryptor deriving EVP keys using OpenSSL layout.",
            },
            {
              icon: "🔒",
              label: "Credential Protection",
              ok: isEncryptionConfigured,
              value: isEncryptionConfigured ? "Active" : "Key Not Set",
              desc: "Merchant gateway secrets encrypted at rest using AES-256-GCM authenticated cipher.",
            },
          ].map(({ icon, label, ok, value, desc }) => (
            <div
              key={label}
              className="bg-white/3 border border-white/5 rounded-2xl p-6 transition-all duration-200 hover:-translate-y-0.5 hover:border-blue-500/30"
            >
              <div className="text-sm font-semibold text-slate-400 mb-3 flex items-center gap-2">
                <span>{icon}</span>
                {label}
              </div>
              <div className={`text-xl font-bold ${ok ? "text-emerald-400" : "text-white"}`}>
                {value}
              </div>
              <p className="text-xs text-slate-500 mt-2">{desc}</p>
            </div>
          ))}
        </section>

        {/* Connected Locations */}
        <section className="bg-white/2 border border-white/4 rounded-2xl p-8 mb-8">
          <div className="flex justify-between items-center mb-6">
            <h2 className="text-2xl font-bold text-white flex items-center gap-3 m-0">
              <span>🔌</span> Connected GoHighLevel Locations
            </h2>
          </div>

          {connectedLocations.length === 0 ? (
            <p className="text-slate-400 m-0">
              No sub-account locations connected yet. Click &quot;Connect
              Platform&quot; above to authorize the integration.
            </p>
          ) : (
            <div className="flex flex-col gap-4">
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
                      className="bg-white/2 border border-white/6 rounded-xl p-5 flex flex-col gap-3"
                    >
                      <div className="flex justify-between items-center">
                        <div>
                          <span className="text-sm text-slate-500">
                            Location ID:
                          </span>
                          <code className="ml-2 text-sky-400 bg-sky-400/10 px-2 py-0.5 rounded">
                            {loc.locationId}
                          </code>
                        </div>
                        <span
                          className={`text-xs font-semibold px-2.5 py-1 rounded-full ${
                            hasSslCredentials
                              ? "bg-emerald-500/10 text-emerald-500"
                              : "bg-yellow-500/10 text-yellow-500"
                          }`}
                        >
                          {hasSslCredentials ? "Configured" : "Credentials Missing"}
                        </span>
                      </div>

                      <div className="grid grid-cols-[repeat(auto-fit,minmax(200px,1fr))] gap-3 text-sm text-slate-400">
                        <div>
                          <strong>Environment:</strong>{" "}
                          <span className="capitalize text-white">
                            {loc.sslczEnvironment || "N/A"}
                          </span>
                        </div>
                        <div>
                          <strong>Test Key:</strong>{" "}
                          <code className="text-slate-200 break-all whitespace-normal">
                            {loc.testPublishableKey || "N/A"}
                          </code>
                        </div>
                        <div>
                          <strong>Live Key:</strong>{" "}
                          <code className="text-slate-200 break-all whitespace-normal">
                            {loc.livePublishableKey || "N/A"}
                          </code>
                        </div>
                      </div>

                      <div className="border-t border-white/5 pt-3">
                        <SyncProviderButton locationId={loc.locationId} />
                      </div>
                    </div>
                  );
                },
              )}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
