"use client";

import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useState } from "react";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

export function AuthForm({ mode }: { mode: "login" | "register" }) {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState<string | null>(params.has("expired") ? "Your session ended. Please sign in again." : null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError(null);
    const data = new FormData(e.currentTarget);
    const res = await fetch("/api/session", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mode, email: data.get("email"), password: data.get("password") })
    }).catch(() => null);
    if (!res) {
      setBusy(false);
      return setError("Network problem. Check your connection and try again.");
    }
    if (!res.ok) {
      const body = await res.json().catch(() => ({}));
      setBusy(false);
      return setError(body?.error?.message ?? "Something went wrong.");
    }
    router.replace("/dashboard");
    router.refresh();
  }

  const register = mode === "register";
  return (
    <form onSubmit={onSubmit} className="space-y-5">
      <div className="space-y-1.5">
        <Label htmlFor="email">Email</Label>
        <Input id="email" name="email" type="email" autoComplete="username" required className="h-10 bg-card" />
      </div>
      <div className="space-y-1.5">
        <Label htmlFor="password">Password</Label>
        <Input
          id="password"
          name="password"
          type="password"
          autoComplete={register ? "new-password" : "current-password"}
          minLength={register ? 10 : undefined}
          required
          className="h-10 bg-card"
        />
        {register && <p className="text-xs text-ink-soft">At least 10 characters. A short phrase works well.</p>}
      </div>
      {error && (
        <p role="alert" className="rounded-md border border-stop/30 bg-stop/5 px-3 py-2 text-sm text-stop">
          {error}
        </p>
      )}
      <Button type="submit" disabled={busy} className="h-10 w-full text-[0.95rem]">
        {busy && <Loader2 className="size-4 animate-spin" />}
        {register ? "Create account" : "Sign in"}
      </Button>
      <p className="text-center text-sm text-ink-soft">
        {register ? "Already have an account? " : "New here? "}
        <Link href={register ? "/login" : "/signup"} className="font-medium text-go underline-offset-4 hover:underline">
          {register ? "Sign in" : "Create an account"}
        </Link>
      </p>
    </form>
  );
}
