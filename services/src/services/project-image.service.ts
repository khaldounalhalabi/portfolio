import { randomUUID } from "node:crypto";
import { isIP } from "node:net";
import { Client, TakeOptions } from "screenshotone-api-sdk";
import sharp from "sharp";
import { z } from "zod";
import { SupabaseService } from "./supabase.service.js";

export const imagePath = z
  .string()
  .regex(/^projects\/[a-zA-Z0-9_-]+\.(?:png|webp|jpe?g|avif)$/i);
export const publicUrl = z
  .string()
  .trim()
  .max(2048)
  .url()
  .refine((value) => {
    if (!URL.canParse(value)) return false;
    const { protocol, hostname, username, password } = new URL(value);
    return (
      ["http:", "https:"].includes(protocol) &&
      !username &&
      !password &&
      !isIP(hostname) &&
      /^[a-z0-9.-]+\.[a-z]{2,}$/.test(hostname) &&
      !/\.(?:localhost|local|internal|test|invalid)$/.test(hostname)
    );
  }, "Expected a public HTTP(S) URL");

export function usesImage(projectUrl: string, imageUrl: string) {
  return projectUrl.split(/[?#]/, 1)[0] === imageUrl;
}

export class ProjectImages {
  private bucket =
    SupabaseService.make().client.storage.from("portfolio-images");

  url(path: string) {
    return this.bucket.getPublicUrl(imagePath.parse(path)).data.publicUrl;
  }

  async list() {
    const images = [];
    for (let offset = 0; ; offset += 100) {
      const { data, error } = await this.bucket.list("projects", {
        limit: 100,
        offset,
        sortBy: { column: "name", order: "asc" },
      });
      if (error) throw error;
      for (const file of data) {
        const path = "projects/" + file.name;
        if (imagePath.safeParse(path).success && file.id) {
          images.push({
            path,
            url: this.url(path),
            version: file.id + ":" + file.updated_at,
          });
        }
      }
      if (data.length < 100) return images;
    }
  }

  async normalize(bytes: Buffer) {
    if (!bytes.length || bytes.length > 8 * 1024 * 1024)
      throw new Error("Image exceeds limit");
    const image = sharp(bytes, { limitInputPixels: 24_000_000 });
    const { format, pages } = await image.metadata();
    if (!["png", "jpeg", "webp", "heif"].includes(format) || (pages ?? 1) !== 1)
      throw new Error("Unsupported image");
    return image
      .rotate()
      .resize({
        width: 2560,
        height: 2560,
        fit: "inside",
        withoutEnlargement: true,
      })
      .webp({ quality: 90 })
      .toBuffer();
  }

  async capture(url: string) {
    const {
      SCREENSHOTONE_ACCESS_KEY: access,
      SCREENSHOTONE_SECRET_KEY: secret,
    } = process.env;
    if (!access || !secret) throw new Error("ScreenshotOne is not configured");
    const options = TakeOptions.url(publicUrl.parse(url))
      .delay(3)
      .blockAds(true)
      .format("webp")
      .viewportWidth(1280)
      .viewportHeight(720);
    const signed = await new Client(access, secret).generateSignedTakeURL(
      options,
    );
    const response = await fetch(signed, {
      signal: AbortSignal.timeout(60000),
      redirect: "error",
    });
    if (
      !response.ok ||
      !response.headers.get("content-type")?.startsWith("image/")
    )
      throw new Error("Capture failed");
    return this.normalize(Buffer.from(await response.arrayBuffer()));
  }

  async upload(bytes: Buffer, path = "projects/" + randomUUID() + ".webp") {
    const { error } = await this.bucket.upload(imagePath.parse(path), bytes, {
      contentType: "image/webp",
      upsert: false,
    });
    if (error) throw error;
    return this.url(path);
  }

  async remove(path: string) {
    const { error } = await this.bucket.remove([imagePath.parse(path)]);
    if (error) throw error;
  }
}
