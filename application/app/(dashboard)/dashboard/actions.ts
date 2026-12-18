"use server";

import { requirePortfolioOwner } from "@/lib/portfolio-owner";
import { revalidatePath } from "next/cache";

export async function revalidatePortfolio() {
  await requirePortfolioOwner();
  revalidatePath("/", "layout");
  revalidatePath("/experience", "page");
  revalidatePath("/projects", "page");
  revalidatePath("/projects/[slug]", "page");
  revalidatePath("/contact", "page");
}
