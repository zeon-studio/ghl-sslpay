"use client";

import React, { useState, useEffect, useRef } from "react";

interface Transaction {
  id: number;
  tranId: string;
  valId: string | null;
  ghlOrderId: string | null;
  ghlTransactionId: string | null;
  amount: string;
  currency: string;
  status: string;
  cardType: string | null;
  bankTranId: string | null;
  createdAt: string;
}

interface ProviderSummary {
  sslczStoreId: string;
  sslczEnvironment: string;
  providerType: string;
}

export default function MerchantDashboardPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [debugInfo, setDebugInfo] = useState<string | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [locationName, setLocationName] = useState<string | null>(null);
  const [provider, setProvider] = useState<ProviderSummary | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const authStarted = useRef(false); // prevent double-call in React Strict Mode

  const doAuthenticate = async (token: string, source: string) => {
    try {
      const res = await fetch("/api/dashboard/data", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) {
        setDebugInfo(`source: ${source}\ntoken (first 40 chars): ${token.slice(0, 40)}...`);
        throw new Error(data.error || "Failed to authenticate");
      }
      setLocationId(data.locationId);
      setLocationName(data.locationName || null);
      setProvider(data.provider);
      setTransactions(data.transactions || []);
      setLoading(false);
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "SSO verification failed");
      setLoading(false);
    }
  };

  // Same SSO handshake as /settings — URL token first, then postMessage from
  // the parent GHL iframe. GHL tells us who the merchant is; we never trust a
  // client-supplied locationId, so each merchant only ever sees their own data.
  useEffect(() => {
    if (authStarted.current) return;
    authStarted.current = true;

    const p = new URLSearchParams(window.location.search);
    const urlToken = p.get("sso_token") || p.get("token");
    const urlLocationId = p.get("locationId");
    if (urlToken) {
      setTimeout(() => doAuthenticate(urlToken, `url param (query: ${window.location.search})`), 0);
      return;
    }
    if (urlLocationId && !urlToken) {
      // GHL sent a plain locationId in the URL, not an encrypted token —
      // record it for diagnostics; falls through to the postMessage attempt below.
      const query = window.location.search;
      setTimeout(() => setDebugInfo(`URL has locationId=${urlLocationId} but no sso_token/token param. Full query: ${query}`), 0);
    }

    if (window.parent === window) {
      setTimeout(() => {
        setError("This dashboard must be loaded inside the GoHighLevel dashboard.");
        setLoading(false);
      }, 0);
      return;
    }

    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (!data) return;
      if (data.message === "REQUEST_USER_DATA_RESPONSE" || typeof data === "string") {
        const token =
          typeof data === "string"
            ? data
            : (data.data?.ssoToken || data.data?.token || data.ssoToken || data.token || data.userData || data.payload);
        if (token) {
          window.removeEventListener("message", handleMessage);
          clearTimeout(timeoutId);
          const shape = typeof data === "string" ? "string" : Object.keys(data).join(", ");
          setTimeout(() => doAuthenticate(token, `postMessage (keys: ${shape})`), 0);
        }
      }
    };

    window.addEventListener("message", handleMessage);
    window.parent.postMessage({ message: "REQUEST_USER_DATA" }, "*");

    const retryId = setTimeout(() => window.parent.postMessage({ message: "REQUEST_USER_DATA" }, "*"), 2000);

    const timeoutId = setTimeout(() => {
      window.removeEventListener("message", handleMessage);
      setError("Authentication timeout. Please open this page via Payments → Integrations → SSLPay → Dashboard.");
      setLoading(false);
    }, 10000);

    return () => {
      window.removeEventListener("message", handleMessage);
      clearTimeout(retryId);
      clearTimeout(timeoutId);
    };
  }, []);

  const getStatusBadgeClass = (status: string) => {
    switch (status.toUpperCase()) {
      case "VALID":
      case "REFUNDED":
        return "bg-emerald-500/10 text-emerald-400 border border-emerald-500/25";
      case "FAILED":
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
      return new Date(isoString).toLocaleString("en-US", {
        month: "short",
        day: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        hour12: true,
      });
    } catch {
      return isoString;
    }
  };

  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-slate-100 px-4 py-8 font-sans">
        <div className="bg-white/4 backdrop-blur-xl border border-white/8 rounded-3xl p-12 max-w-lg w-full shadow-[0_25px_50px_-12px_rgba(0,0,0,0.5)] flex flex-col items-center justify-center py-16 text-center">
          <div className="w-12 h-12 border-4 border-white/8 border-l-indigo-500 rounded-full animate-spin mb-6" />
          <h2 className="text-xl font-semibold text-white mb-2">Authenticating with GoHighLevel...</h2>
        </div>
      </div>
    );
  }

  if (error) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-zinc-950 text-slate-100 px-4 py-8 font-sans">
        <div className="bg-white/4 backdrop-blur-xl border border-white/8 rounded-3xl p-12 max-w-xl w-full shadow-[0_25px_50px_-12px_rgba(0,0,0,0.5)] text-center">
          <h2 className="text-xl font-semibold text-white mb-4">Connection Error</h2>
          <p className="text-slate-400 text-sm">{error}</p>
          {debugInfo && (
            <pre className="mt-4 text-left text-xs text-slate-500 bg-black/30 rounded-lg p-3 overflow-x-auto whitespace-pre-wrap break-all">
              {debugInfo}
            </pre>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-slate-100 px-6 py-10 font-sans">
      <div className="max-w-5xl mx-auto bg-white/4 backdrop-blur-xl border border-white/8 rounded-3xl p-8 shadow-[0_20px_40px_rgba(0,0,0,0.4)]">
        <header className="flex justify-between items-center border-b border-white/8 pb-6 mb-6">
          <div>
            <h1 className="text-2xl font-extrabold text-sky-400 tracking-tight mb-1">
              {locationName || "Your Transactions"}
            </h1>
            <p className="text-slate-400 text-sm">
              {provider?.sslczStoreId} · {provider?.sslczEnvironment} · {provider?.providerType}
            </p>
          </div>
          <span className="text-xs text-slate-500 break-all">{locationId}</span>
        </header>

        {transactions.length === 0 ? (
          <p className="text-slate-500 text-sm py-12 text-center">No transactions yet.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-left text-slate-500 border-b border-white/8">
                  <th className="py-2 pr-4 font-medium">Transaction ID</th>
                  <th className="py-2 pr-4 font-medium">Amount</th>
                  <th className="py-2 pr-4 font-medium">Card Type</th>
                  <th className="py-2 pr-4 font-medium">Status</th>
                  <th className="py-2 pr-4 font-medium">Date</th>
                </tr>
              </thead>
              <tbody>
                {transactions.map((tx) => (
                  <tr key={tx.id} className="border-b border-white/5">
                    <td className="py-3 pr-4 font-mono text-xs text-slate-300">{tx.tranId}</td>
                    <td className="py-3 pr-4 text-slate-200">{tx.amount} {tx.currency}</td>
                    <td className="py-3 pr-4 text-slate-400">{tx.cardType ?? "—"}</td>
                    <td className="py-3 pr-4">
                      <span className={`px-2 py-1 rounded-md text-xs font-semibold ${getStatusBadgeClass(tx.status)}`}>
                        {tx.status}
                      </span>
                    </td>
                    <td className="py-3 pr-4 text-slate-500 text-xs">{formatDateTime(tx.createdAt)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </div>
  );
}
