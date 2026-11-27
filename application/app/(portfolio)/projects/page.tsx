import { FadeIn } from "@/components/motion/fade-in";
import { TextReveal } from "@/components/motion/text-reveal";
import { ProjectsExplorer } from "@/components/portfolio/projects-explorer";
import { getPublicProjects } from "@/lib/public-projects";
import {
  breadcrumbJsonLd,
  createMetadata,
  generateJsonLd,
  projectPath,
  siteConfig,
  webUrl,
} from "@/lib/seo";
import type { Metadata } from "next";

const description = `Explore projects by ${siteConfig.name}, including case studies, technologies, and contributions.`;

export const metadata: Metadata = createMetadata({
  title: `Projects | ${siteConfig.name}`,
  description,
  path: "/projects",
});

export default async function ProjectsPage() {
  const projects = await getPublicProjects();

  return (
    <main className="pb-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={generateJsonLd({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "CollectionPage",
              name: `Projects | ${siteConfig.name}`,
              url: webUrl("/projects"),
              description,
              mainEntity: {
                "@type": "ItemList",
                itemListElement: projects.map((project, index) => ({
                  "@type": "ListItem",
                  position: index + 1,
                  url: webUrl(projectPath(project.slug)),
                  name: project.title,
                })),
              },
            },
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Projects", path: "/projects" },
            ]),
          ],
        })}
      />
      <section className="container-shell pt-20 pb-12 md:pt-28">
        <FadeIn>
          <p className="font-mono text-xs tracking-wide text-muted-foreground">
            {String(projects.length).padStart(2, "0")} — Selected works
          </p>
        </FadeIn>
        <TextReveal as="h1" className="mt-6" delay={0.1}>
          <span className="font-heading text-5xl font-semibold text-foreground md:text-7xl">
            Work
          </span>
        </TextReveal>
        <FadeIn delay={0.2} className="mt-6 max-w-2xl">
          <p className="text-lg leading-8 text-muted-foreground">
            {description}
          </p>
        </FadeIn>
      </section>
      <ProjectsExplorer projects={projects} />
    </main>
  );
}
