import { getPublicProjects } from "@/lib/public-projects";
import { projectPath, siteConfig } from "@/lib/seo";
import type { MetadataRoute } from "next";

export const dynamic = "force-dynamic";

export default async function sitemap(): Promise<MetadataRoute.Sitemap> {
  const projects = await getPublicProjects();

  return [
    ...["/", "/projects", "/experience", "/contact"].map((path) => ({
      url: `${siteConfig.url}${path}`,
    })),
    ...projects.map((project) => ({
      url: `${siteConfig.url}${projectPath(project.slug)}`,
      lastModified: project.updated_at,
    })),
  ];
}
