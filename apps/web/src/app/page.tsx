import Link from "next/link";
import { ArrowRight, BellRing, LockKeyhole, ShieldCheck } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Logo } from "@/components/logo";
import { Mrz } from "@/components/mrz";
import { Stamp } from "@/components/stamp";

const POINTS = [
  {
    icon: BellRing,
    title: "Told the moment it opens",
    text: "Cancelled and newly released slots go fast. Get a Telegram message, email and desktop alert within minutes."
  },
  {
    icon: LockKeyhole,
    title: "Your login stays yours",
    text: "The extension reads the appointment page in your own browser. Your portal password and cookies never reach us."
  },
  {
    icon: ShieldCheck,
    title: "Alerts only — never books",
    text: "No bots booking in your name, no CAPTCHA tricks. You stay in control of your application."
  }
];

export default function Home() {
  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col px-6">
      <header className="flex items-center justify-between py-6">
        <Logo />
        <nav className="flex items-center gap-2">
          <Button asChild variant="ghost">
            <Link href="/login">Sign in</Link>
          </Button>
          <Button asChild>
            <Link href="/signup">Get started</Link>
          </Button>
        </nav>
      </header>

      <main className="flex-1">
        <section className="grid items-center gap-12 py-16 md:grid-cols-[1.2fr_1fr] md:py-24">
          <div className="reveal">
            <p className="eyebrow">US · UK · Schengen — from Nigeria &amp; West Africa</p>
            <h1 className="mt-4 text-[clamp(2.75rem,6vw,4.75rem)] leading-[0.98]">
              An earlier visa appointment,
              <br />
              <em className="text-go">without refreshing all day.</em>
            </h1>
            <p className="mt-6 max-w-lg text-lg text-ink-soft">
              Visa Watcher keeps an eye on VFS Global, TLScontact and the US visa portal for you, and tells you the moment a slot that fits your dates appears.
            </p>
            <div className="mt-8 flex flex-wrap gap-3">
              <Button asChild size="lg" className="h-11 px-5 text-base">
                <Link href="/signup">
                  Start watching <ArrowRight className="size-4" />
                </Link>
              </Button>
              <Button asChild size="lg" variant="outline" className="h-11 bg-card px-5 text-base">
                <Link href="/login">I have an account</Link>
              </Button>
            </div>
          </div>

          {/* A visa page being stamped: the product's whole promise in one picture. */}
          <div className="relative mx-auto w-full max-w-sm" aria-hidden>
            <div className="sheet perforated reveal rotate-[1.5deg] p-6" style={{ "--delay": "150ms" } as React.CSSProperties}>
              <div className="flex items-center justify-between">
                <p className="eyebrow">Appointment watch</p>
                <p className="font-mono text-[10px] text-ink-soft">No. 0042</p>
              </div>
              <h2 className="mt-3 text-3xl">UK visitor · Lagos</h2>
              <dl className="mt-4 grid grid-cols-2 gap-y-2 text-sm">
                <dt className="text-ink-soft">Portal</dt>
                <dd>TLScontact</dd>
                <dt className="text-ink-soft">Deadline</dt>
                <dd className="font-mono text-[13px]">Mon 1 Mar 2027</dd>
                <dt className="text-ink-soft">Checked</dt>
                <dd className="font-mono text-[13px]">2 min ago</dd>
              </dl>
              <div className="mt-6 flex min-h-24 items-center justify-center gap-14 border-y border-dashed border-rule py-4">
                <Stamp tone="calm" land delay={500} className="opacity-50">No slots</Stamp>
                <Stamp tone="go" land delay={1200} className="scale-[1.6]">Slot found</Stamp>
              </div>
              <div className="mt-4">
                <Mrz watchlist={{ provider: "tlscontact", centre: "Lagos", label: "UK visitor", earliest: null, latest: "2027-03-01", enabled: true }} />
              </div>
            </div>
            <div className="sheet reveal absolute -bottom-10 -left-10 w-60 -rotate-3 p-4 text-sm" style={{ "--delay": "1500ms" } as React.CSSProperties}>
              <p className="flex items-center gap-2 font-medium">
                <span className="size-2 rounded-full bg-[#2a88c5]" /> Telegram
              </p>
              <p className="mt-1 text-ink-soft">New slot on TLScontact: Lagos — Wed 3 Feb 2027 08:15</p>
            </div>
          </div>
        </section>

        <section className="grid gap-6 border-t border-rule py-16 md:grid-cols-3">
          {POINTS.map(({ icon: Icon, title, text }, i) => (
            <div key={title} className="reveal" style={{ "--delay": `${200 + i * 100}ms` } as React.CSSProperties}>
              <Icon className="size-6 text-go" />
              <h3 className="mt-3 text-2xl">{title}</h3>
              <p className="mt-2 text-ink-soft">{text}</p>
            </div>
          ))}
        </section>
      </main>

      <footer className="flex flex-wrap items-center justify-between gap-2 border-t border-rule py-6 text-xs text-ink-soft">
        <span>Visa Watcher is independent and not affiliated with any embassy or visa provider.</span>
        <span className="font-mono">ALERTS&lt;ONLY&lt;&lt;</span>
      </footer>
    </div>
  );
}
