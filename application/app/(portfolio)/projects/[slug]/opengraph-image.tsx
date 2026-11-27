import { ImageResponse } from "next/og";

import { getPublicProject } from "@/lib/public-projects";
import { projectPath, siteConfig, webUrl } from "@/lib/seo";
import { notFound } from "next/navigation";

export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

interface Props {
  params: Promise<{ slug: string }>;
}

export default async function Image({ params }: Props) {
  const project = await getPublicProject((await params).slug);
  if (!project) notFound();

  const { title, category, role, year } = project;
  const context = [role, year].filter(Boolean).join(" • ");
  const tags = (project.tags ?? []).slice(0, 4);

  return new ImageResponse(
    <div
      tw="flex flex-col items-start justify-between w-full h-full p-16"
      style={{
        background: "#0b0b0c",
        color: "#ededec",
      }}
    >
      <div tw="flex items-center gap-3">
        <span
          tw="text-sm uppercase text-gray-400"
          style={{ letterSpacing: "0.2em" }}
        >
          {category}
        </span>
        {project.featured && (
          <span
            tw="text-sm uppercase text-gray-500"
            style={{ letterSpacing: "0.2em" }}
          >
            • Featured
          </span>
        )}
      </div>

      <div tw="flex flex-col gap-4 max-w-4xl">
        <h1 tw="text-6xl font-bold tracking-tight">{title}</h1>
        {context && <p tw="text-2xl text-gray-400">{context}</p>}
        {tags.length > 0 && (
          <div tw="flex flex-wrap gap-3 mt-2">
            {tags.map((tag) => (
              <span
                key={tag}
                tw="px-4 py-1.5 border border-white/15 text-gray-300 text-lg"
              >
                {tag}
              </span>
            ))}
          </div>
        )}
      </div>

      <div tw="flex items-center gap-4 text-lg text-gray-500">
        <span>{siteConfig.name}</span>
        <span tw="text-gray-700">•</span>
        <span>{webUrl(projectPath(project.slug))}</span>
      </div>
    </div>,
    size,
  );
}
