import { PGlite } from "@electric-sql/pglite";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { after, before, test } from "node:test";
import { acquisitionConnection } from "../lib/acquisition/connection";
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
} from "../lib/acquisition/queries";
import { CLOSED } from "../lib/acquisition/statuses";

const db = await PGlite.create();
const id = (n: number) =>
  `00000000-0000-0000-0000-${String(n).padStart(12, "0")}`;
const now = "2026-03-29T16:00:00Z";
const human = ["human_reply"];
const expectedStart = new Date("2026-03-22T23:00:00Z");
const expectedEnd = new Date("2026-03-29T22:00:00Z");

before(async () => {
  await db.exec(
    await readFile(
      new URL("./fixtures/acquisition.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec(
    await readFile(
      new URL("../../supabase/setup/acquisition-reader.sql", import.meta.url),
      "utf8",
    ),
  );
  await db.exec("set role portfolio_acquisition_reader");
});

after(async () => db.close());

test("Vercel PEM config requires verified TLS and rejects URL overrides", () => {
  const url = "postgresql://reader:example@localhost:6543/postgres";
  const ca = "-----BEGIN CERTIFICATE-----\nfixture\n-----END CERTIFICATE-----";
  assert.deepEqual(acquisitionConnection(url, ca.replaceAll("\n", "\\n")), {
    connectionString: url,
    ssl: { ca, rejectUnauthorized: true },
  });
  assert.throws(() => acquisitionConnection(url + "?sslmode=disable", ca));
  assert.deepEqual(acquisitionConnection(url + "?sslmode=verify-full"), {
    connectionString: url + "?sslmode=verify-full",
  });
});

test("scoped reader sees only granted columns and browser roles cannot read the CRM", async () => {
  await assert.rejects(
    db.query("select body_text from freelance_crm.messages"),
    /permission denied/,
  );
  await assert.rejects(
    db.query("delete from freelance_crm.leads"),
    /permission denied/,
  );
  assert.deepEqual(
    (await db.query("select key from freelance_crm.settings")).rows,
    [{ key: "timezone" }],
  );
  for (const role of ["anon", "authenticated"]) {
    await db.exec(`set role ${role}`);
    try {
      await assert.rejects(
        db.query("select id from freelance_crm.leads"),
        /permission denied/,
      );
    } finally {
      await db.exec("set role portfolio_acquisition_reader");
    }
  }
});

test("Monday boundaries in Paris use local time through daylight saving", async () => {
  const {
    rows: [{ timezone }],
  } = await db.query<{ timezone: string }>(settingsSql);
  assert.equal(timezone, "Europe/Paris");
  const {
    rows: [week],
  } = await db.query<{ starts: Date; ends: Date; tomorrow: Date }>(windowSql, [
    timezone,
    now,
    0,
  ]);
  assert.deepEqual(week, {
    starts: expectedStart,
    ends: expectedEnd,
    tomorrow: expectedEnd,
  });
  assert.equal((week.ends.getTime() - week.starts.getTime()) / 3600000, 167);
  const {
    rows: [previous],
  } = await db.query<{ ends: Date }>(windowSql, [timezone, now, 1]);
  assert.deepEqual(previous.ends, expectedStart);
});

test("queue keeps earliest proposal, respects auto replies, and excludes stale, blocked and closed leads", async () => {
  const { rows } = await db.query<{ id: string; follow_state: string | null }>(
    queueSql,
    [NON_HUMAN, expectedEnd],
  );
  assert.deepEqual(
    rows.map(({ id, follow_state }) => [id, follow_state]),
    [
      [id(2), "approved"],
      [id(1), "proposed"],
      [id(10), null],
      [id(8), null],
      [id(9), null],
    ],
  );
  const { rows: replies } = await db.query<{ id: string; kind: string }>(
    latestRepliesSql,
    [human, NON_HUMAN, [...CLOSED, "on_hold"], now],
  );
  assert.deepEqual(
    replies.map((row) => [row.id, row.kind]),
    [
      [id(4), "human"],
      [id(11), "unclassified"],
    ],
  );
});

test("pipeline searches and filters before paging, preserving leads at the same company", async () => {
  const active = ["active", CLOSED, "awaiting_reply", "", "sample company"];
  assert.deepEqual((await db.query(countSql, active)).rows, [{ total: 7 }]);
  const first = await db.query<{ id: string }>(pipelineSql, [
    ...active,
    1,
    0,
    NON_HUMAN,
  ]);
  const second = await db.query<{ id: string }>(pipelineSql, [
    ...active,
    1,
    1,
    NON_HUMAN,
  ]);
  assert.deepEqual([first.rows[0].id, second.rows[0].id], [id(2), id(3)]);
  const linkedin = ["all", CLOSED, "", "LinkedIn", "sample company"];
  assert.deepEqual((await db.query(countSql, linkedin)).rows, [{ total: 2 }]);
  const closed = ["closed", CLOSED, "not_interested", "", ""];
  assert.equal(
    (await db.query<{ id: string }>(pipelineSql, [...closed, 20, 0, NON_HUMAN]))
      .rows[0].id,
    id(7),
  );
  assert.deepEqual((await db.query(channelsSql)).rows, [
    { channel: "LinkedIn" },
    { channel: "Unknown" },
  ]);
});

test("weekly recorded metrics count first send across history, linked follow-ups and unique human replies", async () => {
  const { rows } = await db.query(weeklySql, [
    expectedStart,
    expectedEnd,
    human,
  ]);
  assert.deepEqual(rows, [
    { metric: "First contacts", channel: "Email", count: 7 },
    { metric: "Follow-ups sent", channel: "Email", count: 1 },
    { metric: "Human replies", channel: "Email", count: 1 },
    { metric: "New leads", channel: "LinkedIn", count: 1 },
    { metric: "New leads", channel: "Unknown", count: 1 },
  ]);
  assert.deepEqual((await db.query(winsSql)).rows, [{ count: 0 }]);
});

test("details retain closure and associations, omitting raw payloads and message bodies", async () => {
  const {
    rows: [lead],
  } = await db.query<{ closure_reason: string }>(detailSql, [NON_HUMAN, id(7)]);
  assert.equal(lead.closure_reason, "Stopped pursuing");
  const {
    rows: [blocked],
  } = await db.query<{ next_action: string | null; recipient_state: string }>(
    detailSql,
    [NON_HUMAN, id(3)],
  );
  assert.equal(blocked.recipient_state, "blocked");
  assert.equal(blocked.next_action, null);
  const { rows: contacts } = await db.query<{ associated: boolean }>(
    contactsSql,
    [id(1)],
  );
  assert.equal(contacts.filter((contact) => contact.associated).length, 1);
  assert.equal((await db.query(followUpsSql, [id(1)])).rows.length, 3);
  const { rows: timeline } = await db.query<{ title: string; kind: string }>(
    timelineSql,
    [id(1)],
  );
  assert.equal(timeline.length, 5);
  assert.equal(timeline.filter(({ kind }) => kind === "activity").length, 1);
  assert.doesNotMatch(
    JSON.stringify(timeline),
    /APP_PRIVATE_MESSAGE_BODY|job_noise/,
  );
});
