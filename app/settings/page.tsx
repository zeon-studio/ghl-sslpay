"use client";

import React, { useState, useEffect } from "react";
import "./settings.css";

interface SettingsState {
  sslczStoreId: string;
  sslczStorePassword: string;
  sslczEnvironment: "sandbox" | "live";
  providerType: "OneTime" | "Recurring" | "SaaSMode";
  hasPassword?: boolean;
}

export default function SettingsPage() {
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);
  // Lazily initialize ssoToken from URL to avoid setState inside useEffect
  const [ssoToken, setSsoToken] = useState<string | null>(() => {
    if (typeof window === "undefined") return null;
    const p = new URLSearchParams(window.location.search);
    return p.get("sso_token") || p.get("token") || null;
  });
  const [locationId, setLocationId] = useState<string | null>(null);
  const [authenticated, setAuthenticated] = useState(false);

  const [form, setForm] = useState<SettingsState>({
    sslczStoreId: "",
    sslczStorePassword: "",
    sslczEnvironment: "sandbox",
    providerType: "OneTime",
  });

  // Effect 1: If ssoToken is set (lazily from URL), authenticate via inline fetch chain.
  // setState calls are inside .then()/.catch() — NOT synchronous in the effect body.
  useEffect(() => {
    if (!ssoToken || authenticated) return;
    let cancelled = false;

    fetch("/api/auth/sso", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ token: ssoToken }),
    })
      .then((res) => {
        if (!res.ok) return res.json().then((e: { error?: string }) => { throw new Error(e.error || "Failed to authenticate"); });
        return res.json();
      })
      .then((data: { context?: { activeLocation?: { id?: string } }; settings?: { sslczStoreId?: string; sslczEnvironment?: "sandbox" | "live"; providerType?: "OneTime" | "Recurring" | "SaaSMode"; hasPassword?: boolean } }) => {
        if (cancelled) return;
        setLocationId(data.context?.activeLocation?.id ?? null);
        setAuthenticated(true);
        if (data.settings) {
          setForm((prev) => ({
            ...prev,
            sslczStoreId: data.settings?.sslczStoreId || "",
            sslczEnvironment: data.settings?.sslczEnvironment || "sandbox",
            providerType: data.settings?.providerType || "OneTime",
            hasPassword: data.settings?.hasPassword,
          }));
        }
        setLoading(false);
      })
      .catch((err: unknown) => {
        if (cancelled) return;
        setError(err instanceof Error ? err.message : "SSO verification failed");
        setLoading(false);
      });

    return () => { cancelled = true; };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ssoToken]);

  // Effect 2: For GHL iframe — request user data from parent window
  useEffect(() => {
    // Skip if already authenticated via URL token
    if (ssoToken) return;

    const requestGHLUserData = () => {
      if (window.parent !== window) {
        window.parent.postMessage({ message: "REQUEST_USER_DATA" }, "*");
      } else {
        setError("This settings page must be loaded inside the GoHighLevel dashboard.");
        setLoading(false);
      }
    };

    const handleMessage = (event: MessageEvent) => {
      const data = event.data;
      if (data && (data.message === "REQUEST_USER_DATA_RESPONSE" || typeof data === "string")) {
        const token = typeof data === "string" ? data : (data.token || data.userData);
        if (token) {
          setSsoToken(token);
          window.removeEventListener("message", handleMessage);
        }
      }
    };

    window.addEventListener("message", handleMessage);
    requestGHLUserData();

    const timeout = setTimeout(() => {
      if (loading) {
        setError("Authentication timeout. Ensure this page is running inside a GHL Custom Menu link.");
        setLoading(false);
      }
    }, 6000);

    return () => {
      window.removeEventListener("message", handleMessage);
      clearTimeout(timeout);
    };
  // eslint-disable-next-line react-hooks/exhaustive-deps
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

  if (loading) {
    return (
      <div className="container">
        <div className="card auth-state">
          <div className="spinner"></div>
          <h2 style={{ margin: "0 0 0.5rem 0", fontSize: "1.25rem", color: "#ffffff" }}>
            Authenticating with GoHighLevel...
          </h2>
          <p style={{ margin: 0, color: "#94a3b8", fontSize: "0.9rem" }}>
            Please wait while we establish a secure session.
          </p>
        </div>
      </div>
    );
  }

  if (error && !authenticated) {
    return (
      <div className="container">
        <div className="card auth-state">
          <div
            style={{
              width: "64px",
              height: "64px",
              background: "rgba(239, 68, 68, 0.1)",
              border: "1px solid rgba(239, 68, 68, 0.3)",
              color: "#ef4444",
              borderRadius: "50%",
              display: "flex",
              alignItems: "center",
              justifyContent: "center",
              margin: "0 auto 1.5rem auto",
            }}
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth="2.5"
              stroke="currentColor"
              style={{ width: "32px", height: "32px" }}
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                d="M12 9v3.75m9-.75a9 9 0 11-18 0 9 9 0 0118 0zm-9 3.75h.008v.008H12v-.008z"
              />
            </svg>
          </div>
          <h2 style={{ margin: "0 0 1rem 0", fontSize: "1.25rem", color: "#ffffff" }}>
            Connection Error
          </h2>
          <p style={{ margin: 0, color: "#94a3b8", fontSize: "0.9rem" }}>{error}</p>
        </div>
      </div>
    );
  }

  return (
    <div className="container">
      <div className="card">
        {/* Header */}
        <div className="logo-container">
          <div className="logo-title">
            <h1>SSLCommerz Gateway</h1>
            <p>GoHighLevel Payment Middleware Settings</p>
          </div>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="SSLCommerz Logo"
            className="logo-img"
            onError={(e) => {
              e.currentTarget.src =
                "https://sandbox.sslcommerz.com/gwprocess/images/logo.png";
            }}
          />
        </div>

        {error && (
          <div className="error-message">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth="2"
              stroke="currentColor"
              style={{ width: "20px", height: "20px", flexShrink: 0 }}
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

        {success && (
          <div className="success-message">
            <svg
              xmlns="http://www.w3.org/2000/svg"
              fill="none"
              viewBox="0 0 24 24"
              strokeWidth="2"
              stroke="currentColor"
              style={{ width: "20px", height: "20px", flexShrink: 0 }}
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
          <div className="form-group" style={{ marginBottom: "1.25rem" }}>
            <label style={{ fontSize: "0.8rem", color: "#475569", fontWeight: "normal" }}>
              Active Location:{" "}
              <strong style={{ color: "#94a3b8" }}>{locationId || "Unknown"}</strong>
            </label>
          </div>

          {/* Store ID */}
          <div className="form-group">
            <label htmlFor="sslczStoreId">SSLCommerz Store ID</label>
            <input
              type="text"
              id="sslczStoreId"
              className="form-control"
              placeholder="e.g. testbox123"
              value={form.sslczStoreId}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, sslczStoreId: e.target.value }))
              }
              required
            />
          </div>

          {/* Store Password */}
          <div className="form-group">
            <label htmlFor="sslczStorePassword">
              SSLCommerz Store Password{" "}
              {form.hasPassword && (
                <span style={{ color: "#10b981", fontSize: "0.8rem" }}>
                  (Already Saved)
                </span>
              )}
            </label>
            <input
              type="password"
              id="sslczStorePassword"
              className="form-control"
              placeholder={
                form.hasPassword ? "••••••••••••••••" : "Enter your store password"
              }
              value={form.sslczStorePassword}
              onChange={(e) =>
                setForm((prev) => ({ ...prev, sslczStorePassword: e.target.value }))
              }
              required={!form.hasPassword}
            />
          </div>

          {/* Environment Toggle */}
          <div className="form-group">
            <label>Gateway Environment</label>
            <div className="radio-group">
              <div
                role="button"
                tabIndex={0}
                className={`radio-btn ${form.sslczEnvironment === "sandbox" ? "active" : ""}`}
                onClick={() =>
                  setForm((prev) => ({ ...prev, sslczEnvironment: "sandbox" }))
                }
                onKeyDown={(e) => e.key === "Enter" && setForm((prev) => ({ ...prev, sslczEnvironment: "sandbox" }))}
              >
                🧪 Sandbox
              </div>
              <div
                role="button"
                tabIndex={0}
                className={`radio-btn ${form.sslczEnvironment === "live" ? "active" : ""}`}
                onClick={() =>
                  setForm((prev) => ({ ...prev, sslczEnvironment: "live" }))
                }
                onKeyDown={(e) => e.key === "Enter" && setForm((prev) => ({ ...prev, sslczEnvironment: "live" }))}
              >
                🚀 Live Production
              </div>
            </div>
          </div>

          {/* Provider Type */}
          <div className="form-group">
            <label>Provider Capability</label>
            <div className="radio-group-three">
              {(["OneTime", "Recurring", "SaaSMode"] as const).map((type) => (
                <div
                  key={type}
                  role="button"
                  tabIndex={0}
                  className={`radio-btn ${form.providerType === type ? "active" : ""}`}
                  onClick={() => setForm((prev) => ({ ...prev, providerType: type }))}
                  onKeyDown={(e) =>
                    e.key === "Enter" &&
                    setForm((prev) => ({ ...prev, providerType: type }))
                  }
                >
                  {type === "OneTime" && "One-Time"}
                  {type === "Recurring" && "Recurring"}
                  {type === "SaaSMode" && "SaaS Mode"}
                </div>
              ))}
            </div>
          </div>

          {/* Tokenization Warning */}
          {form.providerType !== "OneTime" && (
            <div className="alert">
              <svg
                xmlns="http://www.w3.org/2000/svg"
                fill="none"
                viewBox="0 0 24 24"
                strokeWidth="2"
                stroke="currentColor"
                className="alert-svg"
              >
                <path
                  strokeLinecap="round"
                  strokeLinejoin="round"
                  d="M12 9v3.75m-9.303 3.376c-.866 1.5.217 3.374 1.948 3.374h14.71c1.73 0 2.813-1.874 1.948-3.374L13.949 3.378c-.866-1.5-3.032-1.5-3.898 0L2.697 16.126zM12 15.75h.007v.008H12v-.008z"
                />
              </svg>
              <div>
                <strong>Tokenization Required:</strong> SSLCommerz does not support
                off-session subscription charges by default. You must contact SSLCommerz
                support to obtain explicit approval for card tokenization before enabling
                recurring/SaaS billing.
              </div>
            </div>
          )}

          <button type="submit" className="submit-btn" disabled={submitting}>
            {submitting ? "Saving & Connecting..." : "Save Settings & Connect Provider"}
          </button>
        </form>
      </div>
    </div>
  );
}
