import { createClient } from "@/lib/supabase/server";
import { redirect } from "next/navigation";
import "server-only";

export async function requirePortfolioOwner() {
  const client = await createClient();
  const {
    data: { user },
  } = await client.auth.getUser();
  if (!user) redirect("/auth/login");
  if (user.id !== process.env.PORTFOLIO_OWNER_ID || user.is_anonymous) {
    throw new Error("Portfolio owner access required");
  }
  return user;
}
