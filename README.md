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
2. Copy [`application/.env.example`](application/.env.example) to `application/.env` and [`services/.env.example`](services/.env.example) to `services/.env`. Use the same Supabase project in both, set `PORTFOLIO_OWNER_ID` to the verified owner UUID, and match the application's `RESUME_SERVICE_API_KEY` to the service's `API_KEY`. Keep `RESUME_SERVICE_URL=http://localhost:3001` for the local service. The service requires SMTP settings at startup. Set the ScreenshotOne keys when testing captures and follow the [MCP setup guide](services/README.md#first-deployment) when enabling MCP.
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

1. Complete [MCP server setup](services/README.md#first-deployment). Keep `MCP_PUBLISH_ENABLED=false` for the first connection test.
2. Use `https://portfolio.khaldoun.site/mcp` for the deployed service, or use your own services origin with `/mcp` appended. In ChatGPT's custom MCP form, choose **Server URL**, **OAuth**, and **Dynamic Client Registration**. For Codex, use the [TOML configuration](services/README.md#connect-a-client) with your endpoint. If your client supplies a different OAuth callback, add its exact URL to `MCP_REDIRECT_URIS` and redeploy.
3. Request `portfolio:read` to inspect projects, experiences, skills, categories, site settings, résumé data, and aggregate visits. Add `portfolio:propose` to draft content changes, project image changes, résumé regeneration, or an undo of a supported change.
4. Sign in on the services domain with the portfolio owner's dashboard credentials. Ask the client to list projects, then draft a change. Open the review link to inspect the diff and reject the test proposal. When ready to publish, enable `MCP_PUBLISH_ENABLED` and redeploy. Every publication still requires approval on the browser review page.

## Deployment and checks

- **Next.js** is deployed from `application/`. Set `RESUME_SERVICE_URL` to the deployed services origin and configure the application variables from its env template.
- **Dokploy** deploys [`services/docker-compose.yml`](services/docker-compose.yml). Set `PORTFOLIO_BUILD_CONTEXT=./services` when Dokploy uses the repository root as the Compose project directory. Put `supabase-ca.crt` in Dokploy's Compose files directory so the `../files/supabase-ca.crt` bind source mounts at `/etc/ssl/supabase-ca.crt`. Use that path in the restricted MCP database URL with `sslmode=verify-full`. After deployment, check `https://portfolio.khaldoun.site/health` and test a fresh MCP sign-in.
- **Supabase** migrations live in [`supabase/migrations/`](supabase/migrations/). Follow the [owner bootstrap instructions](services/README.md#first-deployment) before migrating a project with existing users. Apply migrations with `supabase db push` from the repository root after linking the intended project.
- **Verification** runs per package. In `application/`, use `npm run lint` and `npm run build`. In `services/`, use `npm run typecheck`, `npm test`, and `npm run build`.
