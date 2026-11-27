import { getPublicProfile } from "@/lib/public-profile";
import { siteConfig } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET() {
  const { resumeUrl } = await getPublicProfile();
  const target = resumeUrl ? new URL(resumeUrl) : null;
  const isFallback =
    target?.origin === siteConfig.url && target.pathname === "/resume.pdf";
  if (!target || isFallback) {
    return new Response("Resume unavailable", { status: 404 });
  }

  return new Response(null, {
    status: 307,
    headers: {
      Location: target.href,
      "Cache-Control": "no-store",
    },
  });
}
