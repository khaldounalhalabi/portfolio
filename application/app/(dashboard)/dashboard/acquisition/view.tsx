import { Badge } from "@/components/ui/badge";
import { Card, CardContent, CardHeader, CardTitle } from "@/components/ui/card";
import type { Lead } from "@/lib/acquisition/data";
import { STATUS_LABELS, type Status } from "@/lib/acquisition/statuses";
import type { ReactNode } from "react";

export const acquisitionPath = "/dashboard/acquisition";
export const muted = "text-sm text-muted-foreground";
export const linkStyle =
  "font-medium text-primary underline-offset-4 hover:underline focus-visible:underline";

export function Stage({ status }: { status: Status }) {
  return <Badge variant="outline">{STATUS_LABELS[status] ?? status}</Badge>;
}

export function formatTime(
  value: Date | string | null,
  zone: string,
  time = true,
) {
  if (!value) return "Unknown";
  return new Intl.DateTimeFormat("en", {
    timeZone: zone,
    dateStyle: "medium",
    ...(time ? { timeStyle: "short" } : {}),
  }).format(new Date(value));
}

export function LeadLink({
  lead,
}: {
  lead: Pick<Lead, "id" | "title" | "company">;
}) {
  return (
    <div className="min-w-40">
      <a className={linkStyle} href={`${acquisitionPath}/${lead.id}`}>
        {lead.title}
      </a>
      <p className={muted}>{lead.company}</p>
    </div>
  );
}

export function Panel({
  title,
  children,
}: {
  title: string;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>
          <h2>{title}</h2>
        </CardTitle>
      </CardHeader>
      <CardContent>{children}</CardContent>
    </Card>
  );
}

export function AcquisitionStatus({ state }: { state: "missing" | "error" }) {
  return (
    <Panel
      title={
        state === "missing"
          ? "Acquisition setup required"
          : "Acquisition data unavailable"
      }
    >
      <p className={muted} role="status">
        {state === "missing"
          ? "Configure the private CRM database reader to load acquisition records."
          : "The CRM read failed. Reload the page to try again."}
      </p>
    </Panel>
  );
}

export function ExternalLink({
  url,
  children,
}: {
  url: string | null;
  children: ReactNode;
}) {
  if (!url || !URL.canParse(url)) return null;
  const target = new URL(url);
  if (!["https:", "http:"].includes(target.protocol) || target.username || target.password) return null;
  return (
    <a className={linkStyle} href={target.href} target="_blank" rel="noopener noreferrer">
      {children}
    </a>
  );
}
