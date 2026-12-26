import Link from "next/link";

/** Wordmark: a circular entry stamp with the product name set in the display face. */
export function Logo({ href = "/" }: { href?: string }) {
  return (
    <Link href={href} className="group inline-flex items-center gap-2.5 text-ink">
      <svg viewBox="0 0 40 40" className="size-8 text-go transition-transform duration-300 group-hover:-rotate-12" aria-hidden>
        <circle cx="20" cy="20" r="18" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <circle cx="20" cy="20" r="14.5" fill="none" stroke="currentColor" strokeWidth="0.8" strokeDasharray="1.5 1.8" />
        <path d="M13 21.5l4.5 4.5L27.5 15" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
      <span className="font-display text-[1.4rem] leading-none">
        Visa <em className="text-go">Watcher</em>
      </span>
    </Link>
  );
}
