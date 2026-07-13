import type { Metadata } from "next";
import { Geist, Geist_Mono } from "next/font/google";
import "./globals.css";

const geistSans = Geist({
  variable: "--font-geist-sans",
  subsets: ["latin"],
});

const geistMono = Geist_Mono({
  variable: "--font-geist-mono",
  subsets: ["latin"],
});

export const metadata: Metadata = {
  title: "SSLCommerz GoHighLevel Payment Gateway",
  description:
    "Secure custom payment provider integration for GoHighLevel and SSLCommerz.",
  icons: {
    icon: "/logo.png",
    shortcut: "/logo.png",
    apple: "/logo.png",
  },
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className={`${geistSans.variable} ${geistMono.variable}`} suppressHydrationWarning>
      <body suppressHydrationWarning>
        <script dangerouslySetInnerHTML={{ __html: `
          window.onerror = function(message, source, lineno, colno, error) {
            var div = document.createElement("div");
            div.className = "global-js-error-banner";
            div.style.position = "fixed";
            div.style.top = "10px";
            div.style.left = "10px";
            div.style.right = "10px";
            div.style.background = "#ef4444";
            div.style.color = "#ffffff";
            div.style.padding = "15px";
            div.style.borderRadius = "8px";
            div.style.zIndex = "999999";
            div.style.fontFamily = "monospace";
            div.style.fontSize = "12px";
            div.style.whiteSpace = "pre-wrap";
            div.innerHTML = "<strong>JS Run Error:</strong> " + message + "\\nSource: " + source + ":" + lineno + ":" + colno;
            document.body.appendChild(div);
          };
          window.addEventListener('unhandledrejection', function(event) {
            var div = document.createElement("div");
            div.className = "global-js-error-banner";
            div.style.position = "fixed";
            div.style.top = "10px";
            div.style.left = "10px";
            div.style.right = "10px";
            div.style.background = "#f59e0b";
            div.style.color = "#ffffff";
            div.style.padding = "15px";
            div.style.borderRadius = "8px";
            div.style.zIndex = "999999";
            div.style.fontFamily = "monospace";
            div.style.fontSize = "12px";
            div.style.whiteSpace = "pre-wrap";
            div.innerHTML = "<strong>Promise Rejection:</strong> " + event.reason;
            document.body.appendChild(div);
          });
        ` }} />
        {children}
      </body>
    </html>
  );
}
