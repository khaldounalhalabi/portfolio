import type { NextConfig } from "next";

const siteUrl = new URL(
  process.env.NEXT_PUBLIC_SITE_URL || "https://khaldounalhalabi.com",
).origin;
const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;

const remotePatterns = [];

if (supabaseUrl) {
  const url = new URL(supabaseUrl);

  remotePatterns.push({
    protocol: url.protocol.replace(":", "") as "http" | "https",
    hostname: url.hostname,
    port: url.port || undefined,
    pathname: "/storage/v1/object/public/**",
  });
}

const nextConfig: NextConfig = {
  // Include metadata in the initial HTML for clients that do not run JavaScript.
  htmlLimitedBots: /.*/,
  images: {
    remotePatterns,
  },

  async redirects() {
    const canonicalHost = new URL(siteUrl).hostname;
    const aliases = [
      "khaldoun.site",
      "www.khaldoun.site",
      "www.khaldounalhalabi.com",
      "khaldounalhalabi.com",
    ];

    return aliases
      .filter((host) => host !== canonicalHost)
      .map((value) => ({
        source: "/:path*",
        has: [{ type: "host", value }],
        destination: `${siteUrl}/:path*`,
        statusCode: 301,
      }));
  },
  turbopack:
    process.env.NODE_ENV === "development"
      ? {
          resolveAlias: {
            "lucide-react/dynamic": "./lib/lucide-dynamic-stub.tsx",
          },
        }
      : undefined,
};

export default nextConfig;
