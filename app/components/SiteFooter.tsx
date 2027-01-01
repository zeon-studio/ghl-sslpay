import Link from "next/link";

export default function SiteFooter() {
  return (
    <footer className="w-full border-t border-white/8 mt-auto">
      <div className="max-w-5xl mx-auto px-6 py-8 flex flex-col sm:flex-row items-center justify-center gap-4 sm:gap-6 text-sm text-slate-500">
        <Link href="/privacy" className="hover:text-sky-400 transition-colors no-underline">
          Privacy Policy
        </Link>
        <Link href="/terms" className="hover:text-sky-400 transition-colors no-underline">
          Terms of Service
        </Link>
        <a
          href="mailto:zeonstudiohq@gmail.com"
          className="hover:text-sky-400 transition-colors no-underline"
        >
          zeonstudiohq@gmail.com
        </a>
        <span>&copy; 2027 Zeon Studio</span>
      </div>
    </footer>
  );
}
