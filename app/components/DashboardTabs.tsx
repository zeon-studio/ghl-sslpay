"use client";

import React, { useState } from "react";
import SyncProviderButton from "./SyncProviderButton";

interface SerializedLocation {
  id: number;
  locationId: string;
  sslczStoreId: string;
  sslczStorePasswordEnc: string;
  sslczEnvironment: string;
  testPublishableKey: string;
  livePublishableKey: string;
  createdAt: string;
}

interface SerializedTransaction {
  id: number;
  locationId: string;
  tranId: string;
  valId: string | null;
  ghlOrderId: string | null;
  ghlTransactionId: string | null;
  amount: string;
  currency: string;
  status: string;
  cardType: string | null;
  bankTranId: string | null;
  rawGatewayPayload: unknown;
  createdAt: string;
}

interface SerializedWebhookLog {
  id: number;
  source: string;
  locationId: string | null;
  tranId: string | null;
  payload: unknown;
  processed: boolean;
  error: string | null;
  createdAt: string;
}

interface DashboardTabsProps {
  isDbConfigured: boolean;
  isGhlConfigured: boolean;
  isSsoConfigured: boolean;
  isEncryptionConfigured: boolean;
  connectedLocations: SerializedLocation[];
  transactions: SerializedTransaction[];
  webhookLogs: SerializedWebhookLog[];
}

export default function DashboardTabs({
  isDbConfigured,
  isGhlConfigured,
  isSsoConfigured,
  isEncryptionConfigured,
  connectedLocations,
  transactions,
  webhookLogs,
}: DashboardTabsProps) {
  const [activeTab, setActiveTab] = useState<"overview" | "transactions" | "webhooks">("overview");
  const [txSearch, setTxSearch] = useState("");
  const [logSearch, setLogSearch] = useState("");
  const [expandedTxId, setExpandedTxId] = useState<number | null>(null);
  const [expandedLogId, setExpandedLogId] = useState<number | null>(null);

  // Status config objects
  const statusItems = [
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
  ];

  // Filter Transactions
  const filteredTransactions = transactions.filter((tx) => {
    const term = txSearch.toLowerCase();
    return (
      tx.tranId.toLowerCase().includes(term) ||
      (tx.ghlOrderId && tx.ghlOrderId.toLowerCase().includes(term)) ||
      (tx.valId && tx.valId.toLowerCase().includes(term)) ||
      tx.locationId.toLowerCase().includes(term) ||
      tx.status.toLowerCase().includes(term)
    );
  });

  // Filter Webhook Logs
  const filteredLogs = webhookLogs.filter((log) => {
    const term = logSearch.toLowerCase();
    return (
      log.source.toLowerCase().includes(term) ||
      (log.tranId && log.tranId.toLowerCase().includes(term)) ||
      (log.locationId && log.locationId.toLowerCase().includes(term)) ||
      (log.error && log.error.toLowerCase().includes(term))
    );
  });

  const getStatusBadgeClass = (status: string) => {
    switch (status.toUpperCase()) {
      case "VALID":
      case "VALIDATED":
      case "SUCCESS":
        return "bg-emerald-500/10 text-emerald-400 border border-emerald-500/25";
      case "FAILED":
      case "DECLINED":
      case "ERROR":
        return "bg-rose-500/10 text-rose-400 border border-rose-500/25";
      case "CANCELLED":
        return "bg-amber-500/10 text-amber-400 border border-amber-500/25";
      case "PENDING":
      default:
        return "bg-sky-500/10 text-sky-400 border border-sky-500/25";
    }
  };

  const formatDateTime = (isoString: string) => {
    try {
      const d = new Date(isoString);
      return d.toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        second: "2-digit",
        hour12: true,
      });
    } catch {
      return isoString;
    }
  };

  return (
    <div>
      {/* Navigation Tabs */}
      <div className="flex border-b border-white/8 mb-10 gap-2">
        <button
          onClick={() => setActiveTab("overview")}
          className={`px-5 py-3 font-semibold text-sm transition-all border-b-2 -mb-0.5 cursor-pointer bg-transparent outline-none ${
            activeTab === "overview"
              ? "border-sky-400 text-sky-400"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          🌐 Overview & Locations
        </button>
        <button
          onClick={() => setActiveTab("transactions")}
          className={`px-5 py-3 font-semibold text-sm transition-all border-b-2 -mb-0.5 cursor-pointer bg-transparent outline-none ${
            activeTab === "transactions"
              ? "border-sky-400 text-sky-400"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          💳 Transactions ({transactions.length})
        </button>
        <button
          onClick={() => setActiveTab("webhooks")}
          className={`px-5 py-3 font-semibold text-sm transition-all border-b-2 -mb-0.5 cursor-pointer bg-transparent outline-none ${
            activeTab === "webhooks"
              ? "border-sky-400 text-sky-400"
              : "border-transparent text-slate-400 hover:text-slate-200"
          }`}
        >
          📋 Webhook & API Logs ({webhookLogs.length})
        </button>
      </div>

      {/* OVERVIEW TAB */}
      {activeTab === "overview" && (
        <div>
          {/* Quick Actions */}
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
            {process.env.NODE_ENV !== "production" && (
              <a
                href="/settings?sso_token=test_sso_token"
                className="flex-1 min-w-50 flex items-center justify-center gap-3 bg-white/5 border border-white/10 px-6 py-4 rounded-xl text-white font-semibold no-underline transition-all duration-200 hover:bg-blue-500 hover:border-blue-500 hover:-translate-y-px"
              >
                ⚙️ Setup Settings Panel
              </a>
            )}
            <a
              href="/pay?amount=100&currency=BDT&transactionId=sandbox_test"
              className="flex-1 min-w-50 flex items-center justify-center gap-3 bg-white/5 border border-white/10 px-6 py-4 rounded-xl text-white font-semibold no-underline transition-all duration-200 hover:bg-blue-500 hover:border-blue-500 hover:-translate-y-px"
            >
              💳 Try Checkout Iframe
            </a>
          </div>

          {/* Integration Status Grid */}
          <section className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-6 mb-12">
            {statusItems.map(({ icon, label, ok, value, desc }) => (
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
                <p className="text-xs text-slate-500 mt-2 leading-relaxed">{desc}</p>
              </div>
            ))}
          </section>

          {/* Connected Locations */}
          <section className="bg-white/2 border border-white/4 rounded-2xl p-8">
            <h2 className="text-2xl font-bold text-white flex items-center gap-3 mt-0 mb-6">
              <span>🔌</span> Connected GoHighLevel Locations
            </h2>

            {connectedLocations.length === 0 ? (
              <p className="text-slate-400 m-0">
                No sub-account locations connected yet. Click &quot;Connect Platform&quot; above to authorize the integration.
              </p>
            ) : (
              <div className="flex flex-col gap-4">
                {connectedLocations.map((loc) => {
                  const hasSslCredentials = !!(loc.sslczStoreId && loc.sslczStorePasswordEnc);
                  return (
                    <div
                      key={loc.id}
                      className="bg-white/2 border border-white/6 rounded-xl p-5 flex flex-col gap-3"
                    >
                      <div className="flex justify-between items-center flex-wrap gap-2">
                        <div>
                          <span className="text-sm text-slate-500">Location ID:</span>
                          <code className="ml-2 text-sky-400 bg-sky-400/10 px-2 py-0.5 rounded text-xs break-all">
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

                      <div className="grid grid-cols-1 md:grid-cols-3 gap-3 text-sm text-slate-400">
                        <div>
                          <strong>Environment:</strong>{" "}
                          <span className="capitalize text-white">
                            {loc.sslczEnvironment || "sandbox"}
                          </span>
                        </div>
                        <div>
                          <strong>Test Key:</strong>{" "}
                          <code className="text-slate-200 text-xs break-all block md:inline mt-1 md:mt-0">
                            {loc.testPublishableKey || "N/A"}
                          </code>
                        </div>
                        <div>
                          <strong>Live Key:</strong>{" "}
                          <code className="text-slate-200 text-xs break-all block md:inline mt-1 md:mt-0">
                            {loc.livePublishableKey || "N/A"}
                          </code>
                        </div>
                      </div>

                      <div className="border-t border-white/5 pt-3">
                        <SyncProviderButton locationId={loc.locationId} />
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        </div>
      )}

      {/* TRANSACTIONS TAB */}
      {activeTab === "transactions" && (
        <div className="animate-fade-in">
          {/* Search bar */}
          <div className="mb-6 relative">
            <input
              type="text"
              placeholder="Search by Transaction ID, Order ID, Validation ID, or Status..."
              value={txSearch}
              onChange={(e) => setTxSearch(e.target.value)}
              className="w-full bg-slate-900/65 border border-white/8 rounded-xl px-4 py-3.5 pl-10 text-[0.95rem] text-white outline-none transition-all focus:border-indigo-500 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.2)] placeholder:text-slate-600"
            />
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">🔍</span>
          </div>

          {filteredTransactions.length === 0 ? (
            <div className="bg-white/2 border border-white/4 rounded-2xl p-8 text-center text-slate-400">
              No transactions match the filter criteria, or no transactions have been processed yet.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-white/8 bg-slate-900/20">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/8 text-xs font-semibold uppercase tracking-wider text-slate-400 bg-slate-950/40">
                    <th className="px-5 py-4">Transaction Details</th>
                    <th className="px-5 py-4">Location</th>
                    <th className="px-5 py-4 text-right">Amount</th>
                    <th className="px-5 py-4">Status</th>
                    <th className="px-5 py-4">Payment Method</th>
                    <th className="px-5 py-4">Date</th>
                    <th className="px-5 py-4 text-center">Payload</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm text-slate-300">
                  {filteredTransactions.map((tx) => (
                    <React.Fragment key={tx.id}>
                      <tr className="hover:bg-white/2 transition-colors">
                        <td className="px-5 py-4">
                          <div className="font-semibold text-white break-all">{tx.tranId}</div>
                          {tx.ghlOrderId && (
                            <div className="text-xs text-slate-500 mt-0.5">
                              GHL Order: <span className="text-slate-400">{tx.ghlOrderId}</span>
                            </div>
                          )}
                          {tx.valId && (
                            <div className="text-xs text-slate-500 mt-0.5">
                              Gateway ID: <span className="text-sky-400 font-mono text-xs">{tx.valId}</span>
                            </div>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <code className="text-xs text-indigo-400 bg-indigo-400/5 px-2 py-0.5 rounded break-all">
                            {tx.locationId}
                          </code>
                        </td>
                        <td className="px-5 py-4 text-right font-bold text-slate-100">
                          {tx.currency} {parseFloat(tx.amount).toFixed(2)}
                        </td>
                        <td className="px-5 py-4">
                          <span className={`text-xs font-semibold px-2.5 py-1 rounded-full ${getStatusBadgeClass(tx.status)}`}>
                            {tx.status}
                          </span>
                        </td>
                        <td className="px-5 py-4">
                          {tx.cardType ? (
                            <div className="flex flex-col">
                              <span className="text-slate-200">{tx.cardType}</span>
                              {tx.bankTranId && (
                                <span className="text-[10px] text-slate-500 font-mono mt-0.5">
                                  {tx.bankTranId}
                                </span>
                              )}
                            </div>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-xs text-slate-400">
                          {formatDateTime(tx.createdAt)}
                        </td>
                        <td className="px-5 py-4 text-center">
                          <button
                            onClick={() => setExpandedTxId(expandedTxId === tx.id ? null : tx.id)}
                            className="px-3 py-1 bg-white/5 hover:bg-indigo-600 border border-white/8 hover:border-indigo-500 text-xs text-slate-300 hover:text-white rounded-md transition-all cursor-pointer outline-none"
                          >
                            {expandedTxId === tx.id ? "Hide Details" : "View Details"}
                          </button>
                        </td>
                      </tr>

                      {/* Expandable JSON details */}
                      {expandedTxId === tx.id && (
                        <tr>
                          <td colSpan={7} className="px-6 py-4 bg-slate-950/60 border-t border-white/5">
                            <div className="text-xs font-semibold text-slate-400 mb-2">Raw Gateway Metadata & Logs</div>
                            <pre className="text-xs text-emerald-400 bg-slate-900 p-4 rounded-xl border border-white/5 overflow-x-auto max-h-80 select-all font-mono leading-relaxed">
                              {JSON.stringify(tx.rawGatewayPayload || {}, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}

      {/* WEBHOOKS TAB */}
      {activeTab === "webhooks" && (
        <div className="animate-fade-in">
          {/* Search bar */}
          <div className="mb-6 relative">
            <input
              type="text"
              placeholder="Search logs by Event Source, Transaction ID, Location ID, or Error details..."
              value={logSearch}
              onChange={(e) => setLogSearch(e.target.value)}
              className="w-full bg-slate-900/65 border border-white/8 rounded-xl px-4 py-3.5 pl-10 text-[0.95rem] text-white outline-none transition-all focus:border-indigo-500 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.2)] placeholder:text-slate-600"
            />
            <span className="absolute left-4 top-1/2 -translate-y-1/2 text-slate-500">🔍</span>
          </div>

          {filteredLogs.length === 0 ? (
            <div className="bg-white/2 border border-white/4 rounded-2xl p-8 text-center text-slate-400">
              No webhook logs match the filter criteria. Webhooks appear here in real-time as SSLCommerz posts transaction callbacks.
            </div>
          ) : (
            <div className="overflow-x-auto rounded-xl border border-white/8 bg-slate-900/20">
              <table className="w-full text-left border-collapse">
                <thead>
                  <tr className="border-b border-white/8 text-xs font-semibold uppercase tracking-wider text-slate-400 bg-slate-950/40">
                    <th className="px-5 py-4">Source Event</th>
                    <th className="px-5 py-4">Transaction ID</th>
                    <th className="px-5 py-4">Location</th>
                    <th className="px-5 py-4">Status</th>
                    <th className="px-5 py-4">Log / Error Details</th>
                    <th className="px-5 py-4">Timestamp</th>
                    <th className="px-5 py-4 text-center">Payload</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-white/5 text-sm text-slate-300">
                  {filteredLogs.map((log) => (
                    <React.Fragment key={log.id}>
                      <tr className="hover:bg-white/2 transition-colors">
                        <td className="px-5 py-4">
                          <code className="text-xs font-bold text-sky-400 bg-sky-400/5 px-2.5 py-1 rounded-md">
                            {log.source}
                          </code>
                        </td>
                        <td className="px-5 py-4 font-semibold text-slate-200">
                          {log.tranId ? (
                            <span className="break-all">{log.tranId}</span>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          {log.locationId ? (
                            <code className="text-xs text-indigo-400 bg-indigo-400/5 px-2 py-0.5 rounded break-all">
                              {log.locationId}
                            </code>
                          ) : (
                            <span className="text-slate-500">—</span>
                          )}
                        </td>
                        <td className="px-5 py-4">
                          <span
                            className={`text-xs font-semibold px-2 py-0.5 rounded-full ${
                              log.processed
                                ? "bg-emerald-500/10 text-emerald-400 border border-emerald-500/25"
                                : log.error
                                  ? "bg-rose-500/10 text-rose-400 border border-rose-500/25"
                                  : "bg-sky-500/10 text-sky-400 border border-sky-500/25"
                            }`}
                          >
                            {log.processed ? "Processed" : log.error ? "Failed" : "Received"}
                          </span>
                        </td>
                        <td className="px-5 py-4 max-w-50 truncate text-slate-400">
                          {log.error ? (
                            <span className="text-rose-400 font-semibold" title={log.error}>
                              ⚠️ {log.error}
                            </span>
                          ) : (
                            <span className="text-slate-500 italic">No errors logged</span>
                          )}
                        </td>
                        <td className="px-5 py-4 text-xs text-slate-400">
                          {formatDateTime(log.createdAt)}
                        </td>
                        <td className="px-5 py-4 text-center">
                          <button
                            onClick={() => setExpandedLogId(expandedLogId === log.id ? null : log.id)}
                            className="px-3 py-1 bg-white/5 hover:bg-indigo-600 border border-white/8 hover:border-indigo-500 text-xs text-slate-300 hover:text-white rounded-md transition-all cursor-pointer outline-none"
                          >
                            {expandedLogId === log.id ? "Hide Details" : "View Details"}
                          </button>
                        </td>
                      </tr>

                      {/* Expandable JSON details */}
                      {expandedLogId === log.id && (
                        <tr>
                          <td colSpan={7} className="px-6 py-4 bg-slate-950/60 border-t border-white/5">
                            <div className="text-xs font-semibold text-slate-400 mb-2">Raw HTTP Webhook Request Payload</div>
                            <pre className="text-xs text-indigo-400 bg-slate-900 p-4 rounded-xl border border-white/5 overflow-x-auto max-h-80 select-all font-mono leading-relaxed">
                              {JSON.stringify(log.payload || {}, null, 2)}
                            </pre>
                          </td>
                        </tr>
                      )}
                    </React.Fragment>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
