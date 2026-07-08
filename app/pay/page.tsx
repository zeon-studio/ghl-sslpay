"use client";

import dynamic from "next/dynamic";
import Image from "next/image";
import React, { useCallback, useEffect, useRef, useState } from "react";
import "./pay.css";

const IS_DEBUG =
  typeof window !== "undefined" &&
  new URLSearchParams(window.location.search).has("debug");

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

type UnknownRecord = Record<string, unknown>;

function toNumber(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) return value;
  if (typeof value === "string" && value.trim() !== "") {
    const n = Number(value);
    return Number.isFinite(n) ? n : null;
  }
  return null;
}

function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" ? (value as UnknownRecord) : null;
}

function extractPaymentInitiateProps(
  rawData: unknown,
): PaymentInitiateProps | null {
  const visited = new Set<unknown>();
  const queue: unknown[] = [rawData];

  while (queue.length > 0) {
    const current = queue.shift();
    if (!current || visited.has(current)) continue;
    visited.add(current);

    if (typeof current === "string") {
      const text = current.trim();
      if (text.startsWith("{") || text.startsWith("[")) {
        try {
          queue.push(JSON.parse(text));
        } catch {
          // Ignore non-JSON strings.
        }
      }
      continue;
    }

    const node = asRecord(current);
    if (!node) continue;

    const nodeType = typeof node.type === "string" ? node.type : null;
    const isInitiateNode =
      nodeType === "payment_initiate_props" ||
      node.event === "payment_initiate_props" ||
      node.name === "payment_initiate_props";

    const candidate = isInitiateNode
      ? asRecord(node.content) || asRecord(node.payload) || node
      : node;

    if (candidate) {
      const amountRaw = candidate.amount ?? candidate.totalAmount;
      const amount = toNumber(amountRaw);
      const publishableKey =
        typeof candidate.publishableKey === "string"
          ? candidate.publishableKey
          : typeof candidate.publicKey === "string"
            ? candidate.publicKey
            : undefined;

      // payment_initiate_props can arrive in wrapped payloads; accept any shape that has amount + publishable key.
      if (amount !== null && (publishableKey || isInitiateNode)) {
        const customer =
          asRecord(candidate.customer) || asRecord(candidate.contact);
        const currency =
          typeof candidate.currency === "string" &&
          candidate.currency.trim() !== ""
            ? candidate.currency
            : "BDT";

        return {
          amount,
          currency,
          orderId:
            typeof candidate.orderId === "string"
              ? candidate.orderId
              : typeof candidate.ghlOrderId === "string"
                ? candidate.ghlOrderId
                : undefined,
          transactionId:
            typeof candidate.transactionId === "string"
              ? candidate.transactionId
              : typeof candidate.ghlTransactionId === "string"
                ? candidate.ghlTransactionId
                : undefined,
          customer: {
            name:
              typeof customer?.name === "string" ? customer.name : undefined,
            email:
              typeof customer?.email === "string" ? customer.email : undefined,
            phone:
              typeof customer?.phone === "string"
                ? customer.phone
                : typeof customer?.mobile === "string"
                  ? customer.mobile
                  : undefined,
          },
          publishableKey,
        };
      }

      if (isInitiateNode && asRecord(node.content)) {
        queue.push(node.content);
      }
    }

    if (node.content) queue.push(node.content);
    if (node.payload) queue.push(node.payload);
    if (node.data) queue.push(node.data);
    if (node.message) queue.push(node.message);
    if (node.detail) queue.push(node.detail);
  }

  return null;
}

function postBridgeResponse(event: MessageEvent, data: unknown): boolean {
  const node = asRecord(data);
  if (!node || typeof node.type !== "string") return false;

  const isTargetUrlRequest =
    node.type === "GET_WINDOW_TARGET_URL" ||
    node.type === "GET_WINDOW_CLICK_TARGET_URL";

  if (!isTargetUrlRequest || !event.source) return false;

  const responseType =
    node.type === "GET_WINDOW_TARGET_URL"
      ? "WINDOW_TARGET_URL"
      : "WINDOW_CLICK_TARGET_URL";

  const content =
    node.type === "GET_WINDOW_CLICK_TARGET_URL"
      ? {
          url: window.location.href,
          chainId:
            asRecord(node.content) &&
            typeof asRecord(node.content)?.chainId === "number"
              ? asRecord(node.content)?.chainId
              : undefined,
        }
      : window.location.href;

  const responsePayload = {
    posdMessageId:
      typeof node.posdMessageId === "string" ? node.posdMessageId : undefined,
    posdHash: typeof node.posdHash === "string" ? node.posdHash : undefined,
    from: typeof node.to === "string" ? node.to : undefined,
    to: typeof node.from === "string" ? node.from : undefined,
    multiTo: Array.isArray(node.multiTo) ? node.multiTo : [],
    type: responseType,
    content,
    dynamicAppId:
      typeof node.dynamicAppId === "string" ? node.dynamicAppId : undefined,
  };

  event.source.postMessage(responsePayload, {
    targetOrigin: event.origin || "*",
  });

  return true;
}

function postGhlMessage(target: Window, payload: Record<string, unknown>) {
  target.postMessage(JSON.stringify(payload), "*");
}

const IS_DEV = process.env.NODE_ENV !== "production";

function CheckoutPageComponent() {
  const [statusText, setStatusText] = useState(() => {
    const p = new URLSearchParams(window.location.search);
    const hasReturn =
      p.has("orderId") ||
      p.has("ghlOrderId") ||
      p.has("transactionId") ||
      p.has("ghlTransactionId");
    return hasReturn
      ? "Verifying your payment status..."
      : "Initializing secure payment...";
  });
  const [error, setError] = useState<string | null>(() => {
    const p = new URLSearchParams(window.location.search);
    const isReturn =
      p.has("orderId") ||
      p.has("ghlOrderId") ||
      p.has("transactionId") ||
      p.has("ghlTransactionId");
    const isDevQuery =
      p.has("debug") ||
      p.has("dev") ||
      p.get("publishableKey")?.startsWith("test_");

    if (IS_DEV || isDevQuery) return null;
    // If not returning from gateway and not inside an iframe, set error immediately
    if (!isReturn && window.parent === window) {
      return "This payment page must be loaded inside the GoHighLevel checkout iframe.";
    }
    return null;
  });
  const [polling, setPolling] = useState(() => {
    const p = new URLSearchParams(window.location.search);
    return (
      p.has("orderId") ||
      p.has("ghlOrderId") ||
      p.has("transactionId") ||
      p.has("ghlTransactionId")
    );
  });
  const [completed, setCompleted] = useState(false);
  // Determine dev mode: no parent frame, in dev or dev query, and not a return URL
  const [devMode, setDevMode] = useState(() => {
    const p = new URLSearchParams(window.location.search);
    const isReturn =
      p.has("orderId") ||
      p.has("ghlOrderId") ||
      p.has("transactionId") ||
      p.has("ghlTransactionId");
    const isDevQuery = p.has("debug") || p.has("dev");
    if (isReturn) return false;
    return IS_DEV || isDevQuery;
  });
  const [devForm, setDevForm] = useState(() => {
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
  const initTimeoutRef = useRef<NodeJS.Timeout | null>(null);
  // Captures the actual GHL funnel checkout page URL.
  // document.referrer is set by the browser to the embedding page when an iframe loads,
  // so this gives us the exact funnel URL (e.g. northendmedia.com/hair-products-sales).
  const ghlPageUrlRef = useRef<string | null>(
    typeof document !== "undefined" && document.referrer ? document.referrer : null,
  );
  const [debugLog, setDebugLog] = useState<string[]>([]);
  const [gatewayUrl, setGatewayUrl] = useState<string | null>(null);
  const [paymentProps, setPaymentProps] = useState<PaymentInitiateProps | null>(null);

  // Declare startPolling before useEffect so it can be referenced inside
  const startPolling = useCallback(
    (orderId: string | null, transactionId: string | null) => {
      const query = new URLSearchParams();
      if (orderId) query.append("orderId", orderId);
      if (transactionId) query.append("transactionId", transactionId);

      const poll = async () => {
        try {
          const response = await fetch(
            `/api/payments/status?${query.toString()}`,
          );

          // Stop polling if transaction not found — prevents infinite 404 loop
          if (response.status === 404) {
            if (pollingIntervalRef.current)
              clearInterval(pollingIntervalRef.current);
            setPolling(false);
            setError(
              "Transaction not found. It may have expired or the ID is invalid.",
            );
            return;
          }

          if (!response.ok) return;

          const data = await response.json();

          if (data.status === "VALID") {
            if (pollingIntervalRef.current)
              clearInterval(pollingIntervalRef.current);
            setPolling(false);
            setCompleted(true);
            setStatusText("Payment verified successfully! ✅");

            // Broadcast to parent AND top — GHL may be listening at either frame level
            const successMsg = {
              type: "custom_element_success_response",
              chargeId: data.valId || data.tranId,
            };
            postGhlMessage(window.parent, successMsg);
            if (window.top && window.top !== window.parent) {
              try { postGhlMessage(window.top, successMsg); } catch { /* cross-origin */ }
            }
          } else if (data.status === "FAILED") {
            if (pollingIntervalRef.current)
              clearInterval(pollingIntervalRef.current);
            setPolling(false);
            setError("Payment transaction was declined or failed.");

            const errorMsg = {
              type: "custom_element_error_response",
              error: "Payment declined by provider",
            };
            postGhlMessage(window.parent, errorMsg);
            if (window.top && window.top !== window.parent) {
              try { postGhlMessage(window.top, errorMsg); } catch { /* cross-origin */ }
            }
          } else if (data.status === "CANCELLED") {
            if (pollingIntervalRef.current)
              clearInterval(pollingIntervalRef.current);
            setPolling(false);
            setError("Payment transaction was cancelled.");

            const closeMsg = { type: "custom_element_close_response" };
            postGhlMessage(window.parent, closeMsg);
            if (window.top && window.top !== window.parent) {
              try { postGhlMessage(window.top, closeMsg); } catch { /* cross-origin */ }
            }
          }
        } catch (err) {
          console.error("Error polling transaction status:", err);
        }
      };

      poll();
      pollingIntervalRef.current = setInterval(poll, 2500);
    },
    [],
  );

  // Declare createPaymentSession before useEffect so it can be referenced inside
  const createPaymentSession = useCallback(
    async (props: PaymentInitiateProps) => {
      try {
        setPaymentProps(props);
        // KEY INSIGHT for Popup Flow:
        // SSLCommerz redirects the popup window after payment. We want the popup
        // to return to OUR OWN /pay URL so the popup page runs our React component,
        // detects `window.opener` (the iframe), polls status, posts the completion event
        // to the iframe, and closes itself.
        const ghlCheckoutUrl = window.location.origin + "/pay";
        console.log("[SSLPay] Using ghlCheckoutUrl (popup return):", ghlCheckoutUrl);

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

        // Open SSLCommerz in a popup window so the iframe stays alive.
        // SSLCommerz has iframe-busting JS — if we navigate the iframe to SSLCommerz,
        // it breaks to the top level and the iframe is destroyed. A popup keeps the
        // iframe alive so it can send custom_element_success_response when done.
        const popup = window.open(
          session.gatewayPageUrl,
          "sslpay_checkout",
          "width=900,height=700,scrollbars=yes,resizable=yes",
        );

        if (popup) {
          setStatusText("SSLCommerz opened in a new window. Complete payment there, then return here.");
          // Monitor popup close in case user closes it without paying
          const popupWatcher = setInterval(() => {
            if (popup.closed) {
              clearInterval(popupWatcher);
              if (!completed) {
                setStatusText("Payment window closed. If you completed the payment, please wait...");
              }
            }
          }, 1000);
        } else {
          // Popup blocked — fall back to button UI
          console.warn("Popup blocked. Falling back to checkout button.");
          setGatewayUrl(session.gatewayPageUrl);
          setStatusText("Popup was blocked. Click the button below to proceed to payment.");
        }
      } catch (err: unknown) {
        const msg =
          err instanceof Error
            ? err.message
            : "Unable to initiate payment with SSLCommerz.";
        console.error("Payment session creation error:", err);
        setError(msg);

        postGhlMessage(window.parent, {
          type: "custom_element_error_response",
          error: msg,
        });
      }
    },
    [completed],
  );

  useEffect(() => {
    const urlParams = new URLSearchParams(window.location.search);
    const orderId = urlParams.get("orderId") || urlParams.get("ghlOrderId");
    const transactionId =
      urlParams.get("transactionId") || urlParams.get("ghlTransactionId");

    // Log referrer so we can confirm it's captured during iframe embed
    console.log("[SSLPay] document.referrer:", document.referrer);
    console.log("[SSLPay] ghlPageUrlRef.current:", ghlPageUrlRef.current);

    // --- POPUP RETURN CASE ---
    // When SSLCommerz completes, it redirects back to our /pay?orderId=...&transactionId=...
    // This page loads in the popup (not the iframe). We detect this via window.opener.
    if ((orderId || transactionId) && window.opener) {
      console.log("[SSLPay] Popup return detected. Polling then notifying iframe...");
      const q = new URLSearchParams();
      if (orderId) q.set("orderId", orderId);
      if (transactionId) q.set("transactionId", transactionId);

      const pollPopup = async () => {
        try {
          const res = await fetch(`/api/payments/status?${q.toString()}`);
          if (!res.ok) return;
          const data = await res.json();
          if (data.status === "VALID" || data.status === "FAILED" || data.status === "CANCELLED") {
            console.log("[SSLPay] Popup: payment status resolved:", data.status);
            // Notify the parent iframe (window.opener) so it can fire success to GHL
            try {
              window.opener.postMessage(
                JSON.stringify({ type: "sslpay_payment_complete", status: data.status, valId: data.valId, tranId: data.tranId }),
                "*",
              );
            } catch (e) {
              console.warn("[SSLPay] Could not message opener:", e);
            }
            setTimeout(() => window.close(), 1500);
          }
        } catch (err) {
          console.error("[SSLPay] Popup poll error:", err);
        }
      };

      pollPopup();
      const popupPollInterval = setInterval(pollPopup, 2000);
      setTimeout(() => clearInterval(popupPollInterval), 120000); // 2 min timeout
      return;
    }

    // --- STANDARD IFRAME RETURN (fallback polling — no opener) ---
    // If returning from payment gateway inside the iframe (no popup), start polling directly.
    if (orderId || transactionId) {
      startPolling(orderId, transactionId);
      return;
    }

    // Standard GHL iframe handshake
    const handleGhlMessage = async (event: MessageEvent) => {
      const data = event.data;
      if (!data) return;

      // Log all incoming messages for debugging
      const logEntry = `[${new Date().toISOString()}] origin=${event.origin} type=${JSON.stringify(data?.type)} data=${JSON.stringify(data).slice(0, 300)}`;
      console.log("[SSLPay] postMessage received:", logEntry);
      setDebugLog((prev) => [logEntry, ...prev].slice(0, 20));

      // Capture the GHL funnel page URL from CHAIN_ACTIVATION so we can use it
      // as the redirect URL after SSLCommerz processes the payment.
      const msgData = asRecord(data) || (() => { try { return asRecord(JSON.parse(String(data))); } catch { return null; } })();
      
      // Handle completion message from the payment popup window
      if (msgData?.type === "sslpay_payment_complete") {
        console.log("[SSLPay] Received sslpay_payment_complete from popup:", msgData);
        const status = typeof msgData.status === "string" ? msgData.status : "";
        const valId = typeof msgData.valId === "string" ? msgData.valId : "";
        const tranId = typeof msgData.tranId === "string" ? msgData.tranId : "";
        
        if (status === "VALID") {
          setCompleted(true);
          setStatusText("Payment verified successfully! ✅");
          const successMsg = {
            type: "custom_element_success_response",
            chargeId: valId || tranId,
          };
          postGhlMessage(window.parent, successMsg);
          if (window.top && window.top !== window.parent) {
            try { postGhlMessage(window.top, successMsg); } catch { /* cross-origin */ }
          }
        } else {
          setError(`Payment failed or cancelled (Status: ${status})`);
          setStatusText(`Payment failed/cancelled.`);
        }
        return;
      }

      if (msgData?.type === "CHAIN_ACTIVATION" && !ghlPageUrlRef.current) {
        // CHAIN_ACTIVATION always comes from the embedding page (the GHL funnel).
        // event.origin is the funnel page's origin.
        // We also try headerInfo.src which GHL sometimes puts the iframe's embedding URL in.
        const headerInfo = asRecord(asRecord(msgData?.content)?.headerInfo);
        const headerSrc = typeof headerInfo?.src === "string" ? headerInfo.src : null;
        const chainContent = asRecord(msgData?.content);
        const chainSrc = typeof chainContent?.src === "string" ? chainContent.src : null;

        // Prefer any src that is NOT our own tunnel URL (i.e. not the /pay iframe URL)
        const ownOrigin = window.location.origin;
        const candidateUrl = [chainSrc, headerSrc].find(
          (u) => u && !u.startsWith(ownOrigin)
        );

        if (candidateUrl) {
          ghlPageUrlRef.current = candidateUrl;
          console.log("[SSLPay] Captured funnel URL from CHAIN_ACTIVATION src:", candidateUrl);
        } else if (event.origin && event.origin !== ownOrigin) {
          // Fallback: use the event origin (we get the domain but not the full path)
          ghlPageUrlRef.current = event.origin + "/";
          console.log("[SSLPay] Captured funnel origin from CHAIN_ACTIVATION event.origin:", event.origin);
        }
      }

      if (postBridgeResponse(event, data)) {
        const responseLog = `[${new Date().toISOString()}] Responded to frame bridge request ${JSON.stringify(data?.type)}`;
        console.log("[SSLPay]", responseLog);
        setDebugLog((prev) => [responseLog, ...prev].slice(0, 20));
      }

      const resolvedProps = extractPaymentInitiateProps(data);
      if (resolvedProps) {
        if (initTimeoutRef.current) {
          clearTimeout(initTimeoutRef.current);
          initTimeoutRef.current = null;
        }

        const props = resolvedProps;
        paymentPropsRef.current = props;

        // --- ALREADY-PAID GUARD ---
        // SSLCommerz breaks out of iframes and runs at top level. After payment,
        // the success redirect goes back to the GHL funnel page. GHL reloads the
        // iframe and sends payment_initiate_props AGAIN with the same orderId/transactionId.
        // Check our DB first: if a VALID transaction already exists, fire the success
        // message immediately instead of creating a redundant new payment session.
        if (props.orderId || props.transactionId) {
          const q = new URLSearchParams();
          if (props.orderId) q.set("orderId", props.orderId);
          if (props.transactionId) q.set("transactionId", props.transactionId);
          try {
            const statusRes = await fetch(`/api/payments/status?${q.toString()}`);
            if (statusRes.ok) {
              const statusData = await statusRes.json();
              if (statusData.status === "VALID") {
                console.log("[SSLPay] Payment already VALID — firing success immediately, skipping new session.");
                setCompleted(true);
                setStatusText("Payment verified successfully! ✅");
                const successMsg = {
                  type: "custom_element_success_response",
                  chargeId: statusData.valId || statusData.tranId,
                };
                postGhlMessage(window.parent, successMsg);
                if (window.top && window.top !== window.parent) {
                  try { postGhlMessage(window.top, successMsg); } catch { /* cross-origin */ }
                }
                return; // skip creating a new payment session
              }
            }
          } catch (statusErr) {
            console.warn("[SSLPay] Could not pre-check payment status:", statusErr);
          }
        }
        // --- END ALREADY-PAID GUARD ---

        setStatusText("Preparing payment session...");
        await createPaymentSession(props);
      }
    };

    window.addEventListener("message", handleGhlMessage);

    const readySent = window.parent !== window;
    let readyInterval: NodeJS.Timeout | null = null;
    if (readySent) {
      const sendReady = () => {
        if (paymentPropsRef.current) {
          if (readyInterval) clearInterval(readyInterval);
          return;
        }

        const payload = { type: "custom_provider_ready", loaded: true };

        // Post message to immediate parent
        postGhlMessage(window.parent, payload);

        // Post message to top-level window (in case of nested frames inside GHL pages)
        if (window.top && window.top !== window.parent) {
          postGhlMessage(window.top, payload);
        }

        const logMsg = `[${new Date().toISOString()}] Dispatched custom_provider_ready to GHL`;
        console.log("[SSLPay]", logMsg);
        if (IS_DEBUG) {
          setTimeout(() => {
            setDebugLog((prev) => [logMsg, ...prev].slice(0, 20));
          }, 0);
        }
      };

      sendReady();
      readyInterval = setInterval(sendReady, 1000);

      // Fail fast with actionable context instead of spinner when GHL never sends payment props.
      initTimeoutRef.current = setTimeout(() => {
        if (paymentPropsRef.current || polling || completed || error) return;

        const timeoutMsg =
          "GHL did not send payment initiation data. Check funnel Order Form payment settings, product payment mode, and that this location has an active custom provider connection.";
        setError(timeoutMsg);
        setStatusText("Waiting for checkout configuration...");

        postGhlMessage(window.parent, {
          type: "custom_element_error_response",
          error: timeoutMsg,
        });
      }, 15000);
    }

    return () => {
      window.removeEventListener("message", handleGhlMessage);
      if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
      if (readyInterval) clearInterval(readyInterval);
      if (initTimeoutRef.current) clearTimeout(initTimeoutRef.current);
    };
  }, [startPolling, createPaymentSession, polling, completed, error]);

  const handleDevSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setDevMode(false);

    // Generate mock IDs so callback redirect has valid values to poll
    const mockOrderId =
      "mock_order_" + Math.random().toString(36).substring(2, 9);
    const mockTransId =
      "mock_trans_" + Math.random().toString(36).substring(2, 9);

    await createPaymentSession({
      amount: parseFloat(devForm.amount),
      currency: devForm.currency,
      publishableKey: devForm.publishableKey,
      orderId: mockOrderId,
      transactionId: mockTransId,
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
          <p
            className="checkout-subtitle"
            style={{ color: "#facc15", marginBottom: "1.5rem" }}
          >
            🛠 Dev Mode — Simulate a payment
          </p>
          <form
            onSubmit={handleDevSubmit}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: "0.75rem",
              textAlign: "left",
            }}
          >
            <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
              Publishable Key (testPublishableKey from DB)
              <input
                type="text"
                value={devForm.publishableKey}
                onChange={(e) =>
                  setDevForm((p) => ({ ...p, publishableKey: e.target.value }))
                }
                placeholder="test_pub_..."
                required
                style={{
                  display: "block",
                  width: "100%",
                  marginTop: "0.25rem",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "8px",
                  border: "1px solid #334155",
                  background: "#0f172a",
                  color: "#e2e8f0",
                  fontSize: "0.8rem",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <div
              style={{
                display: "grid",
                gridTemplateColumns: "1fr 1fr",
                gap: "0.5rem",
              }}
            >
              <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                Amount
                <input
                  type="number"
                  value={devForm.amount}
                  onChange={(e) =>
                    setDevForm((p) => ({ ...p, amount: e.target.value }))
                  }
                  required
                  style={{
                    display: "block",
                    width: "100%",
                    marginTop: "0.25rem",
                    padding: "0.5rem 0.75rem",
                    borderRadius: "8px",
                    border: "1px solid #334155",
                    background: "#0f172a",
                    color: "#e2e8f0",
                    fontSize: "0.8rem",
                    boxSizing: "border-box",
                  }}
                />
              </label>
              <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
                Currency
                <input
                  type="text"
                  value={devForm.currency}
                  onChange={(e) =>
                    setDevForm((p) => ({ ...p, currency: e.target.value }))
                  }
                  required
                  style={{
                    display: "block",
                    width: "100%",
                    marginTop: "0.25rem",
                    padding: "0.5rem 0.75rem",
                    borderRadius: "8px",
                    border: "1px solid #334155",
                    background: "#0f172a",
                    color: "#e2e8f0",
                    fontSize: "0.8rem",
                    boxSizing: "border-box",
                  }}
                />
              </label>
            </div>
            <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
              Customer Name
              <input
                type="text"
                value={devForm.customerName}
                onChange={(e) =>
                  setDevForm((p) => ({ ...p, customerName: e.target.value }))
                }
                style={{
                  display: "block",
                  width: "100%",
                  marginTop: "0.25rem",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "8px",
                  border: "1px solid #334155",
                  background: "#0f172a",
                  color: "#e2e8f0",
                  fontSize: "0.8rem",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
              Customer Email
              <input
                type="email"
                value={devForm.customerEmail}
                onChange={(e) =>
                  setDevForm((p) => ({ ...p, customerEmail: e.target.value }))
                }
                style={{
                  display: "block",
                  width: "100%",
                  marginTop: "0.25rem",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "8px",
                  border: "1px solid #334155",
                  background: "#0f172a",
                  color: "#e2e8f0",
                  fontSize: "0.8rem",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <label style={{ fontSize: "0.75rem", color: "#94a3b8" }}>
              Customer Phone
              <input
                type="text"
                value={devForm.customerPhone}
                onChange={(e) =>
                  setDevForm((p) => ({ ...p, customerPhone: e.target.value }))
                }
                style={{
                  display: "block",
                  width: "100%",
                  marginTop: "0.25rem",
                  padding: "0.5rem 0.75rem",
                  borderRadius: "8px",
                  border: "1px solid #334155",
                  background: "#0f172a",
                  color: "#e2e8f0",
                  fontSize: "0.8rem",
                  boxSizing: "border-box",
                }}
              />
            </label>
            <button
              type="submit"
              style={{
                marginTop: "0.5rem",
                padding: "0.75rem",
                borderRadius: "10px",
                background: "linear-gradient(135deg, #6366f1, #8b5cf6)",
                color: "#fff",
                fontWeight: 700,
                fontSize: "0.95rem",
                border: "none",
                cursor: "pointer",
              }}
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
            {gatewayUrl ? (
              <div style={{ textAlign: "center", margin: "1.5rem 0" }}>
                <a
                  href={gatewayUrl}
                  target="_self"
                  style={{
                    display: "inline-flex",
                    alignItems: "center",
                    justifyContent: "center",
                    background: "linear-gradient(135deg, #0284c7, #0369a1)",
                    color: "#ffffff",
                    textDecoration: "none",
                    fontWeight: 700,
                    fontSize: "0.95rem",
                    padding: "0.75rem 1.5rem",
                    borderRadius: "8px",
                    boxShadow: "0 4px 12px rgba(2, 132, 199, 0.3)",
                    transition: "all 0.2s ease-in-out",
                    border: "none",
                    cursor: "pointer",
                  }}
                >
                  💳 Proceed to Pay {paymentProps ? `${paymentProps.currency.toUpperCase()} ${paymentProps.amount}` : ""}
                </a>
              </div>
            ) : (
              (polling || !completed) && (
                <div className="progress-bar-container">
                  <div className="progress-bar-fill"></div>
                </div>
              )
            )}
            <div className="secure-badge">
              <svg
                className="secure-icon"
                xmlns="http://www.w3.org/2000/svg"
                viewBox="0 0 24 24"
                fill="currentColor"
              >
                <path
                  fillRule="evenodd"
                  d="M12 1.5a5.25 5.25 0 00-5.25 5.25v3a3 3 0 00-3 3v6.75a3 3 0 003 3h10.5a3 3 0 003-3v-6.75a3 3 0 00-3-3v-3c0-2.9-2.35-5.25-5.25-5.25zm3.75 8.25v-3a3.75 3.75 0 10-7.5 0v3h7.5z"
                  clipRule="evenodd"
                />
              </svg>
              <span>PCI-DSS Level 1 Secure</span>
            </div>
          </>
        )}
      </div>

      {/* Debug overlay — visible only when ?debug is in URL */}
      {IS_DEBUG && (
        <div
          style={{
            position: "fixed",
            bottom: 0,
            left: 0,
            right: 0,
            background: "rgba(0,0,0,0.92)",
            color: "#86efac",
            fontFamily: "monospace",
            fontSize: "11px",
            padding: "0.5rem",
            maxHeight: "40vh",
            overflowY: "auto",
            zIndex: 9999,
            borderTop: "1px solid #166534",
          }}
        >
          <div
            style={{
              color: "#fbbf24",
              fontWeight: 700,
              marginBottom: "0.25rem",
            }}
          >
            🛠 SSLPay Debug Log
          </div>
          {debugLog.length === 0 ? (
            <div style={{ color: "#6b7280" }}>Waiting for messages...</div>
          ) : (
            debugLog.map((msg, i) => (
              <div
                key={i}
                style={{ borderBottom: "1px solid #1f2937", padding: "2px 0" }}
              >
                {msg}
              </div>
            ))
          )}
        </div>
      )}
    </div>
  );
}

const CheckoutPage = dynamic(() => Promise.resolve(CheckoutPageComponent), {
  ssr: false,
});

export default CheckoutPage;
