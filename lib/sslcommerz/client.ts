import { decrypt } from "../crypto/aes";
import crypto from "crypto";

const SSLCZ_SANDBOX_BASE_URL = process.env.SSLCZ_SANDBOX_BASE_URL || "https://sandbox.sslcommerz.com";
const SSLCZ_LIVE_BASE_URL = process.env.SSLCZ_LIVE_BASE_URL || "https://securepay.sslcommerz.com";

interface InitiateSessionParams {
  storeId: string;
  storePasswordEnc: string;
  environment: "sandbox" | "live";
  amount: number;
  currency: string;
  tranId: string;
  successUrl: string;
  failUrl: string;
  cancelUrl: string;
  ipnUrl: string;
  customerName: string;
  customerEmail: string;
  customerPhone: string;
}

/**
 * Initiates a payment session with SSLCommerz.
 * Returns the gateway page URL and session key.
 */
export async function initiatePaymentSession(params: InitiateSessionParams) {
  const baseUrl = params.environment === "live" ? SSLCZ_LIVE_BASE_URL : SSLCZ_SANDBOX_BASE_URL;
  const storePassword = decrypt(params.storePasswordEnc);

  const bodyParams = new URLSearchParams({
    store_id: params.storeId,
    store_passwd: storePassword,
    total_amount: params.amount.toFixed(2),
    currency: params.currency || "BDT",
    tran_id: params.tranId,
    success_url: params.successUrl,
    fail_url: params.failUrl,
    cancel_url: params.cancelUrl,
    ipn_url: params.ipnUrl,
    cus_name: params.customerName || "Customer",
    cus_email: params.customerEmail || "customer@example.com",
    cus_phone: params.customerPhone || "01700000000",
    shipping_method: "NO",
    product_name: "GHL Checkout",
    product_category: "Virtual",
    product_profile: "non-physical-goods",
  });

  const response = await fetch(`${baseUrl}/gwprocess/v4/api.php`, {
    method: "POST",
    headers: {
      "Content-Type": "application/x-www-form-urlencoded",
    },
    body: bodyParams.toString(),
  });

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`SSLCommerz Session Creation Failed: ${response.status} - ${errText}`);
  }

  return await response.json();
}

/**
 * Validates a transaction with SSLCommerz server-to-server.
 * Returns transaction verification details.
 */
export async function validateTransaction(
  valId: string,
  storeId: string,
  storePasswordEnc: string,
  environment: "sandbox" | "live"
) {
  const baseUrl = environment === "live" ? SSLCZ_LIVE_BASE_URL : SSLCZ_SANDBOX_BASE_URL;
  const storePassword = decrypt(storePasswordEnc);

  const queryParams = new URLSearchParams({
    val_id: valId,
    store_id: storeId,
    store_passwd: storePassword,
    format: "json",
  });

  const response = await fetch(
    `${baseUrl}/validator/api/validationserverAPI.php?${queryParams.toString()}`
  );

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`SSLCommerz Transaction Validation Failed: ${response.status} - ${errText}`);
  }

  return await response.json();
}

// ---------------------------------------------------------------------------
// Refund
// ---------------------------------------------------------------------------

export interface RefundParams {
  storeId: string;
  storePasswordEnc: string;
  environment: "sandbox" | "live";
  bankTranId: string;   // SSLCommerz bank_tran_id from the original transaction
  refundAmount: number; // full or partial refund amount
  refundRemarks?: string;
}

export interface RefundResult {
  APIConnect: string;       // "DONE" on success
  bank_tran_id: string;
  refund_ref_id?: string;   // returned by SSLCommerz for status tracking
  errorReason?: string;
  [key: string]: unknown;
}

/**
 * Initiates a refund with SSLCommerz.
 * Uses GET with query params as per SSLCommerz Refund API docs.
 * Generates a unique refund_trans_id to prevent duplicate submissions.
 */
export async function initiateRefund(params: RefundParams): Promise<RefundResult> {
  const baseUrl =
    params.environment === "live" ? SSLCZ_LIVE_BASE_URL : SSLCZ_SANDBOX_BASE_URL;

  const storePassword = decrypt(params.storePasswordEnc);

  // Unique refund tracking ID — prevents duplicate submissions
  const refundTransId = `ref_${Date.now()}_${crypto.randomBytes(4).toString("hex")}`;

  const queryParams = new URLSearchParams({
    store_id: params.storeId,
    store_passwd: storePassword,
    bank_tran_id: params.bankTranId,
    refund_amount: params.refundAmount.toFixed(2),
    refund_remarks: params.refundRemarks ?? "GHL-initiated refund",
    refund_trans_id: refundTransId,
    format: "json",
  });

  const response = await fetch(
    `${baseUrl}/validator/api/merchantTransIDvalidationAPI.php?${queryParams.toString()}`,
    { method: "GET" },
  );

  if (!response.ok) {
    const errText = await response.text();
    throw new Error(`SSLCommerz Refund API error: ${response.status} - ${errText}`);
  }

  return (await response.json()) as RefundResult;
}
