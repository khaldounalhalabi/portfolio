import Link from "next/link";
import { notFound } from "next/navigation";

import { FadeIn } from "@/components/motion/fade-in";
import { StaggerContainer, StaggerItem } from "@/components/motion/stagger";
import { TextReveal } from "@/components/motion/text-reveal";
import { PortfolioIcon } from "@/components/portfolio/portfolio-icons";
import { ProjectMedia } from "@/components/portfolio/project-media";
import { RichTextContent } from "@/components/portfolio/rich-text-content";
import { getPublicProfile, personJsonLd } from "@/lib/public-profile";
import { getPublicProject, projectTechnologies } from "@/lib/public-projects";
import { hasRichTextContent, stripRichText } from "@/lib/rich-text";
import {
  breadcrumbJsonLd,
  createMetadata,
  generateJsonLd,
  personId,
  projectPath,
  siteConfig,
  webUrl,
} from "@/lib/seo";
import { ArrowUpRight, ExternalLinkIcon } from "lucide-react";
import type { Metadata } from "next";

type Props = { params: Promise<{ slug: string }> };

export async function generateMetadata({ params }: Props): Promise<Metadata> {
  const project = await getPublicProject((await params).slug);
  if (!project) notFound();

  const description =
    stripRichText(project.description) ||
    stripRichText(project.long_description);
  const path = projectPath(project.slug);
  return createMetadata({
    title: `${project.title} | ${siteConfig.name}`,
    description,
    path,
    image: `${path}/social-preview.png`,
  });
}

export default async function ProjectDetailPage({ params }: Props) {
  const project = await getPublicProject((await params).slug);
  if (!project) notFound();

  const profile = await getPublicProfile();
  const techStack = projectTechnologies(project);
  const path = projectPath(project.slug);
  const projectUrl = webUrl(project.project_url);
  const hasProblem = hasRichTextContent(project.problem);
  const hasSolution = hasRichTextContent(project.solution);
  const meta = [
    ...(project.role ? [{ label: "Role", value: project.role }] : []),
    ...(project.year ? [{ label: "Year", value: project.year }] : []),
    ...(project.category
      ? [{ label: "Category", value: project.category }]
      : []),
    ...(project.employer
      ? [{ label: "Employer", value: project.employer }]
      : []),
  ];

  return (
    <main className="pb-24">
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={generateJsonLd({
          "@context": "https://schema.org",
          "@graph": [
            {
              "@type": "CreativeWork",
              "@id": `${webUrl(path)}#project`,
              name: project.title,
              url: webUrl(path),
              description: stripRichText(project.description),
              abstract: stripRichText(project.long_description) || undefined,
              genre: project.category || undefined,
              image: webUrl(project.image_url),
              dateCreated: project.created_at,
              dateModified: project.updated_at,
              keywords: project.tags,
              contributor: project.role ? { "@id": personId } : undefined,
            },
            personJsonLd(profile),
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Projects", path: "/projects" },
              { name: project.title, path },
            ]),
          ],
        })}
      />

      {/* Header */}
      <section className="border-b border-border">
        <div className="container-shell pt-16 pb-12 md:pt-20">
          <FadeIn>
            <div className="flex items-center gap-3 font-mono text-xs text-muted-foreground">
              <Link href="/projects" className="hover:text-foreground">
                Work
              </Link>
              <span className="text-border">/</span>
              <span className="text-foreground">{project.category}</span>
            </div>
          </FadeIn>

          <TextReveal as="h1" className="mt-8 max-w-4xl" delay={0.05}>
            <span className="font-heading text-4xl font-semibold tracking-tight break-words text-foreground md:text-6xl lg:text-7xl">
              {project.title}
            </span>
          </TextReveal>

          <FadeIn delay={0.15} className="mt-8 max-w-3xl">
            <div className="text-lg leading-8 text-muted-foreground">
              <RichTextContent
                value={project.description || project.long_description}
              />
            </div>
          </FadeIn>

          {projectUrl && (
            <FadeIn delay={0.2}>
              <Link
                href={projectUrl}
                rel="noreferrer"
                target="_blank"
                className="group mt-8 inline-flex items-center gap-2 bg-foreground px-6 py-3 font-mono text-sm text-background transition-opacity hover:opacity-90"
              >
                Visit live project
                <ExternalLinkIcon className="h-4 w-4" />
              </Link>
            </FadeIn>
          )}

          {/* Meta row */}
          {meta.length > 0 && (
            <FadeIn delay={0.25}>
              <dl className="mt-12 grid grid-cols-2 gap-px border border-border bg-border sm:grid-cols-4">
                {meta.map((item) => (
                  <div key={item.label} className="bg-background p-5">
                    <dt className="font-mono text-[10px] tracking-wide text-muted-foreground uppercase">
                      {item.label}
                    </dt>
                    <dd className="mt-2 font-heading text-lg text-foreground">
                      {item.value}
                    </dd>
                  </div>
                ))}
              </dl>
            </FadeIn>
          )}
        </div>
      </section>

      {/* Media */}
      <section className="border-b border-border">
        <div className="container-shell py-12 md:py-16">
          <FadeIn>
            <div className="relative aspect-video overflow-hidden border border-border">
              <ProjectMedia
                imageUrl={project.image_url}
                title={project.title}
                priority
              />
            </div>
          </FadeIn>
        </div>
      </section>

      {(hasProblem || hasSolution) && (
        <section className="border-b border-border">
          <div className="container-shell grid gap-x-12 gap-y-8 py-12 md:grid-cols-2 md:py-16">
            {hasProblem && (
              <div>
                <h2 className="font-mono text-xs tracking-wide text-muted-foreground uppercase">
                  The problem
                </h2>
                <RichTextContent value={project.problem} className="mt-6" />
              </div>
            )}
            {hasSolution && (
              <div>
                <h2 className="font-mono text-xs tracking-wide text-muted-foreground uppercase">
                  The solution
                </h2>
                <RichTextContent value={project.solution} className="mt-6" />
              </div>
            )}
          </div>
        </section>
      )}

      {/* Overview */}
      {hasRichTextContent(project.long_description) ? (
        <section className="border-b border-border">
          <div className="container-shell py-16">
            <h2 className="font-mono text-xs tracking-wide text-muted-foreground uppercase">
              Overview
            </h2>
            <FadeIn className="mt-6 max-w-3xl">
              <RichTextContent value={project.long_description} />
            </FadeIn>
          </div>
        </section>
      ) : null}

      {project.tags.length > 0 && (
        <section className="border-b border-border">
          <div className="container-shell py-8">
            <h2 className="font-mono text-xs tracking-wide text-muted-foreground uppercase">
              Project topics
            </h2>
            <ul className="mt-4 flex flex-wrap gap-3 text-sm text-muted-foreground">
              {project.tags.map((tag, index) => (
                <li key={`${tag}-${index}`}>{tag}</li>
              ))}
            </ul>
          </div>
        </section>
      )}

      {/* Tech stack */}
      {techStack.length ? (
        <section className="border-b border-border">
          <div className="container-shell py-16">
            <div className="flex items-baseline gap-4">
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {String(techStack.length).padStart(2, "0")}
              </span>
              <h2 className="font-heading text-sm font-medium tracking-wide text-foreground uppercase">
                Engineered with
              </h2>
            </div>
            <StaggerContainer
              className="mt-10 grid grid-cols-1 gap-5 bg-background sm:grid-cols-2 xl:grid-cols-4"
              staggerDelay={0.05}
            >
              {techStack.map((tech) => (
                <StaggerItem key={`${project.id}-${tech.name}`}>
                  <div className="group flex h-full flex-col border border-border bg-background p-6 shadow-md transition-colors hover:bg-surface-container-low">
                    <PortfolioIcon
                      name={tech.icon}
                      className="h-6 w-6 text-foreground"
                    />
                    <h3 className="mt-5 font-heading text-lg font-semibold text-foreground">
                      {tech.name}
                    </h3>
                    <p className="mt-2 text-sm leading-6 text-muted-foreground">
                      {tech.description}
                    </p>
                  </div>
                </StaggerItem>
              ))}
            </StaggerContainer>
          </div>
        </section>
      ) : null}

      {/* Features */}
      {project.features.length ? (
        <section className="border-b border-border">
          <div className="container-shell py-16">
            <div className="flex items-baseline gap-4">
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                {String(project.features.length).padStart(2, "0")}
              </span>
              <h2 className="font-heading text-sm font-medium tracking-wide text-foreground uppercase">
                Key outcomes
              </h2>
            </div>
            <StaggerContainer
              className="mt-10 border-t border-border"
              staggerDelay={0.06}
            >
              {project.features.map((feature, index) => (
                <StaggerItem key={`${project.id}-feature-${index}`}>
                  <div className="flex gap-6 border-b border-border py-6">
                    <span className="font-mono text-xs text-muted-foreground tabular-nums">
                      {String(index + 1).padStart(2, "0")}
                    </span>
                    <p className="text-base leading-8 text-foreground/90">
                      {feature}
                    </p>
                  </div>
                </StaggerItem>
              ))}
            </StaggerContainer>
          </div>
        </section>
      ) : null}

      {/* CTA */}
      <section className="container-shell py-20">
        <FadeIn>
          <div className="flex flex-col items-start justify-between gap-8 border border-border p-10 md:flex-row md:items-center md:p-14">
            <h2 className="max-w-xl font-heading text-3xl font-semibold text-foreground md:text-4xl">
              Have a system worth building carefully?
            </h2>
            <div className="flex flex-col gap-3 sm:flex-row">
              <Link
                href="/contact"
                className="group inline-flex items-center justify-center gap-2 bg-foreground px-6 py-3 font-mono text-sm text-background transition-opacity hover:opacity-90"
              >
                Get in touch
                <ArrowUpRight className="h-4 w-4 transition-transform group-hover:translate-x-0.5 group-hover:-translate-y-0.5" />
              </Link>
              <Link
                href="/projects"
                className="inline-flex items-center justify-center border border-border px-6 py-3 font-mono text-sm text-foreground transition-colors hover:bg-surface-container-low"
              >
                More projects
              </Link>
            </div>
          </div>
        </FadeIn>
      </section>
    </main>
  );
}
