"use client";

import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import type { PipelineResult } from "@/lib/acquisition/data";
import { STATUS_LABELS } from "@/lib/acquisition/statuses";
import { useActionState } from "react";
import { filterPipeline } from "./actions";
import {
  AcquisitionStatus,
  LeadLink,
  Panel,
  Stage,
  formatTime,
  muted,
} from "./view";

const selectClass =
  "h-9 w-full rounded-md border bg-background px-2 text-sm focus-visible:outline-ring";

export function Pipeline({ initial }: { initial: PipelineResult }) {
  const [result, submit, pending] = useActionState(filterPipeline, initial);
  if (result.state !== "ready")
    return <AcquisitionStatus state={result.state} />;
  const { filters, channels, pipeline, total, page, pages, zone } = result.data;
  return (
    <section id="pipeline" className="scroll-mt-4">
      <Panel title="Pipeline">
        <form action={submit}>
          <div
            key={JSON.stringify(filters)}
            className="mb-4 grid items-end gap-3 sm:grid-cols-2 xl:grid-cols-[2fr_1fr_1fr_1fr_auto]"
          >
            <label className="grid gap-1 text-sm">
              Search
              <Input
                type="search"
                name="q"
                maxLength={120}
                placeholder="Company or opportunity"
                defaultValue={filters.q}
              />
            </label>
            <label className="grid gap-1 text-sm">
              Records
              <select
                className={selectClass}
                name="scope"
                defaultValue={filters.scope}
              >
                <option value="active">Active</option>
                <option value="all">All, including on hold</option>
                <option value="closed">Closed</option>
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Status
              <select
                className={selectClass}
                name="status"
                defaultValue={filters.status}
              >
                <option value="">All statuses</option>
                {Object.entries(STATUS_LABELS).map(([id, label]) => (
                  <option key={id} value={id}>
                    {label}
                  </option>
                ))}
              </select>
            </label>
            <label className="grid gap-1 text-sm">
              Discovery channel
              <select
                className={selectClass}
                name="channel"
                defaultValue={filters.channel}
              >
                <option value="">All channels</option>
                {channels.map(({ channel }) => (
                  <option key={channel}>{channel}</option>
                ))}
                {filters.channel &&
                  !channels.some(
                    ({ channel }) => channel === filters.channel,
                  ) && <option>{filters.channel}</option>}
              </select>
            </label>
            <Button type="submit" disabled={pending}>
              Apply filters
            </Button>
          </div>
          {pending && (
            <p className={muted} role="status">
              Loading opportunities…
            </p>
          )}
          {pipeline.length ? (
            <Table>
              <TableHeader>
                <TableRow>
                  {[
                    "Opportunity",
                    "Stage",
                    "Fit",
                    "Discovery",
                    "Recorded outreach",
                    "Latest logged touch",
                    "Next action",
                    "Next follow-up",
                  ].map((label) => (
                    <TableHead key={label} scope="col">
                      {label}
                    </TableHead>
                  ))}
                </TableRow>
              </TableHeader>
              <TableBody>
                {pipeline.map((lead) => (
                  <TableRow key={lead.id}>
                    <TableCell className="whitespace-normal">
                      <LeadLink lead={lead} />
                    </TableCell>
                    <TableCell>
                      <Stage status={lead.status} />
                    </TableCell>
                    <TableCell>{lead.fit_score ?? "—"}</TableCell>
                    <TableCell>{lead.discovery_channel}</TableCell>
                    <TableCell>{lead.outreach_channel}</TableCell>
                    <TableCell>
                      {lead.latest_touch
                        ? formatTime(lead.latest_touch, zone)
                        : "None logged"}
                    </TableCell>
                    <TableCell className="min-w-40 break-words whitespace-normal">
                      {lead.recipient_state === "blocked"
                        ? "Outreach blocked"
                        : lead.next_action || "No next action recorded"}
                    </TableCell>
                    <TableCell>
                      {lead.due_at ? (
                        <>
                          {formatTime(lead.due_at, zone)}
                          <p className={muted}>
                            {lead.follow_state === "approved"
                              ? "Approved"
                              : "Proposed"}
                            {lead.recipient_state === "unknown" &&
                              " · Verify recipient"}
                          </p>
                        </>
                      ) : (
                        "—"
                      )}
                    </TableCell>
                  </TableRow>
                ))}
              </TableBody>
            </Table>
          ) : (
            <p className={muted}>No opportunities match these filters.</p>
          )}
          <nav
            aria-label="Pipeline pages"
            className="mt-4 flex flex-wrap items-center gap-4 text-sm"
          >
            <p className={muted}>
              {total} {total === 1 ? "opportunity" : "opportunities"} · Page{" "}
              {page} of {pages}
            </p>
            {page > 1 && (
              <Button
                type="submit"
                variant="outline"
                name="page"
                value={page - 1}
                disabled={pending}
              >
                Previous page
              </Button>
            )}
            {page < pages && (
              <Button
                type="submit"
                variant="outline"
                name="page"
                value={page + 1}
                disabled={pending}
              >
                Next page
              </Button>
            )}
          </nav>
        </form>
      </Panel>
    </section>
  );
}
