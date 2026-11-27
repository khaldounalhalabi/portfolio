import Link from "next/link";

import { FadeIn } from "@/components/motion/fade-in";
import { TextReveal } from "@/components/motion/text-reveal";
import { ExperienceTimeline } from "@/components/portfolio/experience-timeline";
import { RichTextContent } from "@/components/portfolio/rich-text-content";
import { SkillsGrid } from "@/components/portfolio/skills-grid";
import { getPublicProfile, personJsonLd } from "@/lib/public-profile";
import {
  breadcrumbJsonLd,
  createMetadata,
  generateJsonLd,
  personId,
  profilePageJsonLd,
  siteConfig,
  webUrl,
} from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import ExperienceService from "@/services/ExperienceService";
import SkillCategoryService from "@/services/SkillCategoryService";
import type { Metadata } from "next";

export const metadata: Metadata = createMetadata({
  title: `Experience, Education & Skills | ${siteConfig.name}`,
  description: `Explore ${siteConfig.name}'s engineering experience, education, languages, and technical skills.`,
  path: "/experience",
});

export default async function ExperiencePage() {
  const supabase = await createClient();
  const [experienceRows, skillCategories, profile] = await Promise.all([
    ExperienceService.make().setClient(supabase).all(),
    SkillCategoryService.make().setClient(supabase).all(["skills"]),
    getPublicProfile(),
  ]);
  const experiences = experienceRows.sort((a, b) =>
    b.from.localeCompare(a.from),
  );

  return (
    <main>
      <script
        type="application/ld+json"
        dangerouslySetInnerHTML={generateJsonLd({
          "@context": "https://schema.org",
          "@graph": [
            profilePageJsonLd("/experience", `Experience | ${siteConfig.name}`),
            {
              ...personJsonLd(profile),
              "@id": personId,
              knowsAbout: [
                ...new Set(
                  skillCategories.flatMap((group) => [
                    group.name,
                    ...(group.skills ?? []).map((skill) => skill.name),
                  ]),
                ),
              ],
              worksFor: experiences
                .filter((experience) => !experience.to)
                .map((experience) => ({
                  "@type": "Organization",
                  name: experience.company_name,
                  url: webUrl(experience.company_website),
                })),
            },
            breadcrumbJsonLd([
              { name: "Home", path: "/" },
              { name: "Experience", path: "/experience" },
            ]),
          ],
        })}
      />

      <section className="border-b border-border">
        <div className="container-shell py-20 md:py-28">
          <FadeIn>
            <p className="font-mono text-xs tracking-wide text-muted-foreground">
              01 — Career
            </p>
          </FadeIn>
          <TextReveal as="h1" className="mt-6" delay={0.1}>
            <span className="font-heading text-5xl font-semibold text-foreground md:text-7xl">
              Experience
            </span>
          </TextReveal>
          <FadeIn delay={0.2} className="mt-6 max-w-2xl">
            <p className="text-lg leading-8 text-muted-foreground">
              A timeline of roles that shaped my approach to building reliable,
              scalable systems and working effectively across teams. Select any
              row for the full story.
            </p>
          </FadeIn>

          <ExperienceTimeline experiences={experiences} />
        </div>
      </section>

      {(profile.education || profile.languages) && (
        <section className="border-b border-border">
          <div className="container-shell grid gap-12 py-16 md:grid-cols-2">
            {profile.education && (
              <div>
                <h2 className="font-heading text-2xl font-semibold">
                  Education
                </h2>
                <RichTextContent className="mt-4" value={profile.education} />
              </div>
            )}
            {profile.languages && (
              <div>
                <h2 className="font-heading text-2xl font-semibold">
                  Languages
                </h2>
                <p className="mt-4 text-muted-foreground">
                  {profile.languages}
                </p>
              </div>
            )}
          </div>
        </section>
      )}

      <section id="skills" className="border-b border-border">
        <div className="container-shell py-20 md:py-28">
          <div className="flex items-baseline justify-between gap-6">
            <div className="flex items-baseline gap-4">
              <span className="font-mono text-xs text-muted-foreground tabular-nums">
                02
              </span>
              <h2 className="font-heading text-sm font-medium tracking-wide text-foreground uppercase">
                Skills &amp; tech
              </h2>
            </div>
            <Link
              href="/projects"
              className="hidden font-mono text-xs text-muted-foreground transition-colors hover:text-foreground sm:inline-flex"
            >
              View projects ↗
            </Link>
          </div>
          <SkillsGrid skillCategories={skillCategories} />
        </div>
      </section>
    </main>
  );
}
