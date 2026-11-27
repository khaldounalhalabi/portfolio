import { RichTextContent } from "@/components/portfolio/rich-text-content";
import { webUrl } from "@/lib/seo";
import type Experience from "@/models/Experience";
import { ChevronDown, ExternalLinkIcon } from "lucide-react";

export function ExperienceTimeline({
  experiences,
}: {
  experiences: Experience[];
}) {
  return (
    <div className="mt-16 border-t border-border">
      {experiences.map((experience) => {
        const website = webUrl(experience.company_website);
        return (
          <details key={experience.id} className="group border-b border-border">
            <summary className="grid cursor-pointer list-none items-center gap-4 py-8 md:grid-cols-[1fr_auto] [&::-webkit-details-marker]:hidden">
              <div>
                <h2 className="font-heading text-2xl font-semibold md:text-3xl">
                  {experience.company_name}
                </h2>
                <p className="mt-2 text-muted-foreground">
                  {experience.position}
                </p>
                {experience.location && (
                  <p className="mt-2 text-sm text-muted-foreground">
                    {experience.location}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-4 text-sm text-muted-foreground">
                <span>
                  {experience.from} — {experience.to ?? "Present"}
                </span>
                <ChevronDown
                  aria-hidden
                  className="size-4 transition-transform group-open:rotate-180"
                />
              </div>
            </summary>
            <div className="grid max-w-4xl gap-6 pb-8">
              {experience.company_description && (
                <section>
                  <h3 className="font-heading text-lg font-medium">Company</h3>
                  <RichTextContent
                    className="mt-2"
                    value={experience.company_description}
                  />
                </section>
              )}
              <section>
                <h3 className="font-heading text-lg font-medium">
                  Responsibilities and contributions
                </h3>
                <RichTextContent
                  className="mt-2"
                  value={experience.job_description}
                />
              </section>
              {website && (
                <a
                  href={website}
                  rel="noreferrer"
                  target="_blank"
                  className="inline-flex w-fit items-center gap-2 text-sm underline underline-offset-4"
                >
                  Company website{" "}
                  <ExternalLinkIcon aria-hidden className="size-4" />
                </a>
              )}
            </div>
          </details>
        );
      })}
    </div>
  );
}
