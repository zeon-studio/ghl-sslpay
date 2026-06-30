import { decrypt } from "../crypto/aes";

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
