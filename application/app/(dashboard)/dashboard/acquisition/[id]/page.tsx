import { getAcquisitionLead } from "@/lib/acquisition/data";
import { notFound } from "next/navigation";
import {
  AcquisitionStatus,
  ExternalLink,
  Panel,
  Stage,
  acquisitionPath,
  formatTime,
  linkStyle,
  muted,
} from "../view";

export const dynamic = "force-dynamic";
export const metadata = { title: "Acquisition opportunity" };

export default async function LeadPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const result = await getAcquisitionLead(id);
  if (result.state === "ready" && !result.data) notFound();

  return (
    <main className="mx-auto w-full max-w-5xl min-w-0 space-y-6 px-4 lg:px-6">
      <a href={acquisitionPath} className={`inline-block text-sm ${linkStyle}`}>
        ← Acquisition
      </a>
      {result.state !== "ready" ? (
        <AcquisitionStatus state={result.state} />
      ) : (
        result.data && <LeadDetails data={result.data} />
      )}
    </main>
  );
}

type DetailData = NonNullable<
  Extract<
    Awaited<ReturnType<typeof getAcquisitionLead>>,
    { state: "ready" }
  >["data"]
>;

function LeadDetails({
  data: { lead, zone, contacts, followUps, timeline },
}: {
  data: DetailData;
}) {
  const fields = [
    ["Fit score", lead.fit_score],
    ["Fit reasoning", lead.fit_reason],
    ["Recommended service", lead.recommended_service],
    ["Demand", lead.demand_type?.replaceAll("_", " ")],
    ["Eligibility", lead.eligibility_notes],
    ["Discovery channel", lead.discovery_channel],
    ["Recorded outreach channel", lead.outreach_channel],
    ["Evidence date", lead.evidence_date],
    [
      "Evidence verified",
      lead.evidence_verified_at && formatTime(lead.evidence_verified_at, zone),
    ],
    [
      "Research last updated",
      lead.context_updated_at
        ? formatTime(lead.context_updated_at, zone)
        : "Unknown",
    ],
    ["Handover", lead.handover_summary],
    ["Closure reason", lead.closure_reason],
  ];
  return (
    <>
      <header className="space-y-2 break-words">
        <p className={muted}>
          {lead.company}
          {lead.market && ` · ${lead.market}`}
        </p>
        <h1 className="text-2xl font-semibold tracking-tight">{lead.title}</h1>
        <Stage status={lead.status} />
      </header>
      <Panel title="Next action">
        <p className="text-sm break-words whitespace-pre-wrap">
          {lead.recipient_state === "blocked"
            ? "Outreach blocked for the logged recipient. Review the lead history."
            : lead.next_action || "No next action recorded"}
        </p>
        {lead.recipient_state === "unknown" && (
          <p className={muted}>Verify the recipient before any outreach.</p>
        )}
      </Panel>
      <Panel title="Research and fit">
        <dl className="grid gap-4 text-sm sm:grid-cols-2">
          {fields.map(([label, value]) =>
            value == null || value === "" ? null : (
              <div key={label} className="min-w-0">
                <dt className={muted}>{label}</dt>
                <dd className="break-words whitespace-pre-wrap">{value}</dd>
              </div>
            ),
          )}
        </dl>
        <div className="mt-4 flex flex-wrap gap-4 text-sm">
          <ExternalLink url={lead.evidence_url}>View evidence</ExternalLink>
          <ExternalLink url={lead.website}>Company website</ExternalLink>
          <ExternalLink url={lead.original_outreach_url}>
            Original outreach
          </ExternalLink>
        </div>
        <div className="mt-4 space-y-1 border-t pt-4 text-sm">
          <h3 className="font-medium">Portfolio reference</h3>
          <p className="break-words whitespace-pre-wrap">
            {lead.portfolio_match || "No portfolio reference recorded."}
          </p>
          <a href="/dashboard/projects" className={linkStyle}>
            Open portfolio project list
          </a>
        </div>
      </Panel>
      <Panel title="Contacts">
        {contacts.length ? (
          <ul className="divide-y">
            {contacts.map((contact) => (
              <li
                key={contact.id}
                className="space-y-1 py-3 text-sm break-words"
              >
                <p className="font-medium">
                  {contact.name || contact.email || "Unnamed contact"}
                  {contact.job_title && ` · ${contact.job_title}`}
                </p>
                {contact.name && contact.email && <p>{contact.email}</p>}
                <p className={muted}>
                  {contact.associated
                    ? "Associated with logged outreach or reply"
                    : "Company contact"}
                  {" · "}
                  {contact.verification_status.replaceAll("_", " ")}
                  {contact.suppressed && " · Outreach blocked"}
                </p>
                <ExternalLink url={contact.source_url}>
                  Contact source
                </ExternalLink>
              </li>
            ))}
          </ul>
        ) : (
          <p className={muted}>No contacts recorded.</p>
        )}
      </Panel>
      <Panel title="Follow-up history">
        {followUps.length ? (
          <ul className="divide-y text-sm">
            {followUps.map((follow) => (
              <li
                key={follow.step}
                className="flex flex-wrap justify-between gap-2 py-3"
              >
                <p>
                  Step {follow.step} ·{" "}
                  <span className="capitalize">{follow.state}</span>
                </p>
                <p className={muted}>
                  Due {formatTime(follow.due_at, zone)}
                  {follow.sent_at &&
                    ` · Sent ${formatTime(follow.sent_at, zone)}`}
                </p>
              </li>
            ))}
          </ul>
        ) : (
          <p className={muted}>No follow-ups recorded.</p>
        )}
      </Panel>
      <Panel title="Timeline">
        {timeline.length ? (
          <ol className="divide-y">
            {timeline.map((event) => (
              <li
                key={`${event.kind}-${event.id}`}
                className="space-y-1 py-3 text-sm break-words"
              >
                <p className={muted}>
                  {formatTime(event.occurred_at, zone)} ·{" "}
                  <span className="capitalize">{event.kind}</span>
                  {event.kind === "inbound" &&
                    ` · ${event.classification?.replaceAll("_", " ") || "Unclassified inbound"}`}
                </p>
                <p className="font-medium">
                  {event.title ||
                    (event.kind === "inbound" || event.kind === "outbound"
                      ? "Message"
                      : null)}
                </p>
                {event.text && (
                  <p className="whitespace-pre-wrap">{event.text}</p>
                )}
                {event.thread && (
                  <ExternalLink
                    url={`https://mail.google.com/mail/u/0/#all/${event.thread}`}
                  >
                    Open Gmail thread
                  </ExternalLink>
                )}
                <ExternalLink url={event.url}>Note source</ExternalLink>
              </li>
            ))}
          </ol>
        ) : (
          <p className={muted}>
            No messages, notes, or mapped activity recorded.
          </p>
        )}
      </Panel>
    </>
  );
}
