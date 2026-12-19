import {
  getAcquisition,
  parseFilters,
  type Lead,
  type Metric,
} from "@/lib/acquisition/data";
import { Pipeline } from "./pipeline";
import {
  AcquisitionStatus,
  LeadLink,
  Panel,
  Stage,
  acquisitionPath,
  formatTime,
  linkStyle,
  muted,
} from "./view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Acquisition" };

function QueueLeads({
  leads,
  zone,
  followUps,
}: {
  leads: Lead[];
  zone: string;
  followUps?: boolean;
}) {
  if (!leads.length)
    return (
      <p className={muted}>
        {followUps ? "No current follow-ups due." : "No new leads to review."}
      </p>
    );

  return (
    <ul className="divide-y">
      {leads.map((lead) => (
        <li
          key={lead.id}
          className="grid gap-2 py-3 sm:grid-cols-[minmax(0,1.5fr)_minmax(0,2fr)_auto]"
        >
          <LeadLink lead={lead} />
          <div className="min-w-0 text-sm break-words">
            {followUps ? (
              <>
                <p>
                  {lead.follow_state === "approved"
                    ? "Approved follow-up due"
                    : "Review follow-up"}
                </p>
                {lead.recipient_state !== "verified" && (
                  <p className={muted}>Review recipient before any outreach</p>
                )}
              </>
            ) : (
              <>
                <Stage status={lead.status} />
                <p className="mt-1">
                  {lead.recipient_state === "blocked"
                    ? "Outreach blocked · Review lead"
                    : "Review opportunity and recipient"}
                </p>
                {lead.recipient_state !== "blocked" && (
                  <p className={muted}>
                    {lead.next_action || "No next action recorded"}
                  </p>
                )}
              </>
            )}
          </div>
          {lead.due_at && (
            <time className={muted} dateTime={lead.due_at.toISOString()}>
              {formatTime(lead.due_at, zone)}
            </time>
          )}
        </li>
      ))}
    </ul>
  );
}

export default async function AcquisitionPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const filters = parseFilters({ week: (await searchParams).week });
  const result = await getAcquisition(filters);
  return (
    <main className="mx-auto w-full max-w-7xl min-w-0 space-y-6 px-4 lg:px-6">
      <header>
        <h1 className="text-2xl font-semibold tracking-tight">Acquisition</h1>
        {result.state === "ready" && (
          <p className={muted}>CRM timezone · {result.data.zone}</p>
        )}
      </header>
      {result.state === "ready" ? (
        <Dashboard selectedWeek={filters.week} data={result.data} />
      ) : (
        <AcquisitionStatus state={result.state} />
      )}
    </main>
  );
}

type DashboardData = Extract<
  Awaited<ReturnType<typeof getAcquisition>>,
  { state: "ready" }
>["data"];

function Dashboard({
  data,
  selectedWeek,
}: {
  data: DashboardData;
  selectedWeek: "current" | "previous";
}) {
  const { queue, zone, replies, pipeline, week, metrics, won, humanMapped } =
    data;
  const sections = [
    {
      kind: "human",
      label: "Recent human replies",
      empty: humanMapped
        ? "No recorded human replies in the past 14 days."
        : "Human reply classifications have yet to be verified.",
    },
    {
      kind: "unclassified",
      label: "Unclassified inbound",
      empty: "No unclassified inbound in the past 14 days.",
    },
  ];
  const metricNames: Metric[] = [
    "New leads",
    "First contacts",
    "Follow-ups sent",
    "Human replies",
  ];

  return (
    <>
      <Panel title="Action queue">
        <div className="space-y-5">
          <section>
            <h3 className="mb-2 text-sm font-semibold">Follow-ups due</h3>
            <QueueLeads
              leads={queue.filter((lead) => lead.status === "awaiting_reply")}
              zone={zone}
              followUps
            />
          </section>
          {sections.map(({ kind, label, empty }) => {
            const rows = replies.filter((reply) => reply.kind === kind);
            return (
              <section key={kind}>
                <h3 className="mb-2 text-sm font-semibold">{label}</h3>
                {rows.length ? (
                  <ul className="divide-y">
                    {rows.map((reply) => (
                      <li
                        key={reply.id}
                        className="flex flex-wrap items-start justify-between gap-2 py-3"
                      >
                        <LeadLink lead={reply} />
                        <time
                          className={muted}
                          dateTime={reply.occurred_at.toISOString()}
                        >
                          {formatTime(reply.occurred_at, zone)}
                        </time>
                      </li>
                    ))}
                  </ul>
                ) : (
                  <p className={muted}>{empty}</p>
                )}
              </section>
            );
          })}
          <section>
            <h3 className="mb-2 text-sm font-semibold">New leads to review</h3>
            <QueueLeads
              leads={queue.filter((lead) => lead.status !== "awaiting_reply")}
              zone={zone}
            />
          </section>
        </div>
      </Panel>
      <Pipeline initial={{ state: "ready", data: pipeline }} />
      <section id="weekly" className="scroll-mt-4">
        <Panel title="Weekly activity">
          <div className="mb-4 flex flex-wrap justify-between gap-2 text-sm">
            <p>
              {formatTime(week.starts, zone, false)} –{" "}
              {formatTime(new Date(week.ends.getTime() - 1), zone, false)}
            </p>
            <nav aria-label="Activity week" className="flex gap-4">
              <a
                className={linkStyle}
                aria-current={selectedWeek === "current" ? "true" : undefined}
                href={`${acquisitionPath}#weekly`}
              >
                This week
              </a>
              <a
                className={linkStyle}
                aria-current={selectedWeek === "previous" ? "true" : undefined}
                href={`${acquisitionPath}?week=previous#weekly`}
              >
                Previous week
              </a>
            </nav>
          </div>
          <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
            {metricNames.map((metric) => {
              const rows = metrics.filter((row) => row.metric === metric);
              const available = metric !== "Human replies" || humanMapped;
              return (
                <div key={metric} className="min-w-0 rounded-lg border p-4">
                  <h3 className={muted}>{metric} · Recorded</h3>
                  <p className="mt-1 text-2xl font-semibold tabular-nums">
                    {available
                      ? rows.reduce((sum, row) => sum + row.count, 0)
                      : "—"}
                  </p>
                  {!available && (
                    <p className={muted}>Classification mapping pending</p>
                  )}
                  {rows.map((row) => (
                    <p
                      key={row.channel}
                      className="flex justify-between gap-2 text-sm break-words"
                    >
                      <span>{row.channel}</span>
                      <span>{row.count}</span>
                    </p>
                  ))}
                </div>
              );
            })}
          </div>
          <p className="mt-4 text-sm">
            Currently won · {won} lifetime. Weekly wins unavailable.
          </p>
          <p className={`mt-2 ${muted}`}>
            Only activity recorded in the CRM is counted. New leads are grouped
            by discovery channel. Outreach is attributed to email where Gmail
            identifiers support it. Unclassified inbound stays outside the human
            reply count.
          </p>
        </Panel>
      </section>
    </>
  );
}
