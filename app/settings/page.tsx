"use client";

import React, { useState, useEffect, useRef } from "react";

interface SettingsState {
  sslczStoreId: string;
  sslczStorePassword: string;
  sslczEnvironment: "sandbox" | "live";
  providerType: "OneTime" | "Recurring" | "SaaSMode";
  hasPassword?: boolean;
}

interface AgencyLocation {
  id: string;
  name?: string;
  city?: string;
  state?: string;
}

interface Transaction {
  id: number;
  tranId: string;
  valId: string | null;
  amount: string;
  currency: string;
  status: string;
  cardType: string | null;
  createdAt: string;
}

function getStatusBadgeClass(status: string) {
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
}

function formatDateTime(isoString: string) {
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
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [ssoToken, setSsoToken] = useState<string | null>(null);
  const [locationId, setLocationId] = useState<string | null>(null);
  const [agencyLocations, setAgencyLocations] = useState<AgencyLocation[]>([]);
  const [agencyLocationError, setAgencyLocationError] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);
  const [locationName, setLocationName] = useState<string | null>(null);
  const [transactions, setTransactions] = useState<Transaction[]>([]);
  const [activeTab, setActiveTab] = useState<"settings" | "transactions">("settings");
  const authStarted = useRef(false); // prevent double-call in React Strict Mode

  const [form, setForm] = useState<SettingsState>({
    sslczStoreId: "",
    sslczStorePassword: "",
    sslczEnvironment: "sandbox",
    providerType: "OneTime",
  });

  const doAuthenticate = async (token: string) => {
    setTimeout(() => setSsoToken(token), 0);
    try {
      const res = await fetch("/api/auth/sso", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ token }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Failed to authenticate");
      if (data.requiresLocation) {
        setAgencyLocations(
          Array.isArray(data.agencyLocations) ? data.agencyLocations : [],
        );
        setAgencyLocationError(data.agencyLocationError || null);
        setError(
          data.error ||
            "Open this settings page from a GoHighLevel sub-account/location.",
        );
        setLoading(false);
        return;
      }
      setLocationId(data.context?.activeLocation ?? null);
      setAuthenticated(true);
      if (data.settings) {
        setForm((prev) => ({
          ...prev,
          sslczStoreId: data.settings.sslczStoreId || "",
          sslczEnvironment: data.settings.sslczEnvironment || "sandbox",
          providerType: data.settings.providerType || "OneTime",
          hasPassword: data.settings.hasPassword,
        }));
      }
      setLoading(false);

      // Best-effort — show this location's transactions below the settings
      // form so merchants don't need a separate menu item configured in GHL.
      try {
        const dashRes = await fetch("/api/dashboard/data", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ token }),
        });
        const dashData = await dashRes.json();
        if (dashRes.ok) {
          setLocationName(dashData.locationName || null);
          setTransactions(dashData.transactions || []);
        }
      } catch {
        // Non-fatal — settings still work even if transactions fail to load.
      }
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "SSO verification failed");
      setLoading(false);
    }
  };

  // Single unified auth effect — runs once on client mount
  useEffect(() => {
    if (authStarted.current) return; // Strict Mode guard
    authStarted.current = true;

    // 1. Check URL for sso_token first
    const p = new URLSearchParams(window.location.search);
    const urlToken = p.get("sso_token") || p.get("token");
    if (urlToken) {
      setTimeout(() => doAuthenticate(urlToken), 0);
      return;
    }

    // 2. No URL token — must be in GHL iframe, request via postMessage
    if (window.parent === window) {
      setTimeout(() => {
        setError("This settings page must be loaded inside the GoHighLevel dashboard.");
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
          setTimeout(() => doAuthenticate(token), 0);
        }
      }
    };

    window.addEventListener("message", handleMessage);
    window.parent.postMessage({ message: "REQUEST_USER_DATA" }, "*");

    // Retry once after 2s
    const retryId = setTimeout(() => window.parent.postMessage({ message: "REQUEST_USER_DATA" }, "*"), 2000);

    // Give up after 10s
    const timeoutId = setTimeout(() => {
      window.removeEventListener("message", handleMessage);
      setError("Authentication timeout. Please open this page via Payments → Integrations → SSLPay → Manage.");
      setLoading(false);
    }, 10000);

    return () => {
      window.removeEventListener("message", handleMessage);
      clearTimeout(retryId);
      clearTimeout(timeoutId);
    };
  }, []);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError(null);
    setSuccess(null);
    setSubmitting(true);

    if (!form.sslczStoreId) {
      setError("SSLCommerz Store ID is required.");
      setSubmitting(false);
      return;
    }

    if (!form.sslczStorePassword && !form.hasPassword) {
      setError("SSLCommerz Store Password is required for initial setup.");
      setSubmitting(false);
      return;
    }

    try {
      const res = await fetch("/api/settings", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          token: ssoToken,
          sslczStoreId: form.sslczStoreId,
          sslczStorePassword: form.sslczStorePassword || undefined,
          sslczEnvironment: form.sslczEnvironment,
          providerType: form.providerType,
        }),
      });

      if (!res.ok) {
        const err = await res.json();
        throw new Error(err.error || "Failed to save settings");
      }

      setSuccess("Store settings saved and provider connected to GoHighLevel successfully!");
      setForm((prev) => ({ ...prev, sslczStorePassword: "", hasPassword: true }));
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "An unexpected error occurred while saving.";
      setError(msg);
    } finally {
      setSubmitting(false);
    }
  };

  // Loading state
  if (loading) {
    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 px-4 py-8 box-border font-['Plus_Jakarta_Sans',sans-serif]">
        <div className="bg-slate-800/45 backdrop-blur-xl border border-white/8 rounded-3xl p-12 max-w-lg w-full shadow-[0_25px_50px_-12px_rgba(0,0,0,0.5)] animate-slide-up flex flex-col items-center justify-center py-16 text-center">
          <div className="w-12 h-12 border-4 border-white/8 border-l-indigo-500 rounded-full animate-spin mb-6" />
          <h2 className="text-xl font-semibold text-white mb-2">
            Authenticating with GoHighLevel...
          </h2>
          <p className="text-slate-400 text-sm">
            Please wait while we establish a secure session.
          </p>
        </div>
      </div>
    );
  }

  // Error state (not authenticated)
  if (error && !authenticated) {
    const hasAgencyLocations = agencyLocations.length > 0;

    return (
      <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 px-4 py-8 font-['Plus_Jakarta_Sans',sans-serif]">
        <div className="bg-slate-800/45 backdrop-blur-xl border border-white/8 rounded-3xl p-12 max-w-xl w-full shadow-[0_25px_50px_-12px_rgba(0,0,0,0.5)] animate-slide-up flex flex-col items-center justify-center py-16 text-center">
          <div className="w-16 h-16 bg-red-500/10 border border-red-500/30 text-red-500 rounded-full flex items-center justify-center mb-6 mx-auto">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth="2.5"
              stroke="currentColor"
              className="w-8 h-8"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
              />
            </svg>
          </div>
          <h2 className="text-xl font-semibold text-white mb-4">
            {hasAgencyLocations ? "Open a Sub-Account" : "Connection Error"}
          </h2>
          <p className="text-slate-400 text-sm">{error}</p>
          {agencyLocationError && (
            <p className="text-yellow-300 text-xs mt-4">{agencyLocationError}</p>
          )}
          {hasAgencyLocations && (
            <div className="mt-8 w-full text-left">
              <p className="text-xs uppercase tracking-wide text-slate-500 mb-3">
                Locations found under this agency
              </p>
              <div className="space-y-2 max-h-72 overflow-y-auto pr-1">
                {agencyLocations.map((location) => (
                  <div
                    key={location.id}
                    className="border border-white/8 bg-slate-900/55 rounded-xl px-4 py-3"
                  >
                    <div className="text-sm font-semibold text-slate-200">
                      {location.name || "Unnamed location"}
                    </div>
                    <div className="text-xs text-slate-500 mt-1 break-all">
                      {location.id}
                    </div>
                    {(location.city || location.state) && (
                      <div className="text-xs text-slate-400 mt-1">
                        {[location.city, location.state].filter(Boolean).join(", ")}
                      </div>
                    )}
                  </div>
                ))}
              </div>
              <p className="text-xs text-slate-500 mt-4">
                Switch into one of these sub-accounts, then open Payments &gt;
                Integrations &gt; SSLPay &gt; Manage to configure SSLCommerz.
              </p>
            </div>
          )}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen flex items-center justify-center bg-slate-950 text-slate-100 px-4 py-8 font-['Plus_Jakarta_Sans',sans-serif]">
      <div className="bg-slate-800/45 backdrop-blur-xl border border-white/8 rounded-3xl p-12 max-w-3xl w-full shadow-[0_25px_50px_-12px_rgba(0,0,0,0.5)] animate-slide-up">

        {/* Header */}
        <div className="flex items-center justify-between mb-6 border-b border-white/6 pb-6">
          <div className="flex flex-col">
            <h1 className="text-[1.75rem] font-bold m-0 text-sky-400">
              {locationName || "SSLCommerz Gateway"}
            </h1>
            <p className="text-sm text-slate-400 mt-0.5">
              GoHighLevel Payment Middleware Settings
            </p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="SSLPay Logo"
            className="w-14 h-14 rounded-[14px] shadow-[0_4px_12px_rgba(0,0,0,0.3)] object-contain bg-white/3 border border-white/8"
          />
        </div>

        {/* Tabs */}
        <div className="flex gap-2 mb-8">
          {(
            [
              { key: "settings", label: "⚙️ Settings" },
              { key: "transactions", label: "💳 Transactions" },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              onClick={() => setActiveTab(tab.key)}
              className={`px-4 py-2 rounded-lg text-sm font-semibold transition-all cursor-pointer ${
                activeTab === tab.key
                  ? "bg-indigo-500/15 border border-indigo-500 text-indigo-200"
                  : "border border-white/8 text-slate-400 hover:border-white/20 hover:text-slate-300"
              }`}
            >
              {tab.label}
            </button>
          ))}
        </div>

        {activeTab === "settings" && (
        <>
        {/* Error banner */}
        {error && (
          <div className="bg-red-500/8 border border-red-500/20 text-red-300 px-4 py-3.5 rounded-xl text-sm mb-6 flex items-center gap-2">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth="2"
              stroke="currentColor"
              className="w-5 h-5 shrink-0"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
              />
            </svg>
            <span>{error}</span>
          </div>
        )}

        {/* Success banner */}
        {success && (
          <div className="bg-emerald-500/8 border border-emerald-500/20 text-emerald-300 px-4 py-3.5 rounded-xl text-sm mb-6 flex items-center gap-2">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth="2"
              stroke="currentColor"
              className="w-5 h-5 shrink-0"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M9 12.75L11.25 15 15 9.75M21 12a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
            <span>{success}</span>
          </div>
        )}

        <form onSubmit={handleSubmit}>
          {/* Location badge */}
          <div className="mb-5 flex flex-col">
            <label className="text-xs text-slate-500 font-normal">
              Active Location:{" "}
              <strong className="text-slate-400">{locationId || "Unknown"}</strong>
            </label>
          </div>

          {/* Store ID */}
          <div className="mb-7 flex flex-col">
            <label htmlFor="sslczStoreId" className="text-sm font-semibold text-slate-300 mb-2.5">
              SSLCommerz Store ID
            </label>
            <input
              type="text"
              id="sslczStoreId"
              className="bg-slate-900/65 border border-white/8 rounded-xl px-4 py-3.5 text-[0.95rem] text-white outline-none transition-all w-full focus:border-indigo-500 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.2)] focus:bg-slate-900/80 placeholder:text-slate-600"
              placeholder="e.g. testbox123"
              value={form.sslczStoreId}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, sslczStoreId: e.target.value }))
              }
              required
            />
          </div>

          {/* Store Password */}
          <div className="mb-7 flex flex-col">
            <label htmlFor="sslczStorePassword" className="text-sm font-semibold text-slate-300 mb-2.5">
              SSLCommerz Store Password{" "}
              {form.hasPassword && (
                <span className="text-emerald-400 text-xs">(Already Saved)</span>
              )}
            </label>
            <input
              type="password"
              id="sslczStorePassword"
              className="bg-slate-900/65 border border-white/8 rounded-xl px-4 py-3.5 text-[0.95rem] text-white outline-none transition-all w-full focus:border-indigo-500 focus:shadow-[0_0_0_3px_rgba(99,102,241,0.2)] focus:bg-slate-900/80 placeholder:text-slate-600"
              placeholder={form.hasPassword ? "••••••••••••••••" : "Enter your store password"}
              value={form.sslczStorePassword}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, sslczStorePassword: e.target.value }))
              }
              required={!form.hasPassword}
            />
          </div>

          {/* Environment Toggle */}
          <div className="mb-7 flex flex-col">
            <label className="text-sm font-semibold text-slate-300 mb-2.5">Gateway Environment</label>
            <div className="grid grid-cols-2 gap-4">
              {(["sandbox", "live"] as const).map((env) => (
                <div
                  key={env}
                  role="button"
                  tabIndex={0}
                  className={`bg-slate-900/45 border rounded-xl py-3.5 text-center cursor-pointer font-semibold text-sm transition-all select-none ${
                    form.sslczEnvironment === env
                      ? "bg-indigo-500/12 border-indigo-500 text-indigo-200 shadow-[0_0_0_3px_rgba(99,102,241,0.1)]"
                      : "border-white/8 text-slate-400 hover:border-white/20 hover:bg-white/3 hover:text-slate-300"
                  }`}
                  onClick={() => setForm((prev) => ({ ...prev, sslczEnvironment: env }))}
                  onKeyDown={(e) =>
                    e.key === "Enter" && setForm((prev) => ({ ...prev, sslczEnvironment: env }))
                  }
                >
                  {env === "sandbox" ? "🧪 Sandbox" : "🚀 Live Production"}
                </div>
              ))}
            </div>
          </div>

          {/* Provider Type */}
          <div className="mb-7 flex flex-col">
            <label className="text-sm font-semibold text-slate-300 mb-1">Additional Capability</label>
            <p className="text-xs text-slate-500 mb-2.5">
              One-time payments always work. Pick an option below to also enable:
            </p>
            <div className="grid grid-cols-3 gap-3">
              {(["OneTime", "Recurring", "SaaSMode"] as const).map((type) => (
                <div
                  key={type}
                  role="button"
                  tabIndex={0}
                  className={`bg-slate-900/45 border rounded-xl py-3.5 text-center cursor-pointer font-semibold text-[0.9rem] transition-all select-none ${
                    form.providerType === type
                      ? "bg-indigo-500/12 border-indigo-500 text-indigo-200 shadow-[0_0_0_3px_rgba(99,102,241,0.1)]"
                      : "border-white/8 text-slate-400 hover:border-white/20 hover:bg-white/3 hover:text-slate-300"
                  }`}
                  onClick={() => setForm((prev) => ({ ...prev, providerType: type }))}
                  onKeyDown={(e) =>
                    e.key === "Enter" &&
                    setForm((prev) => ({ ...prev, providerType: type }))
                  }
                >
                  {type === "OneTime" && "None"}
                  {type === "Recurring" && "+ Recurring"}
                  {type === "SaaSMode" && "+ SaaS Mode"}
                </div>
              ))}
            </div>
          </div>

          {/* Recurring mode — explain GHL Manual Invoice approach */}
          {form.providerType === "Recurring" && (
            <div className="bg-sky-500/6 border border-sky-500/18 text-sky-300 px-5 py-4 rounded-2xl text-sm leading-relaxed mt-6 flex gap-3 items-start">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor" className="w-5 h-5 shrink-0 text-sky-400 mt-0.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M11.25 11.25l.041-.02a.75.75 0 011.063.852l-.708 2.836a.75.75 0 001.063.853l.041-.021M21 12a9 9 0 11-18 0 9 9 0 0118 0zm-9-3.75h.008v.008H12V8.25z" />
              </svg>
              <div>
                <strong className="text-sky-200">Recurring via GHL Manual Invoice:</strong>
                <span className="ml-1">For each billing cycle, GHL sends an invoice email to the customer with a payment link. The customer clicks the link and pays through SSLCommerz — no card tokenization or off-session charges required. One-time payments keep working as normal alongside this.</span>
              </div>
            </div>
          )}

          {/* SaaS Mode — tokenization still required */}
          {form.providerType === "SaaSMode" && (
            <div className="bg-yellow-500/6 border border-yellow-500/18 text-yellow-300 px-5 py-4 rounded-2xl text-sm leading-relaxed mt-6 flex gap-3 items-start">
              <svg xmlns="http://www.w3.org/2000/svg" fill="none" viewBox="0 0 24 24" strokeWidth="2" stroke="currentColor" className="w-5 h-5 shrink-0 text-yellow-500 mt-0.5">
                <path strokeLinecap="round" strokeLinejoin="round" d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z" />
              </svg>
              <div>
                <strong>Tokenization Required:</strong> SaaS Mode requires off-session card charges. You must contact SSLCommerz Bangladesh support to obtain explicit approval for card tokenization before enabling this mode.
              </div>
            </div>
          )}


          <button
            type="submit"
            disabled={submitting}
            className="w-full mt-6 bg-indigo-600 text-white border-none rounded-xl px-8 py-4 text-base font-semibold cursor-pointer transition-all shadow-[0_4px_14px_rgba(79,70,229,0.35)] hover:not-disabled:-translate-y-px hover:not-disabled:bg-indigo-500 hover:not-disabled:shadow-[0_6px_20px_rgba(79,70,229,0.45)] active:not-disabled:translate-y-0 disabled:bg-white/4 disabled:border disabled:border-white/5 disabled:text-slate-500 disabled:cursor-not-allowed disabled:shadow-none disabled:transform-none"
          >
            {submitting ? "Saving & Connecting..." : "Save Settings & Connect Provider"}
          </button>
        </form>
        </>
        )}

        {/* Transactions — shown on the same page so merchants don't need a
            separate Custom Menu Link configured in GHL just to see these. */}
        {activeTab === "transactions" && (
        <div>
          <h2 className="text-lg font-semibold text-white mb-4">Your Transactions</h2>
          {transactions.length === 0 ? (
            <p className="text-slate-500 text-sm py-6 text-center">No transactions yet.</p>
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
        )}
      </div>
    </div>
  );
}
