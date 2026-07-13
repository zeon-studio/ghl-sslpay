import { prisma } from "@/lib/db/prisma";
import DashboardTabs from "./components/DashboardTabs";

// Gates the admin dashboard (locations, transactions, raw webhook payloads —
// including plaintext API keys) behind a shared secret. Customers/installers
// only ever see the public landing view below. `isConnected` is a plain
// boolean (at least one location installed) — no transaction/webhook/API-key
// data is ever queried or exposed on this path.
function PublicLanding({ isConnected }: { isConnected: boolean }) {
  return (
    <div className="min-h-screen bg-zinc-950 text-slate-100 px-8 py-16 flex flex-col items-center font-sans">
      <div className="w-full max-w-2xl bg-white/4 backdrop-blur-xl border border-white/8 rounded-3xl p-12 shadow-[0_20px_40px_rgba(0,0,0,0.4)] text-center">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src="/logo.png"
          alt="SSLPay Logo"
          className="h-14 mx-auto mb-6 rounded-xl object-contain bg-white/3 border border-white/8 p-1"
        />
        <h1 className="text-4xl font-extrabold text-sky-400 tracking-tight mb-3">
          GHL SSLPay Gateway
        </h1>
        <p className="text-slate-400 text-base mb-8">
          SSLCommerz Custom Payment Provider for GoHighLevel
        </p>
        {isConnected ? (
          <div className="inline-flex items-center justify-center gap-3 bg-emerald-600/15 border border-emerald-600/40 px-6 py-4 rounded-xl text-emerald-300 font-semibold">
            ✅ App Installed &amp; Connected
          </div>
        ) : (
          <a
            href="/api/auth/ghl"
            className="inline-flex items-center justify-center gap-3 bg-blue-600 border border-blue-600 shadow-[0_4px_14px_rgba(59,130,246,0.3)] px-6 py-4 rounded-xl text-white font-semibold no-underline transition-all duration-200 hover:bg-blue-500 hover:-translate-y-px hover:shadow-[0_6px_20px_rgba(59,130,246,0.4)]"
          >
            🔌 Connect with GoHighLevel
          </a>
        )}
      </div>
    </div>
  );
}

export default async function HomePage({
  searchParams,
}: {
  searchParams: Promise<{ [key: string]: string | string[] | undefined }>;
}) {
  const { key } = await searchParams;
  const adminKey = process.env.ADMIN_DASHBOARD_KEY;
  const isAdmin = !!adminKey && key === adminKey;

  if (!isAdmin) {
    let isConnected = false;
    try {
      if (process.env.DATABASE_URL) {
        const count = await prisma.locationProvider.count();
        isConnected = count > 0;
      }
    } catch (err) {
      console.error("Failed to check connection status:", err);
    }
    return <PublicLanding isConnected={isConnected} />;
  }

  // Read basic config from environment variables (safe server-side check)
  const isGhlConfigured = !!(
    process.env.GHL_CLIENT_ID && process.env.GHL_CLIENT_SECRET
  );
  const isSsoConfigured = !!process.env.GHL_SSO_KEY;
  const isDbConfigured = !!process.env.DATABASE_URL;
  const isEncryptionConfigured = !!process.env.ENCRYPTION_KEY;

  // Retrieve connected sub-account locations, transactions, and webhook logs from the database
  let connectedLocations: Array<import("@prisma/client").LocationProvider> = [];
  let transactions: Array<import("@prisma/client").Transaction> = [];
  let webhookLogs: Array<import("@prisma/client").WebhookLog> = [];

  try {
    if (isDbConfigured) {
      connectedLocations = await prisma.locationProvider.findMany({
        orderBy: { createdAt: "desc" },
      });
      transactions = await prisma.transaction.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      });
      webhookLogs = await prisma.webhookLog.findMany({
        orderBy: { createdAt: "desc" },
        take: 50,
      });
    }
  } catch (err) {
    console.error("Failed to fetch dashboard data:", err);
  }

  // Serialize objects so they can be safely passed to Client Components (avoid Date/Decimal issues)
  const serializedLocations = connectedLocations.map((loc) => ({
    id: loc.id,
    locationId: loc.locationId,
    sslczStoreId: loc.sslczStoreId,
    sslczStorePasswordEnc: loc.sslczStorePasswordEnc,
    sslczEnvironment: loc.sslczEnvironment,
    testPublishableKey: loc.testPublishableKey,
    livePublishableKey: loc.livePublishableKey,
    createdAt: loc.createdAt.toISOString(),
  }));

  const serializedTransactions = transactions.map((tx) => ({
    id: tx.id,
    locationId: tx.locationId,
    tranId: tx.tranId,
    valId: tx.valId,
    ghlOrderId: tx.ghlOrderId,
    ghlTransactionId: tx.ghlTransactionId,
    amount: tx.amount.toString(),
    currency: tx.currency,
    status: tx.status,
    cardType: tx.cardType,
    bankTranId: tx.bankTranId,
    rawGatewayPayload: tx.rawGatewayPayload,
    createdAt: tx.createdAt.toISOString(),
  }));

  const serializedWebhookLogs = webhookLogs.map((log) => ({
    id: log.id,
    source: log.source,
    locationId: log.locationId,
    tranId: log.tranId,
    payload: log.payload,
    processed: log.processed,
    error: log.error,
    createdAt: log.createdAt.toISOString(),
  }));

  return (
    <div className="min-h-screen bg-zinc-950 text-slate-100 px-8 py-16 flex flex-col items-center font-sans">
      <div className="w-full max-w-6xl bg-white/4 backdrop-blur-xl border border-white/8 rounded-3xl p-12 shadow-[0_20px_40px_rgba(0,0,0,0.4)]">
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
          <img
            src="/logo.png"
            alt="SSLPay Logo"
            className="h-12 rounded-xl object-contain bg-white/3 border border-white/8 p-1"
          />
        </header>

        <DashboardTabs
          isDbConfigured={isDbConfigured}
          isGhlConfigured={isGhlConfigured}
          isSsoConfigured={isSsoConfigured}
          isEncryptionConfigured={isEncryptionConfigured}
          connectedLocations={serializedLocations}
          transactions={serializedTransactions}
          webhookLogs={serializedWebhookLogs}
        />
      </div>
    </div>
  );
}
