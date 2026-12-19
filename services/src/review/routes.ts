import type { HttpBindings } from "@hono/node-server";
import { createClient } from "@supabase/supabase-js";
import { createHash, createHmac, randomBytes } from "node:crypto";
import { Hono } from "hono";
import { getCookie, setCookie, deleteCookie } from "hono/cookie";
import { bodyLimit } from "hono/body-limit";
import { html } from "hono/html";
import { z } from "zod";
import type { OAuth } from "../auth/oauth.js";
import { config } from "../config.js";
import { Invalid } from "../mcp/content.js";
import type { Requests } from "../mcp/requests.js";
import { page, hidden, login, review } from "./pages.js";

const random = () => randomBytes(32).toString("base64url");
const hash = (token: string) =>
  createHash("sha256").update(token).digest("hex");

export function reviewRoutes(requests: Requests, auth: OAuth) {
  const { db, settings, owner } = requests;
  const secure = settings.MCP_ORIGIN.startsWith("https:");
  const name = secure ? "__Host-portfolio-review" : "dev-review";
  const opts = {
    secure,
    path: "/",
    httpOnly: true,
    sameSite: "Lax" as const,
    maxAge: 900,
  };
  const app = new Hono<{
    Bindings: HttpBindings;
    Variables: { token: string };
  }>();
  app.use("*", bodyLimit({ maxSize: 9 * 1024 * 1024 }));
  app.use("*", async (c, next) => {
    if (!/^\/(review|connect)\//.test(c.req.path)) {
      await next();
      return;
    }
    c.header("Cache-Control", "no-store");
    // Keep Origin on same-origin form posts without sharing the URL across origins.
    c.header("Referrer-Policy", "same-origin");
    c.header("X-Content-Type-Options", "nosniff");
    c.header(
      "Content-Security-Policy",
      `default-src 'none'; style-src 'unsafe-inline'; img-src 'self' ${new URL(config.supabaseUrl).origin}; frame-ancestors 'none'; base-uri 'none'; form-action 'self'`,
    );
    if (
      c.req.header("authorization") ||
      (c.req.method === "POST" &&
        c.req.header("origin") !== settings.MCP_ORIGIN)
    )
      return c.text("Forbidden", 403);
    const cookie = getCookie(c, name);
    const token = (suffix: string) =>
      createHmac("sha256", settings.MCP_SESSION_SECRET)
        .update((cookie ?? "") + ":" + suffix)
        .digest("base64url");
    const session =
      cookie &&
      (
        await db.query(
          "select 1 from portfolio_private.oauth where model='Review' and id=$1 and payload->>'owner'=$2 and expires_at>now() and exists(select from portfolio_private.owner where user_id=$2::text::uuid)",
          [hash(cookie), owner],
        )
      ).rowCount;
    if (!session) {
      if (c.req.method === "GET") {
        const challenge = random();
        setCookie(c, name, challenge, opts);
        return c.html(
          login(
            createHmac("sha256", settings.MCP_SESSION_SECRET)
              .update(challenge + ":" + c.req.path)
              .digest("base64url"),
          ),
        );
      }
      const form = await c.req.parseBody();
      if (
        !cookie ||
        form.csrf !== token(c.req.path) ||
        form.action !== "login" ||
        typeof form.email !== "string" ||
        typeof form.password !== "string"
      )
        return c.text("Session expired. Reload to sign in.", 403);
      const client = createClient(
        config.supabaseUrl,
        settings.SUPABASE_PUBLISHABLE_KEY,
        {
          auth: {
            persistSession: false,
            autoRefreshToken: false,
            detectSessionInUrl: false,
          },
        },
      );
      const { data, error } = await client.auth.signInWithPassword({
        email: form.email,
        password: form.password,
      });
      if (
        error ||
        data.user?.id !== owner ||
        data.user.is_anonymous ||
        !data.user.email_confirmed_at
      )
        return c.text("Owner sign-in failed", 403);
      await client.auth.signOut({ scope: "local" });
      const sid = random();
      await db.query(
        "insert into portfolio_private.oauth values('Review',$1,$2,now()+interval '15 minutes')",
        [hash(sid), { owner }],
      );
      setCookie(c, name, sid, opts);
      return c.redirect(c.req.path, 303);
    }
    c.set("token", token("owner"));
    await next();
    return;
  });
  const sign = (token: string, path: string) =>
    createHmac("sha256", token).update(path).digest("base64url");
  app.post("/review/logout", async (c) => {
    if ((await c.req.parseBody()).csrf !== sign(c.var.token, "logout"))
      return c.text("Forbidden", 403);
    await db.query(
      "delete from portfolio_private.oauth where model='Review' and id=$1",
      [hash(getCookie(c, name)!)],
    );
    deleteCookie(c, name, { path: "/", secure });
    return c.text("Signed out");
  });
  app.get("/review/:id/preview", async (c) => {
    const bytes = await requests.preview(z.uuid().parse(c.req.param("id")));
    return c.body(new Uint8Array(bytes), 200, { "Content-Type": "image/webp" });
  });
  app.on(["GET", "POST"], "/review/:id", async (c) => {
    const r = await requests.get(z.uuid().parse(c.req.param("id")));
    const csrf = sign(c.var.token, r.id + ":" + r.status + ":" + r.digest);
    if (c.req.method === "POST") {
      const form = await c.req.parseBody();
      if (form.csrf !== csrf || typeof form.action !== "string")
        return c.text("Review changed. Reload the page.", 409);
      await requests.decide(
        r,
        form.action,
        form.image instanceof File ? form.image : undefined,
      );
      return c.redirect("/review/" + r.id, 303);
    }
    const events = await db.query(
      "select status,happened_at from portfolio_private.events where request_id=$1 order by happened_at",
      [r.id],
    );
    return c.html(
      review(
        r,
        csrf,
        settings.MCP_PUBLISH_ENABLED === "true",
        sign(c.var.token, "logout"),
        events.rows,
      ),
    );
  });
  app.on(["GET", "POST"], "/connect/:uid", async (c) => {
    const { incoming, outgoing } = c.env;
    const provider = auth.provider;
    const i = await provider.interactionDetails(incoming, outgoing);
    const redirect = String(i.params.redirect_uri);
    if (
      i.uid !== c.req.param("uid") ||
      !settings.MCP_REDIRECT_URIS.includes(redirect) ||
      !["login", "consent"].includes(i.prompt.name)
    )
      return c.text("Invalid authorization request", 403);
    const csrf = sign(c.var.token, i.uid + ":" + i.prompt.name);
    if (c.req.method === "GET")
      return c.html(
        page(
          "Connect your AI client",
          html` <section>
              <p>
                This client may read portfolio content and submit proposals
                within the scopes below. Only you can publish.
              </p>
              <small>Client ID</small><code>${i.params.client_id}</code
              ><small>Return address</small><code>${redirect}</code>
              <small>Requested permissions</small><code>${i.params.scope}</code>
            </section>
            <form method="post">
              ${hidden(csrf)}
              <footer>
                <button name="action" value="deny">Cancel</button>
                <button class="yes" name="action" value="allow">
                  ${i.prompt.name === "login"
                    ? "Continue as owner"
                    : "Allow connection"}
                </button>
              </footer>
            </form>`,
        ),
      );
    const form = await c.req.parseBody();
    if (form.csrf !== csrf) return c.text("Forbidden", 403);
    if (form.action !== "allow")
      return c.redirect(
        await provider.interactionResult(
          incoming,
          outgoing,
          { error: "access_denied" },
          { mergeWithLastSubmission: false },
        ),
        303,
      );
    if (i.prompt.name === "login")
      return c.redirect(
        await provider.interactionResult(
          incoming,
          outgoing,
          { login: { accountId: owner } },
          { mergeWithLastSubmission: false },
        ),
        303,
      );
    if (i.session?.accountId !== owner) return c.text("Forbidden", 403);
    const grant = i.grantId
      ? await provider.Grant.find(i.grantId)
      : new provider.Grant({
          accountId: owner,
          clientId: String(i.params.client_id),
        });
    if (!grant) throw new Invalid("Authorization expired");
    const details = i.prompt.details as {
      missingOIDCScope?: string[];
      missingResourceScopes?: Record<string, string[]>;
    };
    if (details.missingOIDCScope)
      grant.addOIDCScope(details.missingOIDCScope.join(" "));
    for (const [uri, list] of Object.entries(
      details.missingResourceScopes ?? {},
    )) {
      if (uri !== auth.resource) return c.text("Invalid resource", 403);
      grant.addResourceScope(uri, list.join(" "));
    }
    const grantId = await grant.save();
    return c.redirect(
      await provider.interactionResult(
        incoming,
        outgoing,
        { consent: { grantId } },
        { mergeWithLastSubmission: true },
      ),
      303,
    );
  });
  app.onError((err, c) =>
    c.html(
      page(
        "Review unavailable",
        err instanceof Invalid
          ? err.message
          : "Reload the page or request a new link.",
      ),
      409,
    ),
  );
  return app;
}
