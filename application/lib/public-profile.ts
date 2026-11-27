import "server-only";

import Setting from "@/enums/SiteSettingKeyEnum";
import { stripRichText } from "@/lib/rich-text";
import { personId, siteConfig, webUrl } from "@/lib/seo";
import { createClient } from "@/lib/supabase/server";
import { cache } from "react";

const socialSettings = [
  ["LinkedIn", Setting.LINKED_IN],
  ["GitHub", Setting.GITHUB],
  ["GitLab", Setting.GITLAB],
  ["Stack Overflow", Setting.STACKOVERFLOW],
  ["Telegram", Setting.TELEGRAM],
  ["WhatsApp", Setting.WHATSAPP],
] as const;

export const getPublicProfile = cache(async () => {
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("site_settings")
    .select("key,value")
    .in("key", [
      Setting.HERO_SENTENCE_UNDER_NAME,
      Setting.HERO_PARAGRAPH,
      Setting.HERO_SKILLS,
      Setting.EDUCATION,
      Setting.LANGUAGES,
      Setting.EMAIL,
      Setting.LOCATION,
      Setting.RESUME_LINK,
      ...socialSettings.map(([, key]) => key),
    ]);
  if (error) throw error;

  const settings = new Map(data.map(({ key, value }) => [key, value]));
  const readText = (key: Setting) => {
    const value = settings.get(key);
    return typeof value === "string" ? value.trim() : "";
  };
  const role =
    readText(Setting.HERO_SENTENCE_UNDER_NAME) || siteConfig.jobTitle;
  const summary = readText(Setting.HERO_PARAGRAPH);
  const skills = settings.get(Setting.HERO_SKILLS);
  return {
    role,
    summary,
    title: `${siteConfig.name} | ${role}`,
    description: stripRichText(summary) || siteConfig.defaultDescription,
    heroSkills: Array.isArray(skills)
      ? skills.filter(
          (skill): skill is string =>
            typeof skill === "string" && !!skill.trim(),
        )
      : [],
    education: readText(Setting.EDUCATION),
    languages: stripRichText(readText(Setting.LANGUAGES)),
    email: readText(Setting.EMAIL),
    location: readText(Setting.LOCATION),
    resumeUrl: webUrl(readText(Setting.RESUME_LINK)),
    socials: socialSettings.flatMap(([label, key]) => {
      const url = webUrl(readText(key));
      return url ? [{ label, url }] : [];
    }),
  };
});

export function personJsonLd(
  profile: Awaited<ReturnType<typeof getPublicProfile>>,
) {
  return {
    "@id": personId,
    "@type": "Person",
    name: siteConfig.name,
    url: siteConfig.url,
    jobTitle: profile.role,
    description: profile.description,
    email: profile.email || undefined,
    sameAs: profile.socials.map(({ url }) => url),
    knowsAbout: profile.heroSkills,
    knowsLanguage: profile.languages
      .split(",")
      .map((language) => language.trim())
      .filter(Boolean),
  };
}
