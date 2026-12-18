import { html, raw } from "hono/html";
import { isDeepStrictEqual } from "node:util";
import { sanitizeRichText } from "../generators/resume/rich-text.js";
import type { Change } from "../mcp/requests.js";
import type { Step } from "../mcp/content.js";

export function page(title: string, body: unknown) {
  return html`<!doctype html>
    <html lang="en">
      <head>
        <meta charset="utf-8" />
        <meta name="viewport" content="width=device-width, initial-scale=1" />
        <title>${title} · Portfolio</title>
        <style>
          * {
            box-sizing: border-box;
          }
          body {
            margin: 0;
            background: #0b0e13;
            color: #e8eef5;
            font:
              16px/1.6 system-ui,
              sans-serif;
          }
          main {
            max-width: 1060px;
            margin: auto;
            padding: 5vh 5vw 10vh;
          }
          header,
          footer,
          .row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 14px;
            flex-wrap: wrap;
          }
          header {
            border-bottom: 1px solid #29313d;
            padding-bottom: 18px;
            margin-bottom: 38px;
            letter-spacing: 0.13em;
            font-size: 12px;
          }
          a,
          header,
          strong {
            color: #7fe8cf;
          }
          h1,
          h2 {
            line-height: 1.2;
            letter-spacing: -0.03em;
          }
          h1 {
            font-size: clamp(28px, 5vw, 44px);
          }
          h2 {
            font-size: 21px;
          }
          small,
          label {
            display: block;
            color: #a8b7c8;
            margin: 12px 0 6px;
          }
          section,
          article {
            background: #121822;
            border: 1px solid #283342;
            border-radius: 14px;
            padding: 22px;
            margin: 18px 0;
          }
          .pair {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 12px;
          }
          .pair > div {
            min-width: 0;
            background: #0c1119;
            border-radius: 8px;
            padding: 0 15px 12px;
          }
          .pair > div:last-child {
            border-left: 3px solid #50bea7;
          }
          pre,
          code {
            white-space: pre-wrap;
            overflow-wrap: anywhere;
            font:
              14px/1.65 ui-monospace,
              monospace;
          }
          main {
            overflow-wrap: anywhere;
          }
          input,
          button {
            padding: 12px 16px;
            font: inherit;
            border: 1px solid #344458;
            border-radius: 9px;
            color: inherit;
            background: #182231;
          }
          input {
            width: 100%;
            margin-bottom: 12px;
          }
          button {
            cursor: pointer;
            font-weight: 600;
          }
          button:hover {
            border-color: white;
          }
          .yes {
            background: #80edd0;
            color: #09241e;
          }
          .no {
            color: #ffb2b2;
          }
          .login {
            max-width: 450px;
            margin: 50px auto;
          }
          footer {
            margin-top: 24px;
          }
          img {
            max-width: 100%;
            border-radius: 8px;
          }
          summary {
            cursor: pointer;
          }
          @media (max-width: 650px) {
            .pair {
              grid-template-columns: 1fr;
            }
            section,
            article {
              padding: 14px;
            }
          }
        </style>
      </head>
      <body>
        <main>
          <header>KA / PORTFOLIO <span>OWNER ACCESS</span></header>
          <h1>${title}</h1>
          ${body}
        </main>
      </body>
    </html>`;
}

export const hidden = (csrf: string) =>
  html`<input type="hidden" name="csrf" value="${csrf}" />`;
export const login = (token: string) =>
  page(
    "Sign in to your portfolio",
    html` <section class="login">
      <form method="post">
        ${hidden(token)}
        <label
          >Email<input
            type="email"
            name="email"
            autocomplete="username"
            required
        /></label>
        <label
          >Password<input
            type="password"
            name="password"
            autocomplete="current-password"
            required
        /></label>
        <button class="yes" name="action" value="login">Sign in</button>
      </form>
    </section>`,
  );

function value(data: unknown) {
  if (data === undefined) return html`<small>Absent</small>`;
  if (typeof data === "string" && /<\w+[^>]*>/.test(data))
    return html`<div>${raw(sanitizeRichText(data))}</div>
      <details>
        <summary>HTML</summary>
        <pre>${data}</pre>
      </details>`;
  return html`<pre>${JSON.stringify(data, null, 2)}</pre>`;
}
function diff(step: Step) {
  const keys = Object.keys({ ...step.before, ...step.after }).filter(
    (k) => !isDeepStrictEqual(step.before?.[k], step.after?.[k]),
  );
  return html`<article>
    <h2>
      ${!step.after ? "Delete" : !step.before ? "Create" : "Update"} ·
      ${step.table}
    </h2>
    <code
      >${step.before?.title ??
      step.before?.company_name ??
      step.before?.name ??
      step.before?.key ??
      ""}
      ${step.id}</code
    >
    ${keys.map(
      (k) =>
        html`<h3>${k}</h3>
          <div class="pair">
            <div><small>Before</small>${value(step.before?.[k])}</div>
            <div><small>After</small>${value(step.after?.[k])}</div>
          </div>`,
    )}
  </article>`;
}

export function review(
  r: Change,
  csrf: string,
  enabled: boolean,
  logout: string,
  events: { status: string; happened_at: Date }[],
) {
  const p = r.payload;
  const stage =
    r.status === "pending" && (p.kind === "capture" || p.kind === "upload");
  const upload = stage && p.kind === "upload";
  const label = stage
    ? upload
      ? "Upload for preview"
      : "Authorize paid screenshot"
    : p.kind === "delete"
      ? "Permanently delete image"
      : p.kind === "resume"
        ? "Generate and publish PDF"
        : "Approve and publish";
  return page(
    "Review changes",
    html` <div class="row">
        <strong>${r.status.toUpperCase()}</strong>
        <form method="post" action="/review/logout">
          ${hidden(logout)}<button>Sign out</button>
        </form>
      </div>
      <small
        >Client ${r.client_id} · Expires ${r.expires_at.toISOString()}</small
      >
      <section><small>Request summary</small>${r.summary}</section>
      ${p.kind === "batch"
        ? html`<p>
              ${p.steps.length} record(s) · One decision for the entire batch
            </p>
            ${p.undoOf ? html`<p>Reverses ${p.undoOf}</p>` : ""}${p.steps.map(
              diff,
            )}`
        : p.kind === "resume"
          ? html`<p>This replaces the public PDF and removes older versions.</p>
              ${value(p.source)}`
          : html`<section>
              <h2>Project image · ${p.kind}</h2>
              ${"project" in p
                ? html`<p>${p.project.title}</p>
                    <small>Current image</small>${value(p.project.image_url)}`
                : ""}
              ${p.kind === "capture"
                ? html`<p>Capture URL</p>
                    ${value(p.project.project_url)}`
                : ""}
              ${"url" in p
                ? html`<img src="${p.url}" alt="Selected image" />${value(
                      p.url,
                    )}`
                : ""}
              ${stage
                ? html`<p>
                    Publication requires a second decision after you see the
                    preview.
                  </p>`
                : ""}
              ${r.status === "preview"
                ? html`<img
                      src="/review/${r.id}/preview"
                      alt="New image preview"
                    /><small>SHA-256 ${r.digest}</small>`
                : ""}
            </section>`}
      ${r.result?.message ? html`<p>${r.result.message}</p>` : ""}
      ${r.result?.url ? value(r.result.url) : ""}
      ${["pending", "preview"].includes(r.status)
        ? html`<form method="post" enctype="multipart/form-data">
            ${hidden(csrf)}
            ${upload
              ? html`<label
                  >Choose a JPEG, PNG, WebP or AVIF file up to 8 MiB<input
                    name="image"
                    type="file"
                    accept="image/jpeg,image/png,image/webp,image/avif"
                /></label>`
              : ""}
            <footer>
              <button class="no" name="action" value="reject">Reject</button>
              ${enabled
                ? html`<button
                    class="yes"
                    name="action"
                    value="${stage ? "stage" : "approve"}"
                  >
                    ${label}
                  </button>`
                : "Publishing is disabled"}
            </footer>
          </form>`
        : ""}
      <details>
        <summary>Activity</summary>
        ${events.map(
          (e) =>
            html`<small>${e.happened_at.toISOString()} · ${e.status}</small>`,
        )}
      </details>`,
  );
}
