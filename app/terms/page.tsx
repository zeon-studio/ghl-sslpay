import Link from "next/link";
import type { Metadata } from "next";

export const metadata: Metadata = {
  title: "Terms of Service | GHL SSLPay Gateway",
};

export default function TermsPage() {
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
          Terms of Service
        </h1>
        <p className="text-slate-500 text-sm mb-10">Last Updated: July 13, 2026</p>

        <div className="space-y-8 text-slate-300 leading-relaxed">
          <section>
            <h2 className="text-xl font-semibold text-white mb-3">1. Acceptance of Terms</h2>
            <p>
              By installing and using GHL SSLPay Gateway (&quot;the App&quot;), you
              agree to be bound by these Terms of Service. If you do not agree, do not
              install or use the App.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">2. Description of Service</h2>
            <p>
              The App connects your GoHighLevel sub-account to SSLCommerz as a Custom
              Payment Provider, enabling checkout, refunds, and subscription billing
              through SSLCommerz. The App is provided &quot;as is&quot;, without
              warranty of uptime, accuracy, or fitness for any particular purpose.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">3. User Obligations</h2>
            <p>
              You are responsible for the accuracy of the SSLCommerz credentials you
              provide, for complying with SSLCommerz&apos;s merchant terms, and for
              ensuring your use of the App complies with applicable payment
              processing, tax, and consumer protection laws in your jurisdiction. You
              must not use the App for any illegal or unauthorized purpose.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">4. Payment Processing</h2>
            <p>
              All payments are processed by SSLCommerz, a third-party payment
              gateway. We are not a party to the underlying transaction between you
              and your customers and are not responsible for disputes, chargebacks, or
              settlement delays caused by SSLCommerz.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">5. Limitation of Liability</h2>
            <p>
              To the fullest extent permitted by law, we shall not be liable for any
              direct, indirect, incidental, or consequential damages arising from your
              use of, or inability to use, the App.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">6. Termination</h2>
            <p>
              You may uninstall the App at any time from the GHL Marketplace. We
              reserve the right to suspend or terminate access to the App for any
              account found to be in violation of these Terms.
            </p>
          </section>

          <section>
            <h2 className="text-xl font-semibold text-white mb-3">7. Contact Us</h2>
            <p>
              Questions about these Terms can be sent to{" "}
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
