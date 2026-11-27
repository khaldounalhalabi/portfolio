import { getPublicProfile } from "@/lib/public-profile";
import { siteConfig } from "@/lib/seo";
import { ImageResponse } from "next/og";

export const alt = `${siteConfig.name} portfolio`;
export const size = { width: 1200, height: 630 };
export const contentType = "image/png";

export default async function Image() {
  const profile = await getPublicProfile();

  return new ImageResponse(
    <div
      tw="flex h-full w-full flex-col justify-between p-16"
      style={{ background: "#0b0b0c", color: "#ededec" }}
    >
      <div tw="text-2xl text-gray-400">Projects, Experience &amp; Skills</div>
      <div tw="flex flex-col">
        <h1 tw="text-7xl font-bold">{siteConfig.name}</h1>
        <p tw="text-4xl text-gray-300">{profile.role}</p>
      </div>
      <div tw="text-xl text-gray-400">{siteConfig.url}</div>
    </div>,
    size,
  );
}
