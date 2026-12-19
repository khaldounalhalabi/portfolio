export const STATUS_LABELS = {
  discovered: "Discovered",
  qualified: "Qualified",
  approved: "Approved",
  awaiting_reply: "Awaiting reply",
  interested: "Interested",
  meeting: "Meeting",
  proposal: "Proposal",
  negotiation: "Negotiation",
  on_hold: "On hold",
  won: "Won",
  lost: "Lost",
  not_interested: "Not interested",
  unsubscribed: "Unsubscribed",
  bounced: "Bounced",
} as const;

export type Status = keyof typeof STATUS_LABELS;
export const CLOSED = [
  "won",
  "lost",
  "not_interested",
  "unsubscribed",
  "bounced",
];
