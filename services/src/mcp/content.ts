import { iconNames } from "lucide-react/dynamic.mjs";
import { randomUUID } from "node:crypto";
import { isDeepStrictEqual } from "node:util";
import { z } from "zod";
import type { Pool } from "pg";
import {
  sanitizeRichText,
  hasRichTextContent,
} from "../generators/resume/rich-text.js";
import { publicUrl } from "../services/project-image.service.js";
import type { Tables } from "../types/database.types.js";

const text = z.string().trim().min(1).max(5000);
const rich = z.string().max(60000).transform(sanitizeRichText);
const icons = new Set<string>(iconNames);
const icon = z
  .string()
  .refine((value) => icons.has(value), "Expected a Lucide icon name");
const tags = z.array(text).max(100);
const link = z.union([publicUrl, z.literal("")]).nullable();
const fields = {
  projects: z.strictObject({
    title: text.regex(/[a-zA-Z0-9]/),
    description: text,
    category: text,
    long_description: rich.nullable().optional(),
    project_url: link.optional(),
    tags: tags.optional(),
    employer: text.nullable().optional(),
    role: text.nullable().optional(),
    year: text.nullable().optional(),
    problem: rich.nullable().optional(),
    solution: rich.nullable().optional(),
    features: tags.optional(),
    tech_stack: z
      .array(z.strictObject({ name: text, icon, description: text }))
      .max(100)
      .optional(),
    featured: z.boolean().optional(),
    display_order: z.int32().optional(),
  }),
  experiences: z.strictObject({
    company_name: text,
    company_description: rich.nullable().optional(),
    company_website: link.optional(),
    position: text.min(3),
    location: text.min(3),
    from: z.iso.date(),
    to: z.iso.date().nullable().optional(),
    job_description: rich.refine(hasRichTextContent),
  }),
  skills: z.strictObject({ name: text, skill_category_id: z.uuid() }),
  skill_categories: z.strictObject({
    name: text,
    description: text,
    icon,
    is_highlighted: z.boolean().optional(),
  }),
};

const resources = [
  "projects",
  "experiences",
  "skills",
  "skill_categories",
] as const;
const operations = resources.flatMap((table) => [
  z.strictObject({
    op: z.literal("create"),
    table: z.literal(table),
    data: fields[table],
  }),
  z.strictObject({
    op: z.literal("update"),
    table: z.literal(table),
    id: z.uuid(),
    data: fields[table].partial(),
  }),
]);
export const batch = z
  .array(
    z.union([
      ...operations,
      z.strictObject({
        op: z.literal("delete"),
        table: z.enum(resources),
        id: z.uuid(),
      }),
      z.strictObject({
        op: z.literal("setting"),
        key: z.string().min(1),
        value: z.union([z.string(), tags, z.record(z.string(), z.unknown())]),
      }),
    ]),
  )
  .min(1)
  .max(50);
export type Table = (typeof resources)[number] | "site_settings";
export type Row = { id: string; [key: string]: unknown };
export type Step = {
  table: Table;
  id: string;
  before: Row | null;
  after: Row | null;
};
export class Invalid extends Error {}
export const conflict = "The portfolio has changed. Request a new review.";

function setting(row: Row, value: unknown) {
  if (row.key === "resume_link")
    throw new Invalid("Use propose_resume_generation");
  const type = (row.structure as { type?: string })?.type;
  if (type === "array") return tags.min(1).parse(value);
  if (type === "paragraph") return rich.refine(hasRichTextContent).parse(value);
  if (type === "json") return z.json().parse(value);
  if (type !== "string") throw new Invalid("Unsupported setting structure");
  if (row.key === "email") return z.email().parse(value);
  if (
    [
      "linked_in",
      "github",
      "gitlab",
      "telegram",
      "stackoverflow",
      "whatsapp",
    ].includes(String(row.key))
  )
    return publicUrl.parse(value);
  return text.parse(value);
}

export class Portfolio {
  constructor(public db: Pool) {}

  async rows<T extends Table>(table: T): Promise<(Tables<T> & Row)[]> {
    if (![...resources, "site_settings"].includes(table))
      throw new Invalid("Invalid table");
    // Selecting JSON preserves date and timestamp precision for database comparisons.
    const { rows } = await this.db.query(
      `select to_jsonb(t) as data from public.${table} t order by id`,
    );
    return rows.map((row) => row.data);
  }

  async snapshot() {
    const [projects, experiences, skills, skill_categories, site_settings] =
      await Promise.all([
        this.rows("projects"),
        this.rows("experiences"),
        this.rows("skills"),
        this.rows("skill_categories"),
        this.rows("site_settings"),
      ]);
    return { projects, experiences, skills, skill_categories, site_settings };
  }

  async prepare(operations: z.infer<typeof batch>) {
    const current = await this.snapshot();
    const steps: Step[] = [];
    for (const op of operations) {
      if (op.op === "setting") {
        const before = current.site_settings.find((s) => s.key === op.key);
        if (!before) throw new Invalid("Unknown setting");
        steps.push({
          table: "site_settings",
          id: before.id,
          before,
          after: { ...before, value: setting(before, op.value) },
        });
        continue;
      }
      const table = op.table;
      const id = op.op === "create" ? randomUUID() : op.id;
      const before = current[table].find((r) => r.id === id) ?? null;
      if (!before && op.op !== "create") throw new Invalid("Record not found");
      if (op.op === "delete") {
        steps.push({ table, id, before, after: null });
        continue;
      }
      const defaults =
        table === "projects"
          ? {
              image_url: "",
              tags: [],
              features: [],
              tech_stack: [],
              featured: false,
              display_order: 0,
            }
          : table === "skill_categories"
            ? { is_highlighted: false }
            : {};
      const after: Row = { ...(before ?? defaults), ...op.data, id };
      if (table === "projects") {
        after.slug = String(after.title)
          .replace(/[^a-zA-Z0-9]+/g, "-")
          .toLowerCase();
        if (current.projects.some((p) => p.id !== id && p.slug === after.slug))
          throw new Invalid("Project slug is already in use");
      }
      if (
        table === "experiences" &&
        after.to &&
        String(after.from) > String(after.to)
      )
        throw new Invalid("Invalid experience date range");
      if (
        table === "skills" &&
        !current.skill_categories.some((c) => c.id === after.skill_category_id)
      )
        throw new Invalid("Unknown category");
      if (isDeepStrictEqual(before, after))
        throw new Invalid("No changes to this record");
      steps.push({ table, id, before, after });
    }
    const deleted = steps
      .filter((s) => s.table === "skill_categories" && !s.after)
      .map((s) => s.id);
    for (const skill of current.skills.filter((s) =>
      deleted.includes(s.skill_category_id),
    )) {
      if (!steps.some((s) => s.table === "skills" && s.id === skill.id)) {
        steps.push({
          table: "skills",
          id: skill.id,
          before: skill,
          after: null,
        });
      }
    }
    if (
      steps.some(
        (s) =>
          s.table === "skills" &&
          s.after &&
          deleted.includes(String(s.after.skill_category_id)),
      )
    ) {
      throw new Invalid("Cannot assign skills to a deleted category");
    }
    if (new Set(steps.map((s) => s.table + s.id)).size !== steps.length)
      throw new Invalid("Combine changes to each record");
    return steps.sort(
      (a, b) => Number(deleted.includes(a.id)) - Number(deleted.includes(b.id)),
    );
  }

  async reverse(steps: Step[]) {
    const current = await this.snapshot();
    return [...steps].reverse().map(({ table, id, before, after }) => {
      if (
        !isDeepStrictEqual(
          current[table].find((r) => r.id === id) ?? null,
          after,
        )
      )
        throw new Invalid(conflict);
      if (
        table === "skill_categories" &&
        !before &&
        current.skills.some(
          (s) =>
            s.skill_category_id === id &&
            !steps.some((step) => step.table === "skills" && step.id === s.id),
        )
      )
        throw new Invalid(conflict);
      return { table, id, before: after, after: before };
    });
  }
}
