import { Hono } from "hono";
import { zValidator } from "@hono/zod-validator";
import { z } from "zod";
import { apiKeyMiddleware } from "../middleware/apiKey.middleware.js";
import { ProjectImages, publicUrl } from "../services/project-image.service.js";

const projects = new Hono();
projects.post(
  "/screenshot",
  apiKeyMiddleware,
  zValidator("json", z.strictObject({ projectUrl: publicUrl })),
  async (c) => {
    const images = new ProjectImages();
    try {
      const data = await images.capture(c.req.valid("json").projectUrl);
      return c.json({ imageUrl: await images.upload(data) });
    } catch {
      return c.json({ error: "Could not capture or upload screenshot" }, 502);
    }
  },
);
export default projects;
