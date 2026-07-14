import Link from "next/link";

const NAV_LINKS = [
  { href: "/", label: "Home" },
  { href: "/privacy", label: "Privacy" },
  { href: "/terms", label: "Terms" },
];

export default function SiteHeader() {
  return (
    <header className="w-full border-b border-white/8 bg-zinc-950/80 backdrop-blur-xl sticky top-0 z-10">
      <div className="max-w-5xl mx-auto px-6 py-4 flex items-center justify-between">
        <Link href="/" className="flex items-center gap-3 no-underline">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img
            src="/logo.png"
            alt="SSLPay Logo"
            className="h-9 w-9 rounded-lg object-contain bg-white/3 border border-white/8 p-0.5"
          />
          <span className="text-white font-bold text-lg tracking-tight">
            SSLPay Gateway
          </span>
        </Link>
        <nav className="flex items-center gap-6">
          {NAV_LINKS.map((link) => (
            <Link
              key={link.href}
              href={link.href}
              className="text-sm text-slate-400 hover:text-sky-400 transition-colors no-underline"
            >
              {link.label}
            </Link>
          ))}
        </nav>
      </div>
    </header>
  );
}
