import { createHash } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { Pool } from "pg";
import {
  ProjectImages,
  imagePath,
  usesImage,
  publicUrl,
} from "../services/project-image.service.js";
import { ResumeService } from "../services/resume.service.js";
import { buildResumeData } from "../generators/resume/getResumeData.js";
import type { ResumeData } from "../generators/resume/types.js";
import {
  Portfolio,
  Invalid,
  conflict,
  type Step,
  type Row,
} from "./content.js";
import type { Settings } from "./config.js";

export const imageInput = z.discriminatedUnion("action", [
  z.strictObject({
    action: z.enum(["capture", "upload", "detach"]),
    projectId: z.uuid(),
  }),
  z.strictObject({
    action: z.literal("attach"),
    projectId: z.uuid(),
    path: imagePath,
  }),
  z.strictObject({ action: z.literal("delete"), path: imagePath }),
]);

type Payload =
  | { kind: "batch"; steps: Step[]; undoOf?: string }
  | { kind: "resume"; snapshot: unknown; source: ResumeData }
  | { kind: "upload" | "capture" | "detach"; project: Row }
  | { kind: "attach"; project: Row; path: string; version: string; url: string }
  | { kind: "delete"; path: string; version: string; url: string };
export type Change = {
  id: string;
  summary: string;
  status: string;
  client_id: string;
  payload: Payload;
  expires_at: Date;
  created_at: Date;
  digest: string | null;
  result: { steps?: Step[]; message?: string; url?: string } | null;
};
export function displayChange(change: Change) {
  const { payload, ...rest } = change;
  return {
    ...rest,
    payload:
      payload.kind === "resume"
        ? { kind: "resume", source: payload.source }
        : payload,
  };
}

export class Requests {
  portfolio: Portfolio;
  constructor(
    public db: Pool,
    public settings: Settings,
    public images = new ProjectImages(),
  ) {
    this.portfolio = new Portfolio(db);
  }
  get owner() {
    return this.settings.PORTFOLIO_OWNER_ID;
  }

  async submit(client: string, summary: string, payload: Payload) {
    const {
      rows: [row],
    } = await this.db.query(
      "insert into portfolio_private.requests(owner_id,client_id,summary,payload) values($1,$2,$3,$4) returning id,status,expires_at",
      [this.owner, client, summary, payload],
    );
    return {
      ...row,
      reviewUrl: this.settings.MCP_ORIGIN + "/review/" + row.id,
      published: false,
    };
  }

  async get(id: string) {
    const {
      rows: [row],
    } = await this.db.query<Change>(
      `
      select r.id,r.summary,r.client_id,r.payload,r.created_at,r.expires_at,r.result,a.digest,case when status in ('pending','preview') and expires_at<=now() then 'expired' else status end as status
      from portfolio_private.requests r left join portfolio_private.assets a on a.request_id=r.id
      where r.id=$1 and owner_id=$2 and created_at>now()-interval '90 days'`,
      [id, this.owner],
    );
    if (!row) throw new Invalid("Unknown request");
    return row;
  }

  async history(offset: number, limit: number) {
    return (
      await this.db.query(
        `
      select id,summary,client_id,payload->>'kind' as kind,created_at,expires_at,
        case when status in ('pending','preview') and expires_at<=now() then 'expired' else status end as status
      from portfolio_private.requests where owner_id=$1 and created_at>now()-interval '90 days'
      order by created_at desc limit $2 offset $3`,
        [this.owner, limit, offset],
      )
    ).rows;
  }

  async undo(client: string, id: string) {
    const r = await this.get(id);
    if (
      r.status !== "applied" ||
      r.payload.kind !== "batch" ||
      !r.result?.steps
    )
      throw new Invalid("Only a published content batch can be undone");
    const steps = await this.portfolio.reverse(r.result.steps);
    return this.submit(client, "Undo " + r.summary, {
      kind: "batch",
      steps,
      undoOf: id,
    });
  }

  async image(client: string, input: z.infer<typeof imageInput>) {
    const projects = await this.portfolio.rows("projects");
    const file =
      "path" in input
        ? (await this.images.list()).find((f) => f.path === input.path)
        : null;
    if ("path" in input && !file) throw new Invalid("Image not found");
    if (input.action === "delete") {
      if (!file || projects.some((p) => usesImage(p.image_url, file.url)))
        throw new Invalid("Image is still in use");
      return this.submit(client, "Permanently delete unused image", {
        kind: "delete",
        ...file,
      });
    }
    const project = projects.find((p) => p.id === input.projectId);
    if (!project) throw new Invalid("Unknown project");
    if (
      input.action === "capture" &&
      !publicUrl.safeParse(project.project_url).success
    )
      throw new Invalid("Set the project URL first");
    if (input.action === "attach") {
      if (!file) throw new Invalid("Image not found");
      return this.submit(client, "Attach existing project image", {
        kind: "attach",
        project,
        ...file,
      });
    }
    return this.submit(client, input.action + " image for " + project.title, {
      kind: input.action,
      project,
    });
  }

  async snapshot() {
    type Snapshot = Awaited<ReturnType<Portfolio["snapshot"]>>;
    return (
      await this.db.query("select portfolio_private.resume_snapshot() as data")
    ).rows[0].data as { [K in keyof Snapshot]: Snapshot[K] | null };
  }

  async resume(client: string) {
    const snapshot = await this.snapshot();
    const source = buildResumeData(
      snapshot.site_settings ?? [],
      snapshot.experiences ?? [],
      snapshot.projects ?? [],
      (snapshot.skill_categories ?? []).map((category) => ({
        ...category,
        skills: (snapshot.skills ?? []).filter(
          (s) => s.skill_category_id === category.id,
        ),
      })),
    );
    return this.submit(client, "Regenerate and publish résumé PDF", {
      kind: "resume",
      snapshot,
      source,
    });
  }

  async transition(
    change: Change,
    status: string,
    result: Record<string, string> | null = null,
  ) {
    const { rowCount } = await this.db.query(
      `
      update portfolio_private.requests set status=$1,updated_at=now(),result=$2
      where id=$3 and owner_id=$4 and status=$5 and (expires_at>clock_timestamp() or status='processing')`,
      [status, result, change.id, this.owner, change.status],
    );
    if (!rowCount) throw new Invalid("Request already decided or expired");
  }

  async preview(id: string) {
    const {
      rows: [asset],
    } = await this.db.query(
      `
      select a.bytes from portfolio_private.assets a join portfolio_private.requests r on r.id=a.request_id
      where r.id=$1 and owner_id=$2 and status in ('preview','processing') and expires_at>now()`,
      [id, this.owner],
    );
    if (!asset) throw new Invalid("Preview unavailable");
    return asset.bytes as Buffer;
  }

  async decide(r: Change, action: string, file?: File) {
    if (!["preview", "pending"].includes(r.status))
      throw new Invalid("This review is closed");
    if (action === "reject") return this.transition(r, "rejected");
    if (this.settings.MCP_PUBLISH_ENABLED !== "true")
      throw new Invalid("Publishing is disabled");
    const p = r.payload;
    const staging =
      r.status === "pending" && (p.kind === "capture" || p.kind === "upload");
    if (action !== (staging ? "stage" : "approve"))
      throw new Invalid("Invalid decision");
    if (staging && p.kind === "upload" && !file)
      throw new Invalid("Choose an image");
    if (p.kind !== "batch") await this.transition(r, "processing");
    const processing = {
      ...r,
      status: p.kind === "batch" ? "pending" : "processing",
    };
    try {
      if (p.kind === "batch") {
        await this.db.query("select portfolio_private.apply_batch($1,$2)", [
          r.id,
          this.owner,
        ]);
        return;
      }
      const publish = async (url: string) => {
        await this.db.query(
          "select portfolio_private.publish_asset($1,$2,$3)",
          [r.id, this.owner, url],
        );
      };
      if (p.kind === "resume") {
        if (!isDeepStrictEqual(p.snapshot, await this.snapshot()))
          throw new Invalid(conflict);
        await ResumeService.make().generateAndUpload(publish, p.source);
        return;
      }
      if (
        "project" in p &&
        !isDeepStrictEqual(
          p.project,
          (await this.portfolio.rows("projects")).find(
            (project) => project.id === p.project.id,
          ),
        )
      )
        throw new Invalid(conflict);
      if (p.kind === "delete" || p.kind === "attach") {
        if (
          !(await this.images.list()).some(
            (f) => f.path === p.path && f.version === p.version,
          )
        )
          throw new Invalid(conflict);
        if (p.kind === "attach") return await publish(p.url);
        await this.db.query("select portfolio_private.reserve_removal($1,$2)", [
          p.url,
          r.id,
        ]);
        try {
          await this.images.remove(p.path);
        } catch (error) {
          await this.db.query(
            "delete from portfolio_private.removals where request_id=$1",
            [r.id],
          );
          throw error;
        }
        await this.transition(processing, "applied");
        return;
      }
      if (p.kind === "detach") return await publish("");
      if (staging) {
        const bytes =
          p.kind === "capture"
            ? await this.images.capture(String(p.project.project_url))
            : await this.images.normalize(
                Buffer.from(await file!.arrayBuffer()),
              );
        const digest = createHash("sha256").update(bytes).digest("hex");
        await this.db.query(
          "insert into portfolio_private.assets(request_id,bytes,digest) values($1,$2,$3)",
          [r.id, bytes, digest],
        );
        await this.transition(processing, "preview");
        return;
      }
      const bytes = await this.preview(r.id);
      if (createHash("sha256").update(bytes).digest("hex") !== r.digest)
        throw new Invalid(conflict);
      const path = "projects/" + r.id + ".webp";
      const url = await this.images.upload(bytes, path);
      try {
        await publish(url);
      } catch (error) {
        if ((error as { code?: string }).code === "P4001")
          await this.images.remove(path);
        throw error;
      }
    } catch (error) {
      const stale =
        error instanceof Invalid ||
        (error as { code?: string }).code === "P4001";
      const message = stale
        ? conflict
        : "Could not complete the request. Check the current state before proposing a retry.";
      await this.transition(processing, stale ? "stale" : "failed", {
        message,
      });
      throw new Invalid(message);
    }
  }

  async cleanup() {
    await this.db
      .query(`update portfolio_private.requests set status='expired', updated_at=now()
      where status in ('pending','preview') and expires_at<=now()`);
    await this.db
      .query(`update portfolio_private.requests set status='failed', updated_at=now(),
      result='{"message":"Operation interrupted. Verify the current state before retrying."}'
      where status='processing' and updated_at<now()-interval '15 minutes'`);
    await this.db.query(
      "delete from portfolio_private.assets using portfolio_private.requests r where r.id=request_id and r.status not in ('processing','preview')",
    );
    await this.db.query(
      "delete from portfolio_private.requests where created_at<now()-interval '90 days'",
    );
    await this.db.query(
      "delete from portfolio_private.oauth where expires_at<=now()",
    );
  }
}
