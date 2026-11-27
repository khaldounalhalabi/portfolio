import "server-only";

import { getPublicProfile } from "@/lib/public-profile";
import { getPublicProjects, projectTechnologies } from "@/lib/public-projects";
import { stripRichText } from "@/lib/rich-text";
import { projectPath, siteConfig, webUrl } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import ExperienceService from "@/services/ExperienceService";
import SkillCategoryService from "@/services/SkillCategoryService";

function section(label: string, value?: string | null) {
  const text = stripRichText(value);
  return text ? [`**${label}:** ${text}`, ""] : [];
}

export async function portfolioCrawlerText(full = false) {
  const [profile, projects] = await Promise.all([
    getPublicProfile(),
    getPublicProjects(),
  ]);
  const lines = [
    `# ${siteConfig.name}`,
    "",
    `> ${profile.role}. ${profile.description}`,
    "",
    "## Portfolio",
    "",
    `- [Home](${siteConfig.url}/)`,
    `- [Projects](${siteConfig.url}/projects)`,
    `- [Experience, education, and skills](${siteConfig.url}/experience)`,
    `- [Contact](${siteConfig.url}/contact)`,
    ...(profile.resumeUrl ? [`- [Resume PDF](${profile.resumeUrl})`] : []),
    ...(!full
      ? [`- [Full portfolio text](${siteConfig.url}/llms-full.txt)`]
      : []),
    "",
    "## Profile",
    "",
    ...section("Location", profile.location),
    ...section("Languages", profile.languages),
    ...section("Education", profile.education),
    ...section("Core skills", profile.heroSkills.join(", ")),
    ...(profile.email ? [`- Email: ${profile.email}`] : []),
    ...profile.socials.map(({ label, url }) => `- [${label}](${url})`),
    "",
    "## Projects",
    "",
  ];

  for (const project of projects) {
    const url = webUrl(projectPath(project.slug));
    const summary = stripRichText(project.description);
    if (!full) {
      lines.push(
        `- [${project.title}](${url})${summary ? `: ${summary}` : ""}`,
      );
      continue;
    }
    lines.push(
      `### ${project.title}`,
      "",
      `Portfolio page: ${url}`,
      "",
      ...section("Live project", webUrl(project.project_url)),
      ...section("Summary", project.description),
      ...section("Overview", project.long_description),
      ...section("Category", project.category),
      ...section("Role", project.role),
      ...section("Employer", project.employer),
      ...section("Year", project.year),
      ...section("Problem", project.problem),
      ...section("Solution", project.solution),
      ...section("Topics", project.tags.join(", ")),
    );
    if (project.features.length) {
      lines.push(
        "**Features**",
        "",
        ...project.features.map((feature) => `- ${stripRichText(feature)}`),
        "",
      );
    }
    const technologies = projectTechnologies(project);
    if (technologies.length) {
      lines.push(
        "**Technologies**",
        "",
        ...technologies.map(({ name, description }) => {
          const detail = stripRichText(description);
          return `- ${name}${detail ? `: ${detail}` : ""}`;
        }),
        "",
      );
    }
  }

  if (full) {
    const supabase = await createClient();
    const [experiences, categories] = await Promise.all([
      ExperienceService.make().setClient(supabase).all(),
      SkillCategoryService.make().setClient(supabase).all(["skills"]),
    ]);

    lines.push("", "## Experience", "");
    for (const experience of experiences.sort((a, b) =>
      b.from.localeCompare(a.from),
    )) {
      lines.push(
        `### ${experience.position} at ${experience.company_name}`,
        "",
        ...section(
          "Period",
          `${experience.from} to ${experience.to ?? "Present"}`,
        ),
        ...section("Location", experience.location),
        ...section("Company website", webUrl(experience.company_website)),
        ...section("Company", experience.company_description),
        ...section(
          "Responsibilities and contributions",
          experience.job_description,
        ),
      );
    }

    lines.push("## Skills", "");
    for (const category of categories.sort((a, b) =>
      a.name.localeCompare(b.name),
    )) {
      lines.push(
        `### ${category.name}`,
        "",
        ...section("Focus", category.description),
        ...(category.skills ?? []).map(({ name }) => `- ${name}`),
        "",
      );
    }
  }

  return lines.join("\n").trimEnd() + "\n";
}

export function crawlerTextResponse(content: string) {
  return new Response(content, {
    headers: {
      "Content-Type": "text/plain; charset=utf-8",
      "Cache-Control": "public, max-age=0, must-revalidate",
    },
  });
}
