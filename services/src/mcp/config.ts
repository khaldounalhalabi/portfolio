import { z } from "zod";

export const scopes = ["portfolio:read", "portfolio:propose"];
const settings = z.object({
  MCP_ORIGIN: z
    .string()
    .url()
    .refine((input) => {
      const url = new URL(input);
      return (
        url.origin === input &&
        (url.protocol === "https:" ||
          ["localhost", "127.0.0.1"].includes(url.hostname))
      );
    }, "Use an HTTPS origin without a trailing slash"),
  MCP_DATABASE_URL: z.string().url(),
  MCP_SESSION_SECRET: z.string().min(43),
  MCP_SIGNING_JWK: z
    .string()
    .transform((value) => JSON.parse(value))
    .pipe(
      z
        .object({
          kty: z.literal("RSA"),
          d: z.string(),
          n: z.string(),
          e: z.string(),
          kid: z.string(),
        })
        .passthrough(),
    ),
  PORTFOLIO_OWNER_ID: z.uuid(),
  SUPABASE_PUBLISHABLE_KEY: z.string().min(1),
  MCP_PUBLISH_ENABLED: z.enum(["true", "false"]).default("false"),
  MCP_REDIRECT_URIS: z
    .string()
    .default(
      "https://chatgpt.com/connector_platform_oauth_redirect,http://127.0.0.1:10230/callback",
    )
    .transform((s) => s.split(",").map((u) => u.trim()))
    .pipe(
      z.array(
        z.url().refine((value) => {
          const u = new URL(value);
          return (
            !u.hash &&
            !u.username &&
            !u.password &&
            (u.protocol === "https:" ||
              (u.protocol === "http:" &&
                ["localhost", "127.0.0.1"].includes(u.hostname) &&
                !!u.port))
          );
        }),
      ),
    ),
});

export function mcpConfig(env = process.env) {
  if (env.MCP_ENABLED !== "true") return null;
  try {
    return settings.parse(env);
  } catch (error) {
    const fields =
      error instanceof z.ZodError
        ? error.issues.map((i) => i.path.join("."))
        : ["MCP_SIGNING_JWK"];
    throw new Error("Invalid MCP configuration: " + fields.join(", "));
  }
}
export type Settings = z.infer<typeof settings>;
