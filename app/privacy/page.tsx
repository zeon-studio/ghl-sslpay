import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Privacy Policy | GHL SSLPay Gateway",
};

export default function PrivacyPage() {
  return (
    <div className="min-h-screen bg-zinc-950 text-slate-100 px-8 py-16 flex flex-col items-center font-sans">
      <div className="w-full max-w-3xl">
        <Link
          href="/"
          className="inline-block mb-8 text-sm text-slate-400 hover:text-sky-400 transition-colors"
        >
          ← Back to Home
        </Link>

        <h1 className="text-4xl font-extrabold text-sky-400 tracking-tight mb-2">
          Privacy Policy
        </h1>
        <p className="text-slate-500 text-sm mb-10">Last Updated: July 13, 2026</p>

        <div className="space-y-8 text-slate-300 leading-relaxed">
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">1. Introduction</h2>
            <p>
              This Privacy Policy explains how GHL SSLPay Gateway (&quot;the App&quot;)
              collects, uses, and protects information when you connect it to your
              GoHighLevel (&quot;GHL&quot;) sub-account as a Custom Payment Provider
              powered by SSLCommerz.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">2. Information We Collect</h2>
            <ul className="list-disc pl-6 space-y-2">
              <li>
                <strong className="text-white">GHL Account Information:</strong> OAuth
                access/refresh tokens and your location ID, obtained when you install
                the App from the GHL Marketplace.
              </li>
              <li>
                <strong className="text-white">SSLCommerz Store Credentials:</strong>{" "}
                Your Store ID and Store Password, which you provide via the App&apos;s
                Settings page. The password is encrypted at rest (AES-256-GCM) before
                storage and is never displayed back to you or anyone else in plaintext.
              </li>
              <li>
                <strong className="text-white">Transaction Records:</strong> Payment
                amounts, currency, card/payment method type, SSLCommerz transaction and
                bank reference IDs, and status, for each payment processed through your
                store.
              </li>
              <li>
                <strong className="text-white">Webhook &amp; API Logs:</strong> Raw
                request payloads sent by GHL and SSLCommerz, retained for
                troubleshooting and audit purposes.
              </li>
            </ul>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">3. How We Use Your Information</h2>
            <p>
              We use this information solely to operate the payment integration: to
              process checkouts, verify and refund transactions, manage subscriptions,
              and keep your GHL account and SSLCommerz store in sync.{" "}
              <strong className="text-white">
                We do not sell or share your data with third parties for marketing
                purposes.
              </strong>
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">4. Data Storage &amp; Security</h2>
            <p>
              Data is stored in a PostgreSQL database. Store passwords are encrypted at
              rest. Access to transaction and account data within the App is
              restricted to the App&apos;s operator. You can revoke the App&apos;s
              access to your GHL account at any time from the GHL Marketplace.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">5. Third-Party Services</h2>
            <p>
              Payments are processed by SSLCommerz using the credentials you provide.
              We do not control SSLCommerz&apos;s own data practices — refer to
              SSLCommerz&apos;s privacy policy for details on how they handle payment
              data.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">6. Contact Us</h2>
            <p>
              If you have questions about this Privacy Policy, contact us at{" "}
              <a href="mailto:zeonstudiohq@gmail.com" className="text-sky-400 hover:underline">
                zeonstudiohq@gmail.com
              </a>
              .
            </p>
          </section>
        </div>
      </div>
    </div>
  );
}
