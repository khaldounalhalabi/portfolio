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

  async headers() {
    return [
      {
        source: "/dashboard/acquisition/:path*",
        headers: [
          {
            key: "Cache-Control",
            value: "private, no-store, max-age=0, must-revalidate",
          },
          { key: "Referrer-Policy", value: "no-referrer" },
          { key: "X-Robots-Tag", value: "noindex, nofollow, nosnippet" },
        ],
      },
    ];
  },

  async redirects() {
    const canonicalHost = new URL(siteUrl).hostname;
    // Vercel manages redirects between the current apex and www domains.
    const legacyHosts = ["khaldoun.site", "www.khaldoun.site"];

    return legacyHosts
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
