import {
  crawlerTextResponse,
  portfolioCrawlerText,
} from "@/lib/portfolio-crawler-text";

export const dynamic = "force-dynamic";

export async function GET() {
  return crawlerTextResponse(await portfolioCrawlerText(true));
}
