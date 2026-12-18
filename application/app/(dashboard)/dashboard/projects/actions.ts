"use server";

import { requirePortfolioOwner } from "@/lib/portfolio-owner";

export async function fetchProjectImageAction(projectUrl: string) {
  await requirePortfolioOwner();
  const base = process.env.RESUME_SERVICE_URL;
  const key = process.env.RESUME_SERVICE_API_KEY;
  if (!base || !key) return { error: "Image service is not configured" };
  try {
    const response = await fetch(`${base}/api/v1/projects/screenshot`, {
      method: "POST",
      headers: { "content-type": "application/json", "x-api-key": key },
      body: JSON.stringify({ projectUrl }),
    });
    if (response.ok) return (await response.json()) as { imageUrl: string };
  } catch {
    // Don't expose provider or network errors to the dashboard.
  }
  return { error: "Could not capture project screenshot" };
}
