import type { Metadata } from "next";

export const siteConfig = {
  name: "Khaldoun Alhalabi",
  shortName: "Khaldoun",
  jobTitle: "Full-Stack Architect & Engineering Leader",
  defaultDescription:
    "Portfolio of Khaldoun Alhalabi, with project case studies, engineering experience, and technical skills.",
  url: (
    process.env.NEXT_PUBLIC_SITE_URL || "https://khaldounalhalabi.com"
  ).replace(/\/$/, ""),
} as const;

export function webUrl(value?: string | null) {
  if (!value?.trim()) return undefined;

  try {
    const url = new URL(value, siteConfig.url);
    if (!["http:", "https:"].includes(url.protocol)) return undefined;
    return url.href;
  } catch {
    return undefined;
  }
}

export function projectPath(slug: string) {
  return `/projects/${encodeURIComponent(slug)}`;
}

export function createMetadata({
  title,
  description,
  path,
  image,
}: {
  title: string;
  description: string;
  path: string;
  image?: string;
}): Metadata {
  const images = [{ url: image ?? "/opengraph-image", alt: title }];
  return {
    title: { absolute: title },
    description,
    alternates: { canonical: path },
    openGraph: {
      title,
      description,
      url: path,
      siteName: siteConfig.name,
      locale: "en_US",
      type: "website",
      images,
    },
    twitter: { card: "summary_large_image", title, description, images },
  };
}

export function generateJsonLd(script: Record<string, unknown>) {
  // Escape script delimiters in values originating in the dashboard.
  return { __html: JSON.stringify(script).replace(/</g, "\\u003c") };
}

export const personId = `${siteConfig.url}/#person`;
export const websiteId = `${siteConfig.url}/#website`;

export function profilePageJsonLd(path: string, name: string) {
  return {
    "@type": "ProfilePage",
    url: webUrl(path),
    name,
    mainEntity: { "@id": personId },
    isPartOf: { "@id": websiteId },
  };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]) {
  return {
    "@type": "BreadcrumbList",
    itemListElement: items.map((item, index) => ({
      "@type": "ListItem",
      position: index + 1,
      name: item.name,
      item: webUrl(item.path),
    })),
  };
}
