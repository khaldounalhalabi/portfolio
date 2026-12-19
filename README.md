# Khaldoun Portfolio

A personal portfolio with project case studies, work experience, skills, a downloadable résumé, and a contact form. The owner manages content through a private dashboard and can review changes proposed by AI clients before publication.

## Project layout

| Directory | Role |
| --- | --- |
| [`application/`](application/) | Next.js website, owner dashboard, and server-side calls to the services API |
| [`services/`](services/) | Hono API for résumé generation, screenshots, and contact email, plus the MCP server and its browser review pages |
| [`supabase/`](supabase/) | PostgreSQL, Auth, Storage, migrations, and local seed data |

## Run locally

Use Node.js 22.18+ and npm. Local Supabase also requires Docker and the Supabase CLI.

1. From the repository root, copy [`supabase/config.local.toml`](supabase/config.local.toml) to `supabase/config.toml` if the destination does not exist. Run `supabase start`, then `supabase status` to see the local API URL and keys. The local seed creates an owner account with credentials in [`supabase/auth-seeder.sql`](supabase/auth-seeder.sql). Get its UUID from **Authentication → Users** in local Supabase Studio.
2. Copy [`application/.env.example`](application/.env.example) to `application/.env` and [`services/.env.example`](services/.env.example) to `services/.env`. Use the same Supabase project in both, set `PORTFOLIO_OWNER_ID` to the verified owner UUID, and match the application's `RESUME_SERVICE_API_KEY` to the service's `API_KEY`. Keep `RESUME_SERVICE_URL=http://localhost:3001` for the local service. The service requires SMTP settings at startup. Set the ScreenshotOne keys when testing captures and follow the [MCP setup guide](#mcp-deployment) when enabling MCP.
3. Start each package in a separate terminal from the repository root.

   ```sh
   cd services
   npm ci
   npm run dev
   ```

   ```sh
   cd application
   npm ci
   npm run dev
   ```

4. Open `http://localhost:3000` for the portfolio or `http://localhost:3000/dashboard` to manage content. Check the backend with `curl -fsS http://localhost:3001/health`. A healthy service returns `{"status":"ok"}`.

## Services and how to use them

The Next.js server sends `x-api-key` on calls to the three `/api/v1` endpoints. For direct calls from a trusted backend, send the same header and `Content-Type: application/json`. Keep the shared key in server configuration.

| Service | How to use it | API and configuration |
| --- | --- | --- |
| Résumé PDF | Open **Dashboard → Regenerate Resume** to publish a fresh PDF from the current portfolio. Visitors download it from the portfolio navigation. | `POST /api/v1/resume/generate` accepts `{}` to reuse an existing URL or `{"force":true}` to generate and publish a fresh PDF. Returns `publicUrl`. Configure `RESUME_BUCKET_NAME` and `RESUME_OBJECT_PATH` if overriding the defaults. |
| Project screenshots | In the dashboard project editor, capture a screenshot from the project's public URL and save the project with the image. | `POST /api/v1/projects/screenshot` accepts `{"projectUrl":"https://example.com"}` and returns `imageUrl`. Set `SCREENSHOTONE_ACCESS_KEY` and `SCREENSHOTONE_SECRET_KEY` in the service. Captures are saved to Supabase Storage. |
| Contact email | Submit the public `/contact` form. Next.js forwards the message and the service sends it to the configured inbox over SMTP. | `POST /api/v1/contact/send` accepts `name`, `email`, `message`, and optional `subject`. Configure `SMTP_*`, `CONTACT_FROM_ADDRESS`, and `CONTACT_TO_ADDRESS`. |
| Portfolio MCP | Connect ChatGPT, Codex, or another compatible client to review content and draft changes. Open the returned review link to approve or reject each proposal as the owner. | `/mcp` uses Streamable HTTP and OAuth. See [Connect an MCP client](#connect-an-mcp-client) for setup and scopes. |
| Health | Use this endpoint for deployment checks and monitoring. | `GET /health` is public and returns `{"status":"ok"}`. |

### Connect an MCP client

1. Complete [MCP server setup](#mcp-deployment). Keep `MCP_PUBLISH_ENABLED=false` for the first connection test.
2. Use `https://portfolio.khaldoun.site/mcp` for the deployed service, or use your own services origin with `/mcp` appended. In ChatGPT's custom MCP form, choose **Server URL**, **OAuth**, and **Dynamic Client Registration**. For Codex, use the [TOML configuration](#mcp-client-configuration) with your endpoint. If your client supplies a different OAuth callback, add its exact URL to `MCP_REDIRECT_URIS` and redeploy.
3. Request `portfolio:read` to inspect projects, experiences, skills, categories, site settings, résumé data, and aggregate visits. Add `portfolio:propose` to draft content changes, project image changes, résumé regeneration, or an undo of a supported change.
4. Sign in on the services domain with the portfolio owner's dashboard credentials. Ask the client to list projects, then draft a change. Open the review link to inspect the diff and reject the test proposal. When ready to publish, enable `MCP_PUBLISH_ENABLED` and redeploy. Every publication still requires approval on the browser review page.

### MCP deployment

Use Node.js 22.18+ and npm. Run `npm ci` in `services/`, copy [`services/.env.example`](services/.env.example) to `services/.env` and configure the existing Supabase, SMTP, résumé and shared API key values. The shared `API_KEY` is used only by the Next.js server. Move both ScreenshotOne keys to the service when deploying the new dashboard action.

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

### MCP client configuration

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

### MCP review and recovery

- The browser verifies the owner through Supabase and issues a separate 15-minute, host-only session. A link contains a request ID only. Review pages reject bearer credentials. The connection has no tool for approval or execution.
- Content batches accept up to 50 operations. Projects, experiences, skills and categories support create, update and delete. Use existing IDs for updates, deletes and skill assignments. Publish a new category before adding skills to it. Setting edits use existing keys and structures. The database generates project slugs. Images and résumé links use dedicated proposals.
- Requests expire after 24 hours. Changes to reviewed records or new category dependents invalidate the batch. Request a fresh proposal after conflicts. A reverse batch is available for 90 days if the affected data still matches. Manual dashboard edits and external operations are outside batch undo.
- Screenshot capture sends the stored project URL to ScreenshotOne after authorization and may incur a charge. Uploads and captures are converted to WebP and staged privately. Review the image before publishing. Detaching preserves the file. Deletion of an unreferenced image is permanent. Résumé approval publishes the reviewed source as a new PDF and prunes prior versions.
- Use `get_change_request` to check the outcome. An interrupted external operation can leave a file or a provider charge. Verify the bucket, provider and current links before submitting a fresh request. The service never automatically repeats paid actions. The cleanup job runs on startup and every ten minutes, expires unused credentials and previews, flags operations stuck for 15 minutes, and removes history after 90 days.
- Revoke a grant via the provider's `/token/revocation` endpoint or disable MCP with `MCP_ENABLED=false` and restart all replicas. To invalidate all connections and review sessions permanently, stop the service and delete the contents of `portfolio_private.oauth` as a database administrator. Disabling publication alone preserves read access and proposals.
- Keep service credentials, owner sessions and the signing JWK outside any workspace accessible to an untrusted agent. MCP restrictions cannot constrain unrelated shell, dashboard or database credentials.

### Service interfaces and checks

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

Run `npm run typecheck`, `npm test`, and `npm run build` in `services/`. The tests use an isolated PostgreSQL engine, a simulated Supabase password endpoint, real MCP client and OAuth exchanges, and local media fixtures. They do not contact your hosted database or buy screenshots. For local Supabase, copy `supabase/config.local.toml` to the ignored `supabase/config.toml` before starting the CLI from the repository root. Regenerate public schema types with `npm run db:types` in `application/` and synchronize the copy in the service.

## Acquisition dashboard

Open **Acquisition** from the admin sidebar at `/dashboard/acquisition`.
A lead opens at `/dashboard/acquisition/<lead-id>`. The dashboard is read-only
and uses the portfolio's existing Supabase Auth owner check before every CRM
read, including the pipeline filter action.

### Acquisition setup

Set these server-side environment variables for the Next.js application:

| Name | Purpose |
| --- | --- |
| `PORTFOLIO_OWNER_ID` | Existing Supabase Auth user UUID for the portfolio owner. |
| `ACQUISITION_DATABASE_URL` | PostgreSQL connection URL for the dedicated CRM reader login. The dashboard shows its setup state when this is unset. |
| `ACQUISITION_DATABASE_CA_PEM` | Full Supabase CA certificate as PEM text for TLS verification. Use a URL without SSL query parameters when this is set. |
| `ACQUISITION_HUMAN_CLASSIFICATIONS` | Comma-separated inbound classifications confirmed as human by the reply monitor's owner. Until configured, the human metric is unavailable and unmapped inbound remains visible separately. |

Keep the existing `NEXT_PUBLIC_SUPABASE_URL` and
`NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for authentication. Use a Supabase
transaction-pooler connection for Vercel. The dashboard opens short read-only
PostgreSQL transactions and issues unnamed parameterized queries. No
privileged Supabase key is needed for CRM reads.
[Supabase database connections](https://supabase.com/docs/guides/database/connecting-to-postgres)

The CRM schema is managed outside the portfolio's migration history. Run
[`supabase/setup/acquisition-reader.sql`](supabase/setup/acquisition-reader.sql)
once as the schema administrator on a **development database that already has
the CRM schema and RLS enabled**. The script creates a passwordless group role,
then grants schema usage, selected columns and role-specific SELECT policies.
Create a separate `LOGIN INHERIT NOBYPASSRLS` role through your database admin
workflow, give it a strong password and grant it
`portfolio_acquisition_reader`. Check its effective grants. PostgreSQL roles
also inherit existing `PUBLIC` grants, including any public portfolio access.
Store the login credentials in the deployment secret store. Keep
`freelance_crm` out of the Data API schema list.
[Supabase API access controls](https://supabase.com/docs/guides/api/securing-your-api)

From an administrator's `psql` session, after the reader group exists, create
the dedicated login if needed and grant its reader membership:

```sql
CREATE ROLE portfolio_acquisition_login LOGIN INHERIT NOBYPASSRLS;
GRANT portfolio_acquisition_reader TO portfolio_acquisition_login;
```

Run `\password portfolio_acquisition_login` in the same `psql` session to
set the login password without putting it in the command text.

In the Supabase project, choose **Connect → Transaction pooler** to get the
host. Enter this URL under **Settings → Environment Variables** in Vercel and
mark it sensitive. Set it in the intended environment and URL-encode the
password when it contains reserved URL characters.

```dotenv
ACQUISITION_DATABASE_URL=postgresql://portfolio_acquisition_login.PROJECT_REF:ENCODED_PASSWORD@POOLER_HOST:6543/postgres
```

Download the CA certificate from **Supabase → Database Settings → SSL
Configuration**. Paste the full PEM, including the BEGIN and END lines, into
`ACQUISITION_DATABASE_CA_PEM` in the same Vercel environment. Keep SSL query
parameters out of the URL so the app can pass the PEM to the driver and
verify the server certificate. Redeploy after saving the variables. If you
use a certificate file locally, leave the PEM variable unset and use
`sslmode=verify-full&sslrootcert=/absolute/path/to/ca.crt` in your local URL.
[Supabase certificate setup](https://supabase.com/docs/guides/platform/ssl-enforcement) · [Vercel environment variables](https://vercel.com/docs/environment-variables)

Verify from the reader connection that a count on `freelance_crm.leads` works,
a SELECT of `freelance_crm.messages.body_text` fails, and
`has_table_privilege(current_user, 'freelance_crm.leads', 'INSERT,UPDATE,DELETE')`
is false. Verify that both `anon` and `authenticated` return false from
`has_schema_privilege(role, 'freelance_crm', 'USAGE')`. Sign in as owner and as a
different account. Check the list, a direct lead URL, and filtered pipeline
requests with each account. Also verify the cache headers on the deployed
origin and CDN. Keep request bodies and response payloads out of host logging
and tracing. Access logs may include opaque lead IDs in detail paths.

To roll back, unset `ACQUISITION_DATABASE_URL`, redeploy, and disable the
dedicated login. Drop the `portfolio_acquisition_read` policy on each of the
nine relations listed in the provisioning SQL. Run
`DROP OWNED BY portfolio_acquisition_reader` to revoke its grants, then
`DROP ROLE portfolio_acquisition_reader` and remove the dedicated login. The
group is created solely for this dashboard. Production reader provisioning
was authorized and applied as Supabase migration
`20261219142457_provision_acquisition_reader`. Skip the setup SQL on production
when configuring the application.

### Acquisition verification

Run `npm run test:acquisition` from `application/`. The suite loads synthetic
records into embedded PostgreSQL, applies the reader provisioning SQL, and
checks permissions, queue and reply rules, filtered pagination, timeline
projection, metric deduplication and a Paris daylight-saving transition.

Local verification passed the Acquisition tests, the eight existing
service tests, both packages' TypeScript checks and builds, and lint for the
changed application files. The application build used cached Google Fonts
served on localhost because the sandbox could not reach Google Fonts.
Repository-wide application lint still reports 14 existing errors and 16 warnings.

A local browser smoke test against the production build and synthetic Auth
and CRM fixtures verified owner access to the list and direct detail URL,
anonymous and non-owner denial, non-owner React Server Component requests,
private no-store responses, search through pagination, and anonymous and
non-owner denial on direct filter-action requests. The public home page HTML
contained no synthetic CRM records.

Read-only production checks confirmed the CRM columns and constraints, RLS,
the absence of browser-role schema usage, and the timezone. Aggregate source
queries checked weekly new leads, first contacts and linked follow-ups without
reading individual lead or contact records. The only observed inbound
classification was `auto_reply`. Confirm human reply values with the workflow
owner before configuring the allowlist. Production verification confirmed all
nine reader SELECT policies, denied CRM schema access for browser roles, and
the absence of reader write and message-body access. Vercel connectivity and
comparisons against the deployed dashboard remain to be verified.

## Deployment and checks

- **Next.js** is deployed from `application/`. Set `RESUME_SERVICE_URL` to the deployed services origin and configure the application variables from its env template.
- **Dokploy** deploys [`services/docker-compose.yml`](services/docker-compose.yml). Set `PORTFOLIO_BUILD_CONTEXT=./services` when Dokploy uses the repository root as the Compose project directory. Put `supabase-ca.crt` in Dokploy's Compose files directory so the `../files/supabase-ca.crt` bind source mounts at `/etc/ssl/supabase-ca.crt`. Use that path in the restricted MCP database URL with `sslmode=verify-full`. After deployment, check `https://portfolio.khaldoun.site/health` and test a fresh MCP sign-in.
- **Supabase** migrations live in [`supabase/migrations/`](supabase/migrations/). Follow the [owner bootstrap instructions](#mcp-deployment) before migrating a project with existing users. Apply migrations with `supabase db push` from the repository root after linking the intended project.
- **Verification** runs per package. In `application/`, use `npm run lint` and `npm run build`. In `services/`, use `npm run typecheck`, `npm test`, and `npm run build`.
