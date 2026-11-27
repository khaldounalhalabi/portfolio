import { crawlerTextResponse } from "@/lib/portfolio-crawler-text";
import { getPublicProfile } from "@/lib/public-profile";
import { siteConfig } from "@/lib/seo";

export const dynamic = "force-dynamic";

export async function GET() {
  const profile = await getPublicProfile();
  return crawlerTextResponse(
    [
      `# ${siteConfig.name}`,
      "",
      profile.role,
      profile.description,
      "",
      `Portfolio index: ${siteConfig.url}/llms.txt`,
      `Full portfolio text: ${siteConfig.url}/llms-full.txt`,
      `Sitemap: ${siteConfig.url}/sitemap.xml`,
      `Crawler policy: ${siteConfig.url}/robots.txt`,
      "",
    ].join("\n"),
  );
}
