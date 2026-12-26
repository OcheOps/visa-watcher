import { redirect } from "next/navigation";
import { Logo } from "@/components/logo";
import { Nav, SignOutButton } from "@/components/nav";
import { currentUser } from "@/lib/server/session";

export default async function DashboardLayout({ children }: LayoutProps<"/dashboard">) {
  const user = await currentUser();
  if (!user) redirect("/login?expired=1");

  return (
    <div className="mx-auto flex w-full max-w-6xl flex-1 flex-col md:flex-row">
      <aside className="flex flex-col gap-6 border-rule px-5 pt-6 pb-3 md:sticky md:top-0 md:h-svh md:w-60 md:shrink-0 md:border-r md:py-8">
        <Logo href="/dashboard" />
        <Nav />
        <div className="mt-auto hidden space-y-3 border-t border-rule pt-4 md:block">
          <p className="truncate text-xs text-ink-soft" title={user.email}>
            {user.email}
          </p>
          <SignOutButton />
        </div>
      </aside>
      <main className="min-w-0 flex-1 px-5 pt-4 pb-16 md:px-10 md:pt-10">{children}</main>
    </div>
  );
}
