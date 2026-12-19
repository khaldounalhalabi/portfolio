import "server-only";

import { requirePortfolioOwner } from "@/lib/portfolio-owner";
import { Pool, type PoolClient } from "pg";
import { acquisitionConnection } from "./connection";
import {
  NON_HUMAN,
  channelsSql,
  contactsSql,
  countSql,
  detailSql,
  followUpsSql,
  latestRepliesSql,
  pipelineSql,
  queueSql,
  settingsSql,
  timelineSql,
  weeklySql,
  windowSql,
  winsSql,
} from "./queries";
import { CLOSED, STATUS_LABELS, type Status } from "./statuses";

type RecipientState = "blocked" | "verified" | "unknown";

export type Lead = {
  id: string;
  company: string;
  title: string;
  status: Status;
  fit_score: number | null;
  discovery_channel: string;
  outreach_channel: string;
  latest_touch: Date | null;
  next_action: string | null;
  recipient_state: RecipientState;
  due_at: Date | null;
  follow_state: "proposed" | "approved" | null;
};

type Detail = Pick<
  Lead,
  | "id"
  | "company"
  | "title"
  | "status"
  | "fit_score"
  | "discovery_channel"
  | "next_action"
  | "recipient_state"
> & {
  fit_reason: string | null;
  recommended_service: string | null;
  demand_type: string;
  evidence_url: string | null;
  evidence_date: string | null;
  evidence_verified_at: Date | null;
  eligibility_notes: string | null;
  context_updated_at: Date | null;
  handover_summary: string | null;
  outreach_channel: string;
  portfolio_match: string | null;
  original_outreach_url: string | null;
  closure_reason: string | null;
  website: string | null;
  market: string | null;
};

type Contact = {
  id: string;
  name: string | null;
  email: string | null;
  job_title: string | null;
  verification_status: string;
  source_url: string | null;
  associated: boolean;
  suppressed: boolean;
};

type FollowUp = {
  step: number;
  state: string;
  due_at: Date;
  sent_at: Date | null;
};
type Timeline = {
  id: string;
  kind: "inbound" | "outbound" | "note" | "activity";
  occurred_at: Date;
  title: string | null;
  text: string | null;
  classification: string | null;
  thread: string | null;
  url: string | null;
};
type Reply = Pick<Lead, "id" | "company" | "title"> & {
  occurred_at: Date;
  kind: "human" | "unclassified";
};

export type Metric =
  | "New leads"
  | "First contacts"
  | "Follow-ups sent"
  | "Human replies";
type WeeklyRow = { metric: Metric; channel: string; count: number };
type Window = { starts: Date; ends: Date; tomorrow: Date };

type Search = Record<string, string | string[] | undefined>;
const PAGE_SIZE = 20;
const UNCLASSIFIED = ["unknown", "unclassified", "uncertain", "unreviewed"];

export function parseFilters(search: Search) {
  function value(key: string) {
    const raw = search[key];
    return typeof raw === "string" ? raw.trim() : "";
  }
  const scope = value("scope");
  const status = value("status");
  const page = Number(value("page"));
  return {
    scope: scope === "closed" || scope === "all" ? scope : "active",
    status: Object.hasOwn(STATUS_LABELS, status) ? status : "",
    channel: value("channel").slice(0, 100),
    q: value("q").slice(0, 120),
    page: Number.isSafeInteger(page) && page > 0 ? Math.min(page, 1000000) : 1,
    week: value("week") === "previous" ? "previous" : "current",
  } as const;
}

export type Filters = ReturnType<typeof parseFilters>;

let pool: Pool | undefined;

async function readCrm<T>(read: (client: PoolClient) => Promise<T>) {
  await requirePortfolioOwner();

  const url = process.env.ACQUISITION_DATABASE_URL;
  if (!url) return { state: "missing" } as const;

  let client: PoolClient | undefined;
  let discard = false;
  try {
    pool ??= new Pool({
      ...acquisitionConnection(url, process.env.ACQUISITION_DATABASE_CA_PEM),
      max: 2,
      connectionTimeoutMillis: 5000,
      idleTimeoutMillis: 10000,
    });
    // Idle connection errors must not include driver diagnostics or row values.
    if (!pool.listenerCount("error")) pool.on("error", () => {});
    client = await pool.connect();
    await client.query("begin isolation level repeatable read read only");
    await client.query("set local statement_timeout = '8s'");
    const data = await read(client);
    await client.query("commit");
    return { state: "ready", data } as const;
  } catch {
    // Drop the connection after any failure, including a failed transaction.
    discard = true;
    return { state: "error" } as const;
  } finally {
    client?.release(discard);
  }
}

async function timezone(client: PoolClient) {
  const { rows } = await client.query<{ timezone: string }>(settingsSql);
  return rows[0].timezone;
}

async function readPipeline(
  client: PoolClient,
  filters: Filters,
  zone: string,
) {
  const filterValues = [
    filters.scope,
    CLOSED,
    filters.status,
    filters.channel,
    filters.q,
  ];
  const {
    rows: [{ total }],
  } = await client.query<{ total: number }>(countSql, filterValues);
  const pages = Math.max(1, Math.ceil(total / PAGE_SIZE));
  const page = Math.min(filters.page, pages);
  const { rows: pipeline } = await client.query<Lead>(pipelineSql, [
    ...filterValues,
    PAGE_SIZE,
    (page - 1) * PAGE_SIZE,
    NON_HUMAN,
  ]);
  const { rows: channels } = await client.query<{ channel: string }>(
    channelsSql,
  );
  return { pipeline, channels, total, page, pages, zone, filters };
}

export function getAcquisitionPipeline(filters: Filters) {
  return readCrm(async (client) =>
    readPipeline(client, filters, await timezone(client)),
  );
}

export type PipelineResult = Awaited<ReturnType<typeof getAcquisitionPipeline>>;

export function getAcquisition(filters: Filters) {
  return readCrm(async (client) => {
    const zone = await timezone(client);
    const now = new Date();
    const {
      rows: [week],
    } = await client.query<Window>(windowSql, [
      zone,
      now,
      filters.week === "previous" ? 1 : 0,
    ]);
    const human = (process.env.ACQUISITION_HUMAN_CLASSIFICATIONS ?? "")
      .split(",")
      .map((value) => value.trim().toLowerCase())
      .filter(
        (value) =>
          value && !NON_HUMAN.includes(value) && !UNCLASSIFIED.includes(value),
      );
    const pipeline = await readPipeline(client, filters, zone);
    const { rows: queue } = await client.query<Lead>(queueSql, [
      NON_HUMAN,
      week.tomorrow,
    ]);
    const { rows: replies } = await client.query<Reply>(latestRepliesSql, [
      human,
      NON_HUMAN,
      [...CLOSED, "on_hold"],
      now,
    ]);
    const { rows: metrics } = await client.query<WeeklyRow>(weeklySql, [
      week.starts,
      week.ends,
      human,
    ]);
    const {
      rows: [{ count: won }],
    } = await client.query<{ count: number }>(winsSql);
    return {
      pipeline,
      queue,
      replies,
      metrics,
      won,
      week,
      zone,
      humanMapped: human.length > 0,
    };
  });
}

export function getAcquisitionLead(id: string) {
  return readCrm(async (client) => {
    if (!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id)) return null;
    const {
      rows: [lead],
    } = await client.query<Detail>(detailSql, [NON_HUMAN, id]);
    if (!lead) return null;
    const zone = await timezone(client);
    const { rows: contacts } = await client.query<Contact>(contactsSql, [id]);
    const { rows: followUps } = await client.query<FollowUp>(followUpsSql, [
      id,
    ]);
    const { rows: timeline } = await client.query<Timeline>(timelineSql, [id]);
    return { lead, zone, contacts, followUps, timeline };
  });
}
