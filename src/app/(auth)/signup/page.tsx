import { redirect } from "next/navigation";

// Provision users in Supabase Admin. Keep older invitation links usable.
export default async function SignupPage({
  searchParams,
}: {
  searchParams: Promise<{ invite?: string }>;
}) {
  const { invite } = await searchParams;
  redirect(typeof invite === "string" && invite ? "/login?invite=" + encodeURIComponent(invite) : "/login");
}
