import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { PGlite } from "@electric-sql/pglite";
import { readFileSync, readdirSync } from "node:fs";
import {
  generateKeyPairSync,
  randomUUID,
  randomBytes,
  createHash,
} from "node:crypto";
import { createServer } from "node:http";
import { getRequestListener } from "@hono/node-server";
import type { Pool } from "pg";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { mcpConfig } from "../src/mcp/config.js";

const owner = randomUUID(),
  other = randomUUID();
const db = new PGlite();
const pool = {
  query: async (sql: string, params: unknown[] = []) => {
    const result = await db.query(sql, params);
    return { ...result, rowCount: result.affectedRows || result.rows.length };
  },
} as Pool;
const env = {
  ...process.env,
  PORTFOLIO_OWNER_ID: owner,
  MCP_ENABLED: "true",
  MCP_PUBLISH_ENABLED: "true",
  MCP_ORIGIN: "http://localhost:3001",
  MCP_DATABASE_URL: "postgres://localhost/example",
  MCP_SIGNING_JWK: JSON.stringify({
    ...generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey.export({
      format: "jwk",
    }),
    kid: "test",
  }),
  MCP_SESSION_SECRET: randomBytes(48).toString("base64url"),
  SUPABASE_PUBLISHABLE_KEY: "test",
};
const settings = mcpConfig(env)!;
const mockAuth = createServer(async (req, res) => {
  res.setHeader("Content-Type", "application/json");
  if (req.url?.startsWith("/auth/v1/token")) {
    let body = "";
    for await (const chunk of req) body += chunk;
    const userId =
      JSON.parse(body).email === "owner@example.com" ? owner : other;
    res.end(
      JSON.stringify({
        access_token: "test",
        refresh_token: "refresh",
        token_type: "bearer",
        expires_in: 3600,
        user: { id: userId, email_confirmed_at: "2026-01-01" },
      }),
    );
  } else res.end("{}");
});
async function listen(server: ReturnType<typeof createServer>) {
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
  return "http://127.0.0.1:" + (server.address() as { port: number }).port;
}
Object.assign(process.env, {
  SUPABASE_URL: await listen(mockAuth),
  SUPABASE_SERVICE_ROLE_KEY: "test",
  API_KEY: "test",
  SMTP_HOST: "example.com",
  SMTP_USER: "test",
  SMTP_PASSWORD: "test",
  CONTACT_FROM_ADDRESS: "a@example.com",
  CONTACT_TO_ADDRESS: "b@example.com",
});
const { Requests } = await import("../src/mcp/requests.js");
const { batch } = await import("../src/mcp/content.js");
const { oauth } = await import("../src/auth/oauth.js");
const { mcpRoutes } = await import("../src/mcp/server.js");
const { createApp } = await import("../src/app.js");
const { ProjectImages } =
  await import("../src/services/project-image.service.js");
const requests = new Requests(pool, settings);
const portfolio = requests.portfolio;
const directory = new URL("../../supabase/migrations/", import.meta.url);
before(async () => {
  await db.exec(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create schema storage;
    create table auth.users(id uuid primary key, raw_app_meta_data jsonb,email_confirmed_at timestamptz);
    insert into auth.users values ('${owner}','{"portfolio_owner":true}',now()),('${other}','{}',now());
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid',true)::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select '{}'::jsonb$$;
    create table storage.buckets(id text primary key,name text,public boolean);
    create table storage.objects(id uuid,bucket_id text);alter table storage.objects enable row level security;
    grant usage on schema storage to authenticated;grant all on storage.objects to authenticated;`);
  for (const name of readdirSync(directory).sort()) {
    if (name.includes("pgcrypto")) continue;
    await db.exec(readFileSync(new URL(name, directory), "utf8"));
  }
  await db.exec("set role portfolio_mcp");
});
after(async () => {
  mockAuth.close();
  await db.close();
});

async function submit(changes: unknown[]) {
  const steps = await portfolio.prepare(batch.parse(changes));
  return requests.get(
    (await requests.submit("client", "Test", { kind: "batch", steps })).id,
  );
}
test("owner RLS, public reads, private records and storage", async () => {
  await db.exec(`reset role; set role authenticated;set test.uid='${other}'`);
  await assert.rejects(
    db.exec("insert into skills(name) values ('x')"),
    /row-level/,
  );
  await assert.rejects(
    db.exec(
      "insert into storage.objects(bucket_id) values ('portfolio-images')",
    ),
    /row-level/,
  );
  await assert.rejects(
    db.exec("select * from portfolio_private.requests"),
    /permission denied/,
  );
  await db.exec(`set test.uid='${owner}';insert into storage.objects(bucket_id) values ('portfolio-images');
    insert into site_settings(key,structure,value) values ('email','{"type":"string"}','"old@example.com"');
    reset role;set role anon;select * from site_settings;`);
  await assert.rejects(
    db.exec("delete from site_settings"),
    /permission denied/,
  );
  await db.exec("reset role;set role portfolio_mcp");
});
test("proposals, atomic publish, cascade preview, reviewed undo and replay prevention", async () => {
  const r = await submit([
    { op: "setting", key: "email", value: "new@example.com" },
    {
      op: "create",
      table: "skill_categories",
      data: { name: "Back end", icon: "code", description: "Languages" },
    },
  ]);
  assert.equal(
    (await portfolio.rows("site_settings")).find((s) => s.key === "email")!
      .value,
    "old@example.com",
  );
  await requests.decide(r, "approve");
  assert.equal((await requests.get(r.id)).status, "applied");
  await assert.rejects(requests.decide(r, "approve"));
  const category = (await portfolio.rows("skill_categories"))[0];
  const skill = await submit([
    {
      op: "create",
      table: "skills",
      data: { name: "PHP", skill_category_id: category.id },
    },
  ]);
  await requests.decide(skill, "approve");
  const remove = await submit([
    { op: "delete", table: "skill_categories", id: category.id },
  ]);
  assert.equal(
    remove.payload.kind === "batch" && remove.payload.steps.length,
    2,
  );
  await requests.decide(remove, "approve");
  assert.equal((await portfolio.rows("skills")).length, 0);
  const undo = await requests.undo("client", remove.id);
  assert.equal((await portfolio.rows("skills")).length, 0);
  await requests.decide(await requests.get(undo.id), "approve");
  assert.equal((await portfolio.rows("skills"))[0].name, "PHP");
  await assert.rejects(requests.undo("client", r.id));
});
test("stale edits roll back the entire batch, expiry and rejection never publish", async () => {
  const edit = { op: "setting", key: "email", value: "stale@example.com" };
  const r = await submit([
    {
      op: "create",
      table: "projects",
      data: { title: "Demo", category: "Web", description: "Desc" },
    },
    edit,
  ]);
  await db.exec(
    `reset role;update site_settings set value='"changed@example.com"' where key='email';set role portfolio_mcp`,
  );
  await assert.rejects(requests.decide(r, "approve"));
  assert.equal((await requests.get(r.id)).status, "stale");
  assert.equal((await portfolio.rows("projects")).length, 0);
  const rejected = await submit([edit]);
  await requests.decide(rejected, "reject");
  await assert.rejects(requests.decide(rejected, "approve"));
  const expired = await submit([edit]);
  await db.exec(
    `reset role;update portfolio_private.requests set expires_at=now() where id='${expired.id}';set role portfolio_mcp`,
  );
  assert.equal((await requests.get(expired.id)).status, "expired");
  await assert.rejects(requests.decide(expired, "approve"));
  assert.equal(
    (await portfolio.rows("site_settings")).find((s) => s.key === "email")!
      .value,
    "changed@example.com",
  );
});
test("strict schemas, sanitization and separate capture / preview / publication", async () => {
  assert.throws(() =>
    batch.parse([
      {
        op: "update",
        table: "projects",
        id: randomUUID(),
        data: { image_url: "anything" },
      },
    ]),
  );
  const create = await submit([
    {
      op: "create",
      table: "projects",
      data: {
        title: "Some Project",
        category: "Web",
        description: "A",
        project_url: "https://example.com",
        long_description: "<p>Text</p><script>alert(1)</script>",
      },
    },
  ]);
  await requests.decide(create, "approve");
  const project = (await portfolio.rows("projects"))[0];
  assert.equal(project.slug, "some-project");
  assert.equal(project.long_description, "<p>Text</p>");
  let calls = 0;
  class Images extends ProjectImages {
    override async capture() {
      calls++;
      return Buffer.from("sample");
    }
    override async upload() {
      calls++;
      return "https://example.com/image.webp";
    }
  }
  const service = new Requests(pool, settings, new Images());
  const r = await service.get(
    (
      await service.image("client", {
        action: "capture",
        projectId: project.id,
      })
    ).id,
  );
  await assert.rejects(service.decide(r, "approve"));
  assert.equal(calls, 0);
  await service.decide(r, "stage");
  assert.equal(calls, 1);
  assert.equal((await portfolio.rows("projects"))[0].image_url, "");
  await service.decide(await service.get(r.id), "approve");
  assert.equal(calls, 2);
  assert.equal(
    (await portfolio.rows("projects"))[0].image_url,
    "https://example.com/image.webp",
  );
});
test("OAuth discovery, PKCE, scoped MCP tools, owner login, CSRF, revocation", async (t) => {
  const http = createServer();
  const origin = await listen(http);
  t.after(() => http.close());
  const local = { ...settings, MCP_ORIGIN: origin };
  const auth = oauth(pool, local);
  const api = createApp();
  api.route("/", mcpRoutes(new Requests(pool, local), auth));
  const handler = getRequestListener(api.fetch);
  http.on("request", (req, res) => {
    if (!auth.route(req, res)) void handler(req, res);
  });
  if (process.env.PORTFOLIO_TEST_CODEX === "true") {
    const { spawn } = await import("node:child_process");
    const { mkdtempSync, writeFileSync, rmSync } = await import("node:fs");
    const home = mkdtempSync("/tmp/portfolio-codex-");
    t.after(() => rmSync(home, { recursive: true, force: true }));
    writeFileSync(
      home + "/config.toml",
      `mcp_oauth_callback_port = 10230
mcp_oauth_callback_url = "http://127.0.0.1:10230/callback"
[mcp_servers.portfolio]
url = "${origin}/mcp"
scopes = ["portfolio:read", "portfolio:propose"]
`,
    );
    const child = spawn(
      "codex",
      ["mcp", "login", "portfolio", "--no-browser"],
      {
        env: { PATH: process.env.PATH, CODEX_HOME: home, HOME: home },
        timeout: 15000,
      },
    );
    let log = "";
    child.stdout.on("data", (b) => {
      log += b;
    });
    child.stderr.on("data", (b) => {
      log += b;
    });
    child.stdin.end();
    await new Promise((resolve) => child.once("close", resolve));
    const link = log.match(/http:\/\/127\.0\.0\.1:\d+\/auth\?[^\s]+/);
    if (!link) throw new Error(log.slice(-600));
    const url = new URL(link[0]);
    assert.equal(
      url.searchParams.get("redirect_uri"),
      settings.MCP_REDIRECT_URIS[1],
    );
    assert.match(url.searchParams.get("scope") ?? "", /portfolio:read/);
    console.log(
      "Codex discovered the service and registered its configured callback",
    );
  }
  const unauth = await fetch(origin + "/mcp");
  assert.equal(unauth.status, 401);
  assert.match(
    unauth.headers.get("www-authenticate")!,
    /oauth-protected-resource/,
  );
  const meta = (await (
    await fetch(origin + "/.well-known/oauth-authorization-server")
  ).json()) as Record<string, string>;
  assert.equal(meta.issuer, origin);
  assert.equal(meta.registration_endpoint, origin + "/reg");
  const redirect_uri = settings.MCP_REDIRECT_URIS[1];
  const register = (uri: string) =>
    fetch(origin + "/reg", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        redirect_uris: [uri],
        token_endpoint_auth_method: "none",
      }),
    });
  assert.equal((await register("https://evil.example.com")).status, 400);
  const cookies = new Map<string, string>();
  async function browser(path: string, body?: Record<string, string>) {
    const response = await fetch(new URL(path, origin), {
      method: body ? "POST" : "GET",
      headers: {
        origin,
        cookie: [...cookies].map(([k, v]) => k + "=" + v).join("; "),
      },
      redirect: "manual",
      body: body ? new URLSearchParams(body) : undefined,
    });
    for (const entry of response.headers.getSetCookie()) {
      const [pair] = entry.split(";");
      const eq = pair.indexOf("=");
      cookies.set(pair.slice(0, eq), pair.slice(eq + 1));
    }
    return response;
  }
  const privatePath = "/review/" + randomUUID();
  const signInPage = await (await browser(privatePath)).text();
  const nonce = signInPage.match(/name="csrf" value="([^"]+)"/)![1];
  assert.equal(
    (
      await browser(privatePath, {
        csrf: nonce,
        action: "login",
        email: "another@example.com",
        password: "test",
      })
    ).status,
    403,
  );
  async function login(scope: string) {
    const { client_id } = (await (await register(redirect_uri)).json()) as {
      client_id: string;
    };
    const verifier = randomBytes(42).toString("base64url");
    const resource = origin + "/mcp";
    let next =
      origin +
      "/auth?" +
      new URLSearchParams({
        response_type: "code",
        client_id,
        redirect_uri,
        scope,
        resource,
        state: "testing",
        code_challenge_method: "S256",
        code_challenge: createHash("sha256")
          .update(verifier)
          .digest("base64url"),
      });
    for (let i = 0; i < 12 && !next.startsWith(redirect_uri); i++) {
      let response = await browser(next);
      if (response.status === 200) {
        assert.equal(response.headers.get("referrer-policy"), "same-origin");
        const body = await response.text();
        const csrf = body.match(/name="csrf" value="([^"]+)"/)?.[1];
        assert.ok(csrf, body.slice(-500));
        response = await browser(
          next,
          body.includes('value="login"')
            ? {
                csrf,
                action: "login",
                email: "owner@example.com",
                password: "test",
              }
            : { csrf, action: "allow" },
        );
      }
      const location = response.headers.get("location");
      assert.ok(
        location,
        response.status + " " + (await response.text()).slice(-400),
      );
      next = new URL(location, origin).href;
    }
    const params = new URL(next).searchParams;
    assert.ok(
      params.get("code"),
      params.get("error_description") ?? "Authorization did not complete",
    );
    const token = await fetch(meta.token_endpoint, {
      method: "POST",
      body: new URLSearchParams({
        grant_type: "authorization_code",
        code: params.get("code")!,
        client_id,
        redirect_uri,
        code_verifier: verifier,
        resource,
      }),
    });
    const result = (await token.json()) as Record<string, string>;
    assert.ok(result.access_token, result.error_description);
    assert.ok(result.refresh_token);
    const refresh = await fetch(meta.token_endpoint, {
      method: "POST",
      body: new URLSearchParams({
        client_id,
        grant_type: "refresh_token",
        refresh_token: result.refresh_token,
        resource,
      }),
    });
    const updated = (await refresh.json()) as Record<string, string>;
    assert.ok(updated.access_token, updated.error_description);
    assert.notEqual(updated.refresh_token, result.refresh_token);
    return { client_id, access: updated.access_token };
  }
  for (const write of [false, true]) {
    const { client_id, access } = await login(
      write ? "portfolio:read portfolio:propose" : "portfolio:read",
    );
    const headers = { Authorization: "Bearer " + access };
    assert.equal(
      (await fetch(origin + "/review/" + randomUUID(), { headers })).status,
      403,
    );
    const client = new Client({ name: "test", version: "1" });
    await client.connect(
      new StreamableHTTPClientTransport(new URL(origin + "/mcp"), {
        requestInit: { headers },
      }),
    );
    const list = (await client.listTools()).tools;
    assert.equal(
      list.some((t) => t.name === "propose_changes"),
      write,
    );
    assert.ok(list.every((t) => !t.name.startsWith("approve")));
    assert.equal(
      (await client.callTool({ name: "get_portfolio_overview", arguments: {} }))
        .isError,
      undefined,
    );
    if (write) {
      const proposed = await client.callTool({
        name: "propose_changes",
        arguments: {
          summary: "<script>alert(1)</script>",
          changes: [
            { op: "setting", key: "email", value: "review@example.com" },
          ],
        },
      });
      assert.ok(!proposed.isError, JSON.stringify(proposed));
      assert.ok(Array.isArray(proposed.content));
      const change = JSON.parse(proposed.content[0].text);
      const html = await (await browser(change.reviewUrl)).text();
      assert.ok(html.includes("&lt;script&gt;") && !html.includes("<script>"));
      assert.equal(
        (
          await browser(change.reviewUrl, {
            csrf: "tampered",
            action: "approve",
          })
        ).status,
        409,
      );
      const csrf = html
        .match(/name="csrf" value="([^"]+)"/g)!
        .at(-1)!
        .split('"')[3];
      assert.equal(
        (await browser(change.reviewUrl, { csrf, action: "approve" })).status,
        303,
      );
      assert.equal((await requests.get(change.id)).status, "applied");
      await db.exec(
        "update portfolio_private.oauth set expires_at=now() where model='Review'",
      );
      assert.equal(
        (await browser(change.reviewUrl, { csrf, action: "approve" })).status,
        403,
      );
    }
    await client.close();
    const revoked = await fetch(meta.revocation_endpoint, {
      method: "POST",
      body: new URLSearchParams({ client_id, token: access }),
    });
    assert.equal(revoked.status, 200);
    assert.equal(await auth.authorize(headers.Authorization), null);
  }
});
test("publish switch, generated slugs, concurrent decisions and newly dependent skills", async () => {
  const project = (await portfolio.rows("projects"))[0];
  const r = await submit([
    {
      op: "update",
      table: "projects",
      id: project.id,
      data: { title: "Renamed Project", featured: true },
    },
  ]);
  const disabled = new Requests(pool, {
    ...settings,
    MCP_PUBLISH_ENABLED: "false",
  });
  await assert.rejects(disabled.decide(r, "approve"), /disabled/);
  const two = await Promise.allSettled([
    requests.decide(r, "approve"),
    requests.decide(r, "approve"),
  ]);
  assert.equal(two.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await portfolio.rows("projects"))[0].slug, "renamed-project");
  const category = (await portfolio.rows("skill_categories"))[0];
  const deletion = await submit([
    { op: "delete", table: "skill_categories", id: category.id },
  ]);
  await db.exec(
    `reset role;insert into skills(name,skill_category_id) values ('New','${category.id}');set role portfolio_mcp`,
  );
  await assert.rejects(requests.decide(deletion, "approve"));
  assert.equal((await portfolio.rows("skills")).length, 2);
});
test("private uploads, referenced-image deletion guard, and cleanup", async () => {
  const images = new ProjectImages();
  await assert.rejects(images.normalize(Buffer.from("<svg></svg>")));
  const project = (await portfolio.rows("projects"))[0];
  const r = await requests.get(
    (
      await requests.image("client", {
        action: "upload",
        projectId: project.id,
      })
    ).id,
  );
  const { default: sharp } = await import("sharp");
  const png = await sharp({
    create: { width: 10, height: 10, channels: 3, background: "red" },
  })
    .png()
    .toBuffer();
  await requests.decide(r, "stage", new File([png], "test.png"));
  const preview = await requests.preview(r.id);
  assert.equal((await sharp(preview).metadata()).format, "webp");
  await requests.decide(await requests.get(r.id), "reject");
  await requests.cleanup();
  assert.equal(
    (await db.query("select * from portfolio_private.assets")).rows.length,
    0,
  );
  await assert.rejects(
    db.query("select portfolio_private.reserve_removal($1,$2)", [
      project.image_url,
      randomUUID(),
    ]),
    /in use/,
  );
  await db.query("select portfolio_private.reserve_removal($1,$2)", [
    "https://example.com/retired.webp",
    randomUUID(),
  ]);
  await db.exec("reset role");
  await assert.rejects(
    db.exec(
      "update public.projects set image_url='https://example.com/retired.webp'",
    ),
    /unavailable/,
  );
  await db.exec("set role portfolio_mcp");
});
test("résumé publication refuses a changed source, preserves the old link and records successful publication", async () => {
  const proposal = async () =>
    requests.get((await requests.resume("client")).id);
  const stale = await proposal();
  const good = await proposal();
  await requests.transition(good, "processing");
  const url = "https://example.com/resume.pdf";
  await db.query("select portfolio_private.publish_asset($1,$2,$3)", [
    good.id,
    owner,
    url,
  ]);
  assert.equal((await requests.get(good.id)).status, "applied");
  await assert.rejects(requests.decide(stale, "approve"), /changed/);
  assert.equal(
    (await portfolio.rows("site_settings")).find(
      (s) => s.key === "resume_link",
    )!.value,
    url,
  );
  await assert.rejects(
    submit([
      { op: "setting", key: "resume_link", value: "https://evil.example.com" },
    ]),
  );
});
