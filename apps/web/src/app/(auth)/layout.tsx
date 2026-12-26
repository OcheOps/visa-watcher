import { Logo } from "@/components/logo";
import { Stamp } from "@/components/stamp";

export default function AuthLayout({ children }: LayoutProps<"/">) {
  return (
    <main className="grid flex-1 lg:grid-cols-[1.1fr_1fr]">
      <section className="relative hidden overflow-hidden border-r border-rule bg-paper-deep/60 p-12 lg:flex lg:flex-col lg:justify-between">
        <Logo />
        <div className="relative max-w-md">
          <p className="eyebrow mb-5">Entry · Lagos · Abuja · Accra</p>
          <h2 className="text-5xl leading-[1.05]">
            Stop refreshing.
            <br />
            <em className="text-go">We&rsquo;ll tell you</em> when a slot opens.
          </h2>
          <p className="mt-6 max-w-sm text-ink-soft">
            Visa Watcher checks the appointment page in your own browser and alerts you by Telegram, email and desktop notification.
          </p>
          <div className="pointer-events-none absolute -right-6 -bottom-28 flex flex-col items-end gap-5 opacity-90" aria-hidden>
            <Stamp tone="go" land delay={300} className="scale-150">Slot found</Stamp>
            <Stamp tone="calm" land delay={650} className="mr-16 scale-125">No slots</Stamp>
          </div>
        </div>
        <div className="mrz max-w-md" aria-hidden>
          <div>P&lt;NGA&lt;VISA&lt;WATCHER&lt;&lt;ALERTS&lt;ONLY&lt;&lt;NEVER&lt;BOOKS&lt;</div>
          <div>YOUR&lt;LOGIN&lt;STAYS&lt;IN&lt;YOUR&lt;BROWSER&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;&lt;</div>
        </div>
      </section>
      <section className="flex items-center justify-center px-6 py-16">
        <div className="w-full max-w-sm">
          <div className="mb-10 lg:hidden">
            <Logo />
          </div>
          {children}
        </div>
      </section>
    </main>
  );
}
