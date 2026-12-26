import type { Metadata } from "next";
import { Suspense } from "react";
import { AuthForm } from "@/components/auth-form";

export const metadata: Metadata = { title: "Create account" };

export default function SignupPage() {
  return (
    <div className="reveal">
      <p className="eyebrow">Free to start</p>
      <h1 className="mt-2 mb-3 text-4xl">Create your account</h1>
      <p className="mb-8 text-sm text-ink-soft">Your visa portal password never comes here — the extension uses your own logged-in browser.</p>
      <Suspense>
        <AuthForm mode="register" />
      </Suspense>
    </div>
  );
}
