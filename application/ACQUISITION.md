# Acquisition dashboard

Open **Acquisition** from the admin sidebar at `/dashboard/acquisition`.
A lead opens at `/dashboard/acquisition/<lead-id>`. The dashboard is read-only
and uses the portfolio's existing Supabase Auth owner check before every CRM
read, including the pipeline filter action.

## Setup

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
[`supabase/setup/acquisition-reader.sql`](../supabase/setup/acquisition-reader.sql)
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

## Query rules

- Pipeline scope starts with active opportunities. Use **All, including on
  hold** or **Closed** for history. Search, status and channel filters run
  before pagination. Filters submit in the request body so search text stays
  out of URLs. Each row represents one lead.
- The queue takes the earliest current proposed or approved follow-up per
  waiting lead. A newer send or subsequent human or unresolved inbound
  supersedes the pending follow-up for display. A known automatic reply does
  not. Recent replies are grouped over the past 14 days because the schema
  provides no confirmed review flag.
- Follow-up recipient checks use the latest logged send's recipient,
  normalized against suppression and bounced contact records. The recipient
  is verified when the linked company contact and address agree and its
  verification status supports it. An unresolved recipient requires owner
  review. Company contacts alone do not establish the candidate recipient for
  new outreach. The dashboard offers no outreach controls.
- Weekly windows are Monday to Monday, inclusive start and exclusive end,
  computed in the CRM timezone. Missing or invalid settings fall back to
  `Europe/Paris`. First contacts use the earliest recorded outbound message by
  event time and ID. Follow-ups use their linked outbound message. Human
  replies count each lead once. Gmail identifiers establish email attribution.
  Other outreach is Unknown. Current wins are a lifetime count while dated
  weekly wins are unavailable.
- Portfolio references are stored text, so details link to the existing
  project list until a verified project identifier exists. The timeline maps
  the observed `auto_reply_received` activity explicitly and omits its raw
  details. CRM message bodies are outside the reader grants.

## Verification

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
the absence of reader write and message-body access. Vercel connectivity and comparisons against the deployed
dashboard remain to be verified.
