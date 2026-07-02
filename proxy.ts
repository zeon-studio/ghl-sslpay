import { NextRequest, NextResponse } from "next/server";

// Simple in-memory rate limiter (for production use Redis-based solution like @upstash/ratelimit)
const rateLimitMap = new Map<string, { count: number; resetAt: number }>();

const RATE_LIMITS: Record<string, { max: number; windowMs: number }> = {
  "/api/payments/ipn": { max: 60, windowMs: 60 * 1000 }, // 60 requests/minute
  "/api/payments/query": { max: 120, windowMs: 60 * 1000 }, // 120/minute
  "/api/auth/sso": { max: 30, windowMs: 60 * 1000 }, // 30/minute
  "/api/settings": { max: 20, windowMs: 60 * 1000 }, // 20/minute
};

function checkRateLimit(ip: string, pathname: string): boolean {
  const limit = RATE_LIMITS[pathname];
  if (!limit) return true;

  const key = `${ip}:${pathname}`;
  const now = Date.now();
  const entry = rateLimitMap.get(key);

  if (!entry || now > entry.resetAt) {
    rateLimitMap.set(key, { count: 1, resetAt: now + limit.windowMs });
    return true;
  }

  if (entry.count >= limit.max) {
    return false;
  }

  entry.count++;
  return true;
}

// SSLCommerz known IP ranges (https://www.sslcommerz.com/notify-ip/)
// Add the production IP ranges here once confirmed — these are placeholders
export const SSLCZ_ALLOWED_IPS = new Set([
  "103.11.0.0/16",  // SSLCommerz Bangladesh range (approximate)
  "202.191.0.0/16", // Additional range
  "::1",            // localhost (for testing)
  "127.0.0.1",      // localhost
]);

export function isIPAllowed(ip: string, allowedSet: Set<string>): boolean {
  // For now, just check direct IP (CIDR range checking requires extra lib)
  // In production, use a proper CIDR check or restrict at the infrastructure level
  return allowedSet.has(ip) || ip.startsWith("127.") || ip === "::1";
}

export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;

  // Get client IP
  const forwardedFor = request.headers.get("x-forwarded-for");
  const ip = forwardedFor ? forwardedFor.split(",")[0].trim() : "127.0.0.1";

  // IP allowlist enforcement for IPN endpoint
  if (pathname === "/api/payments/ipn") {
    // In production, uncomment this block to enforce IP allowlisting:
    // if (!isIPAllowed(ip, SSLCZ_ALLOWED_IPS)) {
    //   return NextResponse.json(
    //     { error: "Forbidden: IP not in SSLCommerz allowlist" },
    //     { status: 403 }
    //   );
    // }
  }

  // Rate limiting for sensitive endpoints
  if (!checkRateLimit(ip, pathname)) {
    return NextResponse.json(
      { error: "Too Many Requests. Please slow down." },
      {
        status: 429,
        headers: {
          "Retry-After": "60",
          "X-RateLimit-Limit": String(RATE_LIMITS[pathname]?.max ?? 0),
        },
      }
    );
  }

  return NextResponse.next();
}

export const config = {
  matcher: [
    "/api/payments/ipn",
    "/api/payments/query",
    "/api/payments/success",
    "/api/payments/fail",
    "/api/payments/cancel",
    "/api/auth/sso",
    "/api/settings",
  ],
};
