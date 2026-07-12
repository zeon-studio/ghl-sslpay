import crypto from "crypto";

const TOKEN_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export interface PaymentLinkTokenPayload {
  tranId: string;
  locationId: string;
  subscriptionId?: string;
  amount: number;
  currency: string;
  exp: number;
}

function getSecret() {
  const secret = process.env.PAYMENT_LINK_SECRET || process.env.ENCRYPTION_KEY;
  if (!secret) {
    throw new Error("PAYMENT_LINK_SECRET or ENCRYPTION_KEY is required");
  }
  return secret;
}

function encodeJson(value: unknown) {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

function sign(encodedPayload: string) {
  return crypto
    .createHmac("sha256", getSecret())
    .update(encodedPayload)
    .digest("base64url");
}

export function createPaymentLinkToken(
  payload: Omit<PaymentLinkTokenPayload, "exp">,
) {
  const encodedPayload = encodeJson({
    ...payload,
    exp: Date.now() + TOKEN_TTL_MS,
  });
  return `${encodedPayload}.${sign(encodedPayload)}`;
}

export function verifyPaymentLinkToken(token: string): PaymentLinkTokenPayload {
  const [encodedPayload, signature] = token.split(".");
  if (!encodedPayload || !signature) {
    throw new Error("Invalid payment link token");
  }

  const expectedSignature = sign(encodedPayload);
  const provided = Buffer.from(signature, "base64url");
  const expected = Buffer.from(expectedSignature, "base64url");

  if (
    provided.length !== expected.length ||
    !crypto.timingSafeEqual(provided, expected)
  ) {
    throw new Error("Invalid payment link signature");
  }

  const payload = JSON.parse(
    Buffer.from(encodedPayload, "base64url").toString("utf8"),
  ) as PaymentLinkTokenPayload;

  if (!payload.tranId || !payload.locationId || !payload.amount || !payload.currency) {
    throw new Error("Invalid payment link payload");
  }

  if (payload.exp < Date.now()) {
    throw new Error("Payment link has expired");
  }

  return payload;
}
