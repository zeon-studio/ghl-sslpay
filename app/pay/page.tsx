"use client";

import React, { useEffect, useState, useRef } from "react";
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
  // Other potential fields
}

export default function CheckoutPage() {
  const [statusText, setStatusText] = useState("Initializing secure payment...");
  const [error, setError] = useState<string | null>(null);
  const [polling, setPolling] = useState(false);
  const [completed, setCompleted] = useState(false);
  
  const paymentPropsRef = useRef<PaymentInitiateProps | null>(null);
  const pollingIntervalRef = useRef<NodeJS.Timeout | null>(null);

  useEffect(() => {
    // 1. Check if we have order details in query parameters on load (which means we reloaded after payment return)
    const urlParams = new URLSearchParams(window.location.search);
    const orderId = urlParams.get("orderId") || urlParams.get("ghlOrderId");
    const transactionId = urlParams.get("transactionId") || urlParams.get("ghlTransactionId");

    if (orderId || transactionId) {
      // Start polling for payment verification status since the user returned
      setStatusText("Verifying your payment status...");
      setPolling(true);
      startPolling(orderId, transactionId);
      return;
    }

    // 2. Otherwise, perform the standard GHL iframe handshake
    const handleGhlMessage = async (event: MessageEvent) => {
      const data = event.data;
      if (!data) return;

      // Handle payment initiation props sent by GHL parent
      if (data.type === "payment_initiate_props") {
        const props = data as PaymentInitiateProps;
        paymentPropsRef.current = props;
        
        setStatusText("Preparing payment session...");
        await createPaymentSession(props);
      }
    };

    window.addEventListener("message", handleGhlMessage);
    
    // Signal to GHL that the iframe is ready to receive props
    if (window.parent !== window) {
      window.parent.postMessage({ type: "custom_provider_ready" }, "*");
    } else {
      setError("This payment page must be loaded inside the GoHighLevel checkout iframe.");
    }

    return () => {
      window.removeEventListener("message", handleGhlMessage);
      if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
    };
  }, []);

  const createPaymentSession = async (props: PaymentInitiateProps) => {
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
      
      // Perform top-level redirect to the payment gateway page
      if (window.top) {
        window.top.location.href = session.gatewayPageUrl;
      } else {
        window.location.href = session.gatewayPageUrl;
      }
    } catch (err: any) {
      console.error("Payment session creation error:", err);
      setError(err.message || "Unable to initiate payment with SSLCommerz.");
      
      // Send error response back to GHL parent
      window.parent.postMessage({
        type: "custom_element_error_response",
        error: err.message || "Failed to initiate payment",
      }, "*");
    }
  };

  const startPolling = (orderId: string | null, transactionId: string | null) => {
    const query = new URLSearchParams();
    if (orderId) query.append("orderId", orderId);
    if (transactionId) query.append("transactionId", transactionId);

    const poll = async () => {
      try {
        const response = await fetch(`/api/payments/status?${query.toString()}`);
        if (!response.ok) return;

        const data = await response.json();
        
        if (data.status === "VALID") {
          if (pollingIntervalRef.current) clearInterval(pollingIntervalRef.current);
          setPolling(false);
          setCompleted(true);
          setStatusText("Payment verified successfully!");
          
          // Send success notification to GHL parent window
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
          
          window.parent.postMessage({
            type: "custom_element_close_response",
          }, "*");
        }
      } catch (err) {
        console.error("Error polling transaction status:", err);
      }
    };

    // Run immediately and then every 2.5 seconds
    poll();
    pollingIntervalRef.current = setInterval(poll, 2500);
  };

  return (
    <div className="checkout-container">
      <div className="checkout-card">
        <div className="pulsing-logo">
          <img src="/logo.png" alt="SSLCommerz" className="checkout-logo-img" onError={(e) => {
            e.currentTarget.src = "https://sandbox.sslcommerz.com/gwprocess/images/logo.png";
          }} />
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
