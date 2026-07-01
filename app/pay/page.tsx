"use client";

import React, { useEffect, useState, useRef, useCallback } from "react";
import Image from "next/image";
import "./pay.css";

interface PaymentInitiateProps {
  amount: number;
  currency: string;
  orderId?: string;
  transactionId?: string;
  customer?: {
    name?: string;
    email?: string;
    phone?: string;
  };
  publishableKey?: string;
}

const IS_DEV = process.env.NODE_ENV !== "production";

export default function CheckoutPage() {
  const [statusText, setStatusText] = useState(() => {
    if (typeof window === "undefined") return "Initializing secure payment...";
    const p = new URLSearchParams(window.location.search);
    const hasReturn = p.has("orderId") || p.has("ghlOrderId") || p.has("transactionId") || p.has("ghlTransactionId");
    return hasReturn ? "Verifying your payment status..." : "Initializing secure payment...";
  });
  const [error, setError] = useState<string | null>(() => {
    if (typeof window === "undefined" || IS_DEV) return null;
    const p = new URLSearchParams(window.location.search);
    const isReturn = p.has("orderId") || p.has("ghlOrderId") || p.has("transactionId") || p.has("ghlTransactionId");
    // If not returning from gateway and not inside an iframe, set error immediately
    if (!isReturn && window.parent === window) {
      return "This payment page must be loaded inside the GoHighLevel checkout iframe.";
    }
    return null;
  });
  const [polling, setPolling] = useState(() => {
    if (typeof window === "undefined") return false;
    const p = new URLSearchParams(window.location.search);
    return p.has("orderId") || p.has("ghlOrderId") || p.has("transactionId") || p.has("ghlTransactionId");
  });
  const [completed, setCompleted] = useState(false);
  // Lazily determine dev mode: no parent frame, in dev, and not a return-from-gateway URL
  const [devMode, setDevMode] = useState(() => {
    if (typeof window === "undefined" || !IS_DEV) return false;
    const p = new URLSearchParams(window.location.search);
    const isReturn = p.has("orderId") || p.has("ghlOrderId") || p.has("transactionId") || p.has("ghlTransactionId");
    // Can't check window.parent !== window during SSR, but we can default true in dev if no return params
    return !isReturn;
  });
  const [devForm, setDevForm] = useState(() => {
    if (typeof window === "undefined") return {
      amount: "100",
      currency: "BDT",
      publishableKey: "",
      customerName: "Test Customer",
      customerEmail: "test@example.com",
      customerPhone: "01700000000",
    };
    const p = new URLSearchParams(window.location.search);
    return {
      amount: p.get("amount") || "100",
      currency: p.get("currency") || "BDT",
      publishableKey: p.get("publishableKey") || "",
      customerName: "Test Customer",
      customerEmail: "test@example.com",
      customerPhone: "01700000000",
    };
  });

  const paymentPropsRef = useRef<PaymentInitiateProps | null>(null);
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);

  // Declare startPolling before useEffect so it can be referenced inside
  const startPolling = useCallback((orderId: string | null, transactionId: string | null) => {
    const query = new URLSearchParams();
    if (orderId) query.append("orderId", orderId);
    if (transactionId) query.append("transactionId", transactionId);

    const poll = async () => {
      try {
        const response = await fetch(`/api/payments/status?${query.toString()}`);

        // Stop polling if transaction not found — prevents infinite 404 loop
        if (response.status === 404) {
          if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
          setPolling(false);
          setError("Transaction not found. It may have expired or the ID is invalid.");
          return;
        }

        if (!response.ok) return;

        const data = await response.json();

        if (data.status === "VALID") {
          if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
          setPolling(false);
          setCompleted(true);
          setStatusText("Payment verified successfully! ✅");

          window.parent.postMessage({
            type: "custom_element_success_response",
            chargeId: data.valId || data.tranId,
          }, "*");
        } else if (data.status === "FAILED") {
          if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
          setPolling(false);
          setError("Payment transaction was declined or failed.");

          window.parent.postMessage({
            type: "custom_element_error_response",
            error: "Payment declined by provider",
          }, "*");
        } else if (data.status === "CANCELLED") {
          if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
          setPolling(false);
          setError("Payment transaction was cancelled.");

          window.parent.postMessage({ type: "custom_element_close_response" }, "*");
        }
      } catch (err) {
        console.error("Error polling transaction status:", err);
      }
    };

    poll();
    pollingIntervalRef.current = setInterval(poll, 2500);
  }, []);

  // Declare createPaymentSession before useEffect so it can be referenced inside
  const createPaymentSession = useCallback(async (props: PaymentInitiateProps) => {
    try {
      const ghlCheckoutUrl = document.referrer || window.location.href;

      const response = await fetch("/api/payments/session", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          amount: props.amount,
          currency: props.currency,
          ghlOrderId: props.orderId,
          ghlTransactionId: props.transactionId,
          customer: props.customer,
          publishableKey: props.publishableKey,
          ghlCheckoutUrl,
        }),
      });

      if (!response.ok) {
        const errData = await response.json();
        throw new Error(errData.error || "Failed to create payment session");
      }

      const session = await response.json();

      if (!session.gatewayPageUrl) {
        throw new Error("Invalid payment gateway URL returned");
      }

      setStatusText("Redirecting to SSLCommerz...");

      if (window.top) {
        window.top.location.href = session.gatewayPageUrl;
      } else {
        window.location.href = session.gatewayPageUrl;
      }
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : "Unable to initiate payment with SSLCommerz.";
      console.error("Payment session creation error:", err);
      setError(msg);

      window.parent.postMessage({
        type: "custom_element_error_response",
        error: msg,
      }, "*");
    }
  }, []);

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const orderId = urlParams.get("orderId") || urlParams.get("ghlOrderId");
    const transactionId = urlParams.get("transactionId") || urlParams.get("ghlTransactionId");

    // If returning from payment gateway, poll for status (state already initialized lazily)
    if (orderId || transactionId) {
      startPolling(orderId, transactionId);
      return;
    }

    // Standard GHL iframe handshake
    const handleGhlMessage = async (event: MessageEvent) => {
      const data = event.data;
      if (!data) return;

      if (data.type === "payment_initiate_props") {
        const props = data as PaymentInitiateProps;
        paymentPropsRef.current = props;
        setStatusText("Preparing payment session...");
        await createPaymentSession(props);
      }
    };

    window.addEventListener("message", handleGhlMessage);

    if (window.parent !== window) {
      window.parent.postMessage({ type: "custom_provider_ready" }, "*");
    }
    // error and devMode are already lazily initialized — no setState needed here

    return () => {
      window.removeEventListener("message", handleGhlMessage);
      if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
    };
  }, [startPolling, createPaymentSession]);

  const handleDevSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDevMode(false);
    await createPaymentSession({
      amount: parseFloat(devForm.amount),
      currency: devForm.currency,
      publishableKey: devForm.publishableKey,
      customer: {
        name: devForm.customerName,
        email: devForm.customerEmail,
        phone: devForm.customerPhone,
      },
    });
  };

  if (devMode) {
    return (
      <div className="checkout-container">
        <div className="checkout-card" style={{ maxWidth: "420px" }}>
          <div className="pulsing-logo">
            <Image
              src="/logo.png"
              alt="SSLCommerz"
              width={64}
              height={64}
              className="checkout-logo-img"
            />
          </div>
          <h1 className="checkout-title">Test Harness</h1>
          <p className="checkout-subtitle" style={{ color: "#facc15", marginBottom: "1.5rem" }}>
            🛠 Dev Mode — Simulate a payment
          </p>
          <form onSubmit={handleDevSubmit} style={{ display: "flex", flexDirection: "column", gap: "0.75rem", textAlign: "left" }}>
            <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
              Publishable Key (testPublishableKey from DB)
              <input
                type="text"
                value={devForm.publishableKey}
                onChange={e => setDevForm(p => ({ ...p, publishableKey: e.target.value }))}
                placeholder="test_pub_..."
                required
                style={{ display: "block", width: "100%", marginTop: "0.25rem", padding: "0.5rem 0.75rem", borderRadius: "8px", border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", fontSize: "0.8rem", boxSizing: "border-box" }}
              />
            </label>
            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: "0.5rem" }}>
              <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                Amount
                <input
                  type="number"
                  value={devForm.amount}
                  onChange={e => setDevForm(p => ({ ...p, amount: e.target.value }))}
                  required
                  style={{ display: "block", width: "100%", marginTop: "0.25rem", padding: "0.5rem 0.75rem", borderRadius: "8px", border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", fontSize: "0.8rem", boxSizing: "border-box" }}
                />
              </label>
              <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                Currency
                <input
                  type="text"
                  value={devForm.currency}
                  onChange={e => setDevForm(p => ({ ...p, currency: e.target.value }))}
                  required
                  style={{ display: "block", width: "100%", marginTop: "0.25rem", padding: "0.5rem 0.75rem", borderRadius: "8px", border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", fontSize: "0.8rem", boxSizing: "border-box" }}
                />
              </label>
            </div>
            <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
              Customer Name
              <input
                type="text"
                value={devForm.customerName}
                onChange={e => setDevForm(p => ({ ...p, customerName: e.target.value }))}
                style={{ display: "block", width: "100%", marginTop: "0.25rem", padding: "0.5rem 0.75rem", borderRadius: "8px", border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", fontSize: "0.8rem", boxSizing: "border-box" }}
              />
            </label>
            <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
              Customer Email
              <input
                type="email"
                value={devForm.customerEmail}
                onChange={e => setDevForm(p => ({ ...p, customerEmail: e.target.value }))}
                style={{ display: "block", width: "100%", marginTop: "0.25rem", padding: "0.5rem 0.75rem", borderRadius: "8px", border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", fontSize: "0.8rem", boxSizing: "border-box" }}
              />
            </label>
            <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
              Customer Phone
              <input
                type="text"
                value={devForm.customerPhone}
                onChange={e => setDevForm(p => ({ ...p, customerPhone: e.target.value }))}
                style={{ display: "block", width: "100%", marginTop: "0.25rem", padding: "0.5rem 0.75rem", borderRadius: "8px", border: "1px solid #334155", background: "#0f172a", color: "#e2e8f0", fontSize: "0.8rem", boxSizing: "border-box" }}
              />
            </label>
            <button
              type="submit"
              style={{ marginTop: "0.5rem", padding: "0.75rem", borderRadius: "10px", background: "linear-gradient(135deg, #6366f1, #8b5cf6)", color: "#fff", fontWeight: 700, fontSize: "0.95rem", border: "none", cursor: "pointer" }}
            >
              🚀 Initiate Test Payment
            </button>
          </form>
        </div>
      </div>
    );
  }

  return (
    <div className="checkout-container">
      <div className="checkout-card">
        <div className="pulsing-logo">
          <Image
            src="/logo.png"
            alt="SSLCommerz"
            width={64}
            height={64}
            className="checkout-logo-img"
          />
        </div>

        <h1 className="checkout-title">SSLCommerz Checkout</h1>

        {error ? (
          <div className="checkout-error">
            <strong>Error:</strong> {error}
          </div>
        ) : (
          <>
            <p className="checkout-subtitle">{statusText}</p>
            {(polling || !completed) && (
              <div className="progress-bar-container">
                <div className="progress-bar-fill"></div>
              </div>
            )}
            <div className="secure-badge">
              <svg className="secure-icon" xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor">
                <path fillRule="evenodd" d="M12 1.5a5.25 5.25 0 00-5.25 5.25v3a3 3 0 00-3 3v6.75a3 3 0 003 3h10.5a3 3 0 003-3v-6.75a3 3 0 00-3-3v-3c0-2.9-2.35-5.25-5.25-5.25zm3.75 8.25v-3a3.75 3.75 0 10-7.5 0v3h7.5z" clipRule="evenodd" />
              </svg>
              <span>PCI-DSS Level 1 Secure</span>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
