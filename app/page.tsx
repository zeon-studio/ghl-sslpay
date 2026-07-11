import { prisma } from "@/lib/db/prisma";
import DashboardTabs from "./components/DashboardTabs";

export default async function HomePage() {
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
