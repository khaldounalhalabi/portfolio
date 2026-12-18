import { randomBytes } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Pool } from "pg";
import {
  Provider,
  errors,
  type Adapter,
  type AdapterPayload,
} from "oidc-provider";
import { scopes, type Settings } from "../mcp/config.js";
import { z } from "zod";

export class Store implements Adapter {
  constructor(
    private pool: Pool,
    private model: string,
  ) {}
  async upsert(id: string, payload: AdapterPayload, seconds = 90 * 86400) {
    await this.pool.query(
      `insert into portfolio_private.oauth(model,id,payload,expires_at)
      values($1,$2,$3,now()+$4*interval '1 second')
      on conflict(model,id) do update set payload=excluded.payload,expires_at=excluded.expires_at`,
      [this.model, id, payload, seconds],
    );
  }
  private async lookup(
    field: string,
    value: string,
  ): Promise<AdapterPayload | undefined> {
    return (
      await this.pool.query(
        `select payload from portfolio_private.oauth where model=$1 and ${field}=$2 and expires_at>now()`,
        [this.model, value],
      )
    ).rows[0]?.payload;
  }
  find(id: string) {
    return this.lookup("id", id);
  }
  findByUid(uid: string) {
    return this.lookup("payload->>'uid'", uid);
  }
  findByUserCode(code: string) {
    return this.lookup("payload->>'userCode'", code);
  }
  async destroy(id: string) {
    await this.pool.query(
      "delete from portfolio_private.oauth where model=$1 and id=$2",
      [this.model, id],
    );
  }
  async consume(id: string) {
    const { rowCount } = await this.pool.query(
      `update portfolio_private.oauth set payload=payload||jsonb_build_object('consumed',floor(extract(epoch from now())))
      where model=$1 and id=$2 and not payload?'consumed'`,
      [this.model, id],
    );
    if (!rowCount) throw new errors.InvalidGrant();
  }
  async revokeByGrantId(grant: string) {
    await this.pool.query(
      "delete from portfolio_private.oauth where payload->>'grantId'=$1 or (model='Grant' and id=$1)",
      [grant],
    );
  }
}

export function oauth(pool: Pool, settings: Settings) {
  const origin = settings.MCP_ORIGIN;
  const resource = origin + "/mcp";
  const provider = new Provider(origin, {
    adapter: (model) => new Store(pool, model),
    cookies: {
      keys: [settings.MCP_SESSION_SECRET],
      short: { signed: true },
      long: { signed: true },
    },
    jwks: { keys: [settings.MCP_SIGNING_JWK] },
    scopes: ["openid", "offline_access", ...scopes],
    responseTypes: ["code"],
    clientAuthMethods: ["none", "client_secret_basic", "client_secret_post"],
    pkce: { required: () => true },
    ttl: {
      AccessToken: 900,
      RefreshToken: 30 * 86400,
      Session: 900,
      Grant: 30 * 86400,
      Interaction: 600,
      AuthorizationCode: 60,
    },
    issueRefreshToken: (_ctx, client) =>
      client.grantTypeAllowed("refresh_token"),
    expiresWithSession: () => false,
    rotateRefreshToken: true,
    revokeGrantPolicy: () => true,
    interactions: { url: (_ctx, i) => "/connect/" + i.uid },
    findAccount: (_ctx, id) =>
      id === settings.PORTFOLIO_OWNER_ID
        ? { accountId: id, claims: async () => ({ sub: id }) }
        : undefined,
    features: {
      devInteractions: { enabled: false },
      revocation: {
        enabled: true,
        allowedPolicy: (_ctx, client, token) =>
          client.clientId === token.clientId,
      },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      dPoP: { enabled: false },
      pushedAuthorizationRequests: { enabled: false },
      registration: { enabled: true, initialAccessToken: true },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => resource,
        useGrantedResource: () => true,
        getResourceServerInfo: (_ctx, uri) => {
          if (uri !== resource) throw new errors.InvalidTarget();
          return {
            scope: scopes.join(" "),
            audience: resource,
            accessTokenFormat: "opaque",
            accessTokenTTL: 900,
          };
        },
      },
    },
  });
  provider.proxy = true;
  const handle = provider.callback();
  const routes =
    /^\/(?:auth(?:\/[\w-]+)?|jwks|token(?:\/revocation)?|\.well-known\/(?:openid-configuration|oauth-authorization-server))$/;
  function route(req: IncomingMessage, res: ServerResponse) {
    if (!routes.test(req.url?.split("?")[0] ?? "")) return false;
    // The configured issuer is canonical even behind TLS termination.
    req.headers.host = new URL(origin).host;
    req.headers["x-forwarded-host"] = req.headers.host;
    req.headers["x-forwarded-proto"] = new URL(origin).protocol.slice(0, -1);
    void handle(req, res);
    return true;
  }

  // Restrict registration to preapproved redirects. Ignore remote metadata, keys and URLs.
  async function register(body: unknown) {
    const input = z
      .object({
        redirect_uris: z
          .array(
            z.string().refine((u) => settings.MCP_REDIRECT_URIS.includes(u)),
          )
          .length(1),
        token_endpoint_auth_method: z
          .enum(["none", "client_secret_basic", "client_secret_post"])
          .default("none"),
      })
      .parse(body);
    const client = {
      client_id: randomBytes(24).toString("base64url"),
      client_id_issued_at: Math.floor(Date.now() / 1000),
      redirect_uris: input.redirect_uris,
      token_endpoint_auth_method: input.token_endpoint_auth_method,
      ...(input.token_endpoint_auth_method === "none"
        ? {}
        : {
            client_secret: randomBytes(32).toString("base64url"),
            client_secret_expires_at: 0,
          }),
      application_type: input.redirect_uris[0].startsWith("http:")
        ? "native"
        : "web",
      response_types: ["code"],
      grant_types: ["authorization_code", "refresh_token"],
    };
    await new Store(pool, "Client").upsert(
      client.client_id,
      client as AdapterPayload,
      365 * 86400,
    );
    return client;
  }
  async function authorize(header?: string) {
    const bearer = /^Bearer ([\w-]{20,256})$/i.exec(header ?? "");
    if (!bearer) return null;
    const token = await provider.AccessToken.find(bearer[1]);
    if (
      !token ||
      token.accountId !== settings.PORTFOLIO_OWNER_ID ||
      token.aud !== resource ||
      !token.clientId ||
      !token.grantId ||
      !token.scopes.has(scopes[0]) ||
      !(await provider.Grant.find(token.grantId))
    )
      return null;
    if (
      !(
        await pool.query(
          "select 1 from portfolio_private.owner where user_id=$1",
          [token.accountId],
        )
      ).rowCount
    )
      return null;
    return { client: token.clientId, propose: token.scopes.has(scopes[1]) };
  }
  return { route, provider, register, authorize, resource };
}
export type OAuth = ReturnType<typeof oauth>;
