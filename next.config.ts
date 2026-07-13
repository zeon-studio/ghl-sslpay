import type { NextConfig } from "next";

const EXTRA_FRAME_ANCESTORS = (process.env.GHL_EXTRA_FRAME_ANCESTORS || "")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);

const APP_HOSTNAME = process.env.NEXT_PUBLIC_APP_URL
  ? new URL(process.env.NEXT_PUBLIC_APP_URL).hostname
  : "";

const IS_TUNNEL_HOST = [
  "tunnelmole.net",
  "ngrok-free.app",
  "ngrok.io",
  "trycloudflare.com",
  "loca.lt",
  "localhost",
  "127.0.0.1",
].some((host) => APP_HOSTNAME === host || APP_HOSTNAME.endsWith(`.${host}`));

const RELAX_FRAME_ANCESTORS =
  process.env.GHL_RELAX_FRAME_ANCESTORS === "1" ||
  process.env.NODE_ENV !== "production" ||
  IS_TUNNEL_HOST;

const GHL_FRAME_ANCESTORS = [
  "'self'",
  "https://gohighlevel.com",
  "https://app.gohighlevel.com",
  "https://*.gohighlevel.com",
  "https://msgsndr.com",
  "https://app.msgsndr.com",
  "https://*.msgsndr.com",
  "https://leadconnectorhq.com",
  "https://*.leadconnectorhq.com",
  "https://hlnexus.com",
  "https://*.hlnexus.com",
  ...EXTRA_FRAME_ANCESTORS,
].join(" ");

const EMBED_HEADERS = RELAX_FRAME_ANCESTORS
  ? []
  : [
      {
        key: "Content-Security-Policy",
        value: `frame-ancestors ${GHL_FRAME_ANCESTORS}`,
      },
    ];

// /pay is deliberately excluded here: merchant funnels can be hosted on any
// custom domain the merchant owns, so a fixed frame-ancestors allowlist
// can't cover a multi-tenant app. It also doesn't expose account
// credentials or admin data — it's a checkout handshake that redirects to
// SSLCommerz's own hosted payment page — so leaving it unrestricted is an
// acceptable tradeoff. /settings only ever loads legitimately inside GHL
// itself (Custom Page / Manage Integration), so it keeps the strict list.
const EMBED_HEADER_ROUTES = EMBED_HEADERS.length
  ? [
      {
        source: "/settings/:path*",
        headers: EMBED_HEADERS,
      },
    ]
  : [];

const nextConfig: NextConfig = {
  async headers() {
    return [
      {
        // Security headers for all routes
        source: "/(.*)",
        headers: [
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
          {
            key: "Permissions-Policy",
            value: "camera=(), microphone=(), geolocation=()",
          },
        ],
      },
      ...EMBED_HEADER_ROUTES,
      {
        // IPN and query endpoints: strict CORS, no caching
        source: "/api/payments/(ipn|query|success|fail|cancel)",
        headers: [
          {
            key: "Cache-Control",
            value: "no-store, no-cache, must-revalidate",
          },
          { key: "Pragma", value: "no-cache" },
        ],
      },
    ];
  },
  allowedDevOrigins: process.env.NEXT_PUBLIC_APP_URL
    ? [new URL(process.env.NEXT_PUBLIC_APP_URL).hostname]
    : [],
};

export default nextConfig;
