# Portfolio services

This Node.js service hosts the portfolio's MCP tools and private review pages alongside the résumé generator, ScreenshotOne client and contact form. The MCP client can inspect the portfolio and save proposals. Every publication needs a separate owner decision in the browser.

## First deployment

Use Node.js 22.18+ and npm. Run `npm ci`, copy `.env.example` to `.env` and configure the existing Supabase, SMTP, résumé and shared API key values. The shared `API_KEY` is used only by the Next.js server. Move both ScreenshotOne keys to the service when deploying the new dashboard action.

1. Find your confirmed user UUID in Supabase Auth. Set **PORTFOLIO_OWNER_ID** to that UUID in the Next.js server environment and the service. This is required for dashboard access even when MCP is disabled. Never assign the owner based on the first sign-in, email address alone or user-editable metadata.
2. On a database with existing users, run the following once as a database administrator, replacing the placeholder with your verified UUID. Check that exactly one confirmed user was marked before migrating. The migration stops if existing users have no marked owner or multiple confirmed owners are marked. The local auth seed handles an empty local database.

```sql
update auth.users
set raw_app_meta_data = coalesce(raw_app_meta_data, '{}'::jsonb) || '{"portfolio_owner":true}'::jsonb
where id = '<verified-owner-uuid>' and email_confirmed_at is not null
returning id;
```

3. Apply the repository migrations in order. Verify `select user_id from portfolio_private.owner` matches both server environments. The private owner row is authoritative after bootstrap. Public reads and visit submissions remain available. Direct dashboard writes require the owner's Supabase session. Keep the Supabase OAuth server disabled for this integration.
4. Create an isolated Postgres login using your database administrator connection. Set its password securely through the database tooling. The migration creates the restricted group role. Use that login for `MCP_DATABASE_URL` on a direct Postgres connection with certificate verification. Never use the administrator connection string in the service.

```sql
create role portfolio_mcp_login login inherit;
grant portfolio_mcp to portfolio_mcp_login;
```

5. Set `SUPABASE_PUBLISHABLE_KEY` to the project's publishable key for password verification. Keep `SUPABASE_SERVICE_ROLE_KEY` server-side for the existing business services. Set `MCP_ORIGIN` to the exact public HTTPS origin without a trailing slash. Use a dedicated API origin. Local development allows HTTP on 127.0.0.1 and localhost.
6. Generate a session key and a private RSA signing JWK once. Save them in your deployment secret manager. Keep them stable across restarts. Do not copy them into chat, source control or client configuration.

```sh
node --input-type=module -e 'import {generateKeyPairSync,randomBytes,randomUUID} from "node:crypto"; const key=generateKeyPairSync("rsa",{modulusLength:3072}).privateKey.export({format:"jwk"}); console.log("MCP_SESSION_SECRET="+randomBytes(48).toString("base64url")); console.log("MCP_SIGNING_JWK="+JSON.stringify({...key,kid:randomUUID()}))'
```

7. Set `MCP_ENABLED=true` and leave `MCP_PUBLISH_ENABLED=false`. Run `npm run dev` locally or `docker compose up --build` behind a TLS reverse proxy. Forward the whole origin to the service on port 3001, including discovery, OAuth, review and MCP routes. The Compose service is reachable on its Docker network. Preserve the Host and Origin headers, limit requests to 9 MiB, rate-limit sign-in attempts by source IP, and suppress query strings, cookies, credentials and request bodies in logs. The service also limits requests by direct peer address. Configure a separate, restricted upstream for the shared-key API routes when possible.

## Connect a client

**Codex** supports [remote MCP and OAuth](https://developers.openai.com/codex/mcp/). For the default loopback allowlist, use the following configuration in your Codex config file. Put the callback options at the top level, and choose a different free port on both sides if needed. These two options affect other MCP logins too.

```toml
mcp_oauth_callback_port = 10230
mcp_oauth_callback_url = "http://127.0.0.1:10230/callback"

[mcp_servers.portfolio]
url = "https://api.khaldounalhalabi.com/mcp"
scopes = ["portfolio:read", "portfolio:propose"]
```

Run `codex mcp login portfolio`. Sign in as the owner in your browser and check the exact callback and requested scopes before consenting. Use only `portfolio:read` for a read-only connection. No OpenAI API key is needed by the service.

**ChatGPT web** requires access to [custom MCP connections](https://help.openai.com/en/articles/12584461-connecting-custom-mcp-servers-in-chatgpt). Availability depends on your plan and workspace. Where available, add a custom MCP server using the same HTTPS URL, select OAuth and dynamic client registration, and install the connection. Verify the callback in the connection settings against `MCP_REDIRECT_URIS`. The default ChatGPT callback is `https://chatgpt.com/connector_platform_oauth_redirect`. Allow only exact callbacks for trusted clients. Never enter dashboard credentials into an AI conversation.

**Check the connection** by requesting an overview, one project and a proposed headline change. Confirm the diff at the returned link and verify that publication is disabled. Reject the test proposal. After confirming that the owner can still edit through the dashboard and that a second account cannot, set `MCP_PUBLISH_ENABLED=true` and restart the service. Test a reversible edit, then request undo and approve the reverse diff. Confirm the public page on a fresh request.

## Review and recovery

- The browser verifies the owner through Supabase and issues a separate 15-minute, host-only session. A link contains a request ID only. Review pages reject bearer credentials. The connection has no tool for approval or execution.
- Content batches accept up to 50 operations. Projects, experiences, skills and categories support create, update and delete. Use existing IDs for updates, deletes and skill assignments. Publish a new category before adding skills to it. Setting edits use existing keys and structures. The database generates project slugs. Images and résumé links use dedicated proposals.
- Requests expire after 24 hours. Changes to reviewed records or new category dependents invalidate the batch. Request a fresh proposal after conflicts. A reverse batch is available for 90 days if the affected data still matches. Manual dashboard edits and external operations are outside batch undo.
- Screenshot capture sends the stored project URL to ScreenshotOne after authorization and may incur a charge. Uploads and captures are converted to WebP and staged privately. Review the image before publishing. Detaching preserves the file. Deletion of an unreferenced image is permanent. Résumé approval publishes the reviewed source as a new PDF and prunes prior versions.
- Use `get_change_request` to check the outcome. An interrupted external operation can leave a file or a provider charge. Verify the bucket, provider and current links before submitting a fresh request. The service never automatically repeats paid actions. The cleanup job runs on startup and every ten minutes, expires unused credentials and previews, flags operations stuck for 15 minutes, and removes history after 90 days.
- Revoke a grant via the provider's `/token/revocation` endpoint or disable MCP with `MCP_ENABLED=false` and restart all replicas. To invalidate all connections and review sessions permanently, stop the service and delete the contents of `portfolio_private.oauth` as a database administrator. Disabling publication alone preserves read access and proposals.
- Keep service credentials, owner sessions and the signing JWK outside any workspace accessible to an untrusted agent. MCP restrictions cannot constrain unrelated shell, dashboard or database credentials.

## Interfaces and checks

| Route | Access |
| --- | --- |
| `GET /health` | Public health check |
| `POST /mcp` | Streamable HTTP with a resource-bound OAuth bearer token |
| `GET /.well-known/oauth-protected-resource/mcp` | Public discovery |
| `GET /.well-known/oauth-authorization-server` | Authorization server metadata |
| `GET, POST /review/:id` | Owner session, origin and CSRF verification for decisions |
| `POST /api/v1/resume/generate` | Shared API key, optional `force` boolean |
| `POST /api/v1/projects/screenshot` | Shared API key, `projectUrl` for the manual dashboard action |
| `POST /api/v1/contact/send` | Shared API key, existing contact form |

Run `npm run typecheck`, `npm test`, and `npm run build` in this directory. The tests use an isolated PostgreSQL engine, a simulated Supabase password endpoint, real MCP client and OAuth exchanges, and local media fixtures. They do not contact your hosted database or buy screenshots. For local Supabase, copy `supabase/config.local.toml` to the ignored `supabase/config.toml` before starting the CLI from the repository root. Regenerate public schema types with `npm run db:types` in `application/` and synchronize the copy in the service.
