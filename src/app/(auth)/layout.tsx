import type { Metadata } from "next";
import type { ReactNode } from "react";
import { connection } from "next/server";

// Shared metadata for auth pages (login / signup / forgot-password).
// None of these should be indexed — they'd compete with the marketing
// landing in SERPs and offer nothing to a searcher who hasn't already
// signed up. Each page still gets its own <title> via its own
// metadata.title override below the route group layout.
export const metadata: Metadata = {
  robots: {
    index: false,
    follow: false,
    nocache: true,
    googleBot: {
      index: false,
      follow: false,
      noimageindex: true,
    },
  },
};

export default async function AuthLayout({ children }: { children: ReactNode }) {
  await connection();
  const configured = process.env.NEXT_PUBLIC_SUPABASE_URL &&
    process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY &&
    process.env.SUPABASE_SERVICE_ROLE_KEY &&
    process.env.ENCRYPTION_KEY;
  if (!configured) {
    return (
      <main className="flex min-h-dvh items-center justify-center bg-[#073C86] p-5">
        <section className="w-full max-w-md overflow-hidden rounded-2xl border-t-4 border-[#D4A64A] bg-white p-7 text-slate-900 shadow-xl sm:p-10">
          <h1 className="text-2xl font-bold tracking-tight text-[#073C86]">TrustBaazaar CRM</h1>
          <p className="mt-5 text-base font-semibold">Sign-in is temporarily unavailable</p>
          <p className="mt-2 text-sm leading-6 text-slate-600">
            Your administrator needs to finish connecting this workspace.
          </p>
          <p className="mt-6 flex items-center gap-2 border-t border-slate-200 pt-4 text-sm">
            <span aria-hidden className="size-2 rounded-full bg-[#D4A64A]" />
            WhatsApp disconnected
          </p>
        </section>
      </main>
    );
  }
  return children;
}
