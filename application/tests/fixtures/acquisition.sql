create schema freelance_crm;
create role anon;
create role authenticated;
set search_path = freelance_crm, public;
create table companies (id uuid primary key, name text, domain text, website text, market text);
create table leads (
  id uuid primary key, company_id uuid, title text, status text, fit_score int,
  fit_reason text, recommended_service text, demand_type text not null default 'unverified', evidence_url text,
  evidence_date date, evidence_verified_at timestamptz, eligibility_notes text,
  created_at timestamptz, research_context jsonb, handover_summary text, next_action text, context_updated_at timestamptz
);
create table contacts (id uuid primary key, company_id uuid, name text, job_title text,
  email text, verification_status text, source_url text);
create table messages (id uuid primary key, lead_id uuid, contact_id uuid, sender text, recipient text,
  direction text, occurred_at timestamptz, gmail_message_id text, gmail_thread_id text,
  classification text, subject text, summary text, body_text text);
create table follow_ups (id uuid primary key, lead_id uuid, step int, due_at timestamptz, state text,
  sent_message_id uuid, created_at timestamptz);
create table activities (id uuid primary key default gen_random_uuid(), lead_id uuid, event_type text, occurred_at timestamptz);
create table lead_notes (id uuid primary key default gen_random_uuid(), lead_id uuid, note_type text, content text, source_url text, created_at timestamptz);
create table settings (key text primary key, value jsonb);
create table suppression_list (email text primary key);

alter table companies enable row level security;
alter table leads enable row level security;
alter table contacts enable row level security;
alter table messages enable row level security;
alter table follow_ups enable row level security;
alter table activities enable row level security;
alter table lead_notes enable row level security;
alter table settings enable row level security;
alter table suppression_list enable row level security;

insert into settings values ('timezone', '"Europe/Paris"'), ('unused', 'false');
insert into companies values ('10000000-0000-0000-0000-000000000001', 'Sample Company', 'example.test', null, null);
insert into leads (id, company_id, title, status, fit_score, created_at, research_context, next_action)
select lpad(n::text, 32, '0')::uuid, '10000000-0000-0000-0000-000000000001',
       'Example opportunity ' || n, status, fit, created_at::timestamptz, context::jsonb, 'Recorded action'
from (values
  (1, 'awaiting_reply', 90, '2026-03-20T12:00Z', '{"discovery_channel":"LinkedIn","outreach_channel":"email","portfolio_match":"Example portfolio reference"}'),
  (2, 'awaiting_reply', 88, '2026-03-22T23:00Z', '{}'),
  (3, 'awaiting_reply', 85, '2026-03-21T12:00Z', '{}'),
  (4, 'awaiting_reply', 80, '2026-03-21T12:00Z', '{}'),
  (5, 'awaiting_reply', 70, '2026-03-21T12:00Z', '{}'),
  (6, 'on_hold', 80, '2026-03-21T12:00Z', '{}'),
  (7, 'not_interested', 99, '2026-03-21T12:00Z', '{"closure_reason":"Stopped pursuing"}'),
  (8, 'approved', 90, '2026-03-29T21:59Z', '{"discovery_channel":"LinkedIn"}'),
  (9, 'qualified', null, '2026-03-29T22:00Z', '{}'),
  (10, 'discovered', 98, '2026-03-20T12:00Z', '{}'),
  (11, 'awaiting_reply', 57, '2026-03-21T12:00Z', '{}'),
  (12, 'awaiting_reply', 58, '2026-03-21T12:00Z', '{}')
) as seed(n, status, fit, created_at, context);

insert into contacts select
  lpad((100+n)::text, 32, '0')::uuid, '10000000-0000-0000-0000-000000000001',
  'Example contact ' || n, null, 'recipient' || n || '@example.test',
  case when n = 12 then 'bounced' else 'provider_verified' end, null
from generate_series(1, 12) n;
insert into suppression_list values ('recipient3@example.test');

insert into messages (id, lead_id, contact_id, sender, recipient, direction, occurred_at,
  gmail_message_id, gmail_thread_id, classification, subject, summary, body_text)
select lpad((200+n)::text, 32, '0')::uuid, lpad(lead::text, 32, '0')::uuid,
       lpad((100+lead)::text, 32, '0')::uuid,
       case when direction = 'inbound' then 'recipient' || lead || '@example.test' else 'owner@example.test' end,
       case when direction = 'outbound' then ' Recipient' || lead || '@example.test ' else 'owner@example.test' end,
       direction, occurred_at::timestamptz,
       case when n = 13 then 'imported' else lpad(n::text, 16, 'a') end, lpad(lead::text,16,'b'),
       classification, 'Sample subject', 'Sample summary', 'APP_PRIVATE_MESSAGE_BODY'
from (values
  (1, 1, 'outbound', '2026-03-21T11:00Z', null),
  (2, 1, 'outbound', '2026-03-24T11:00Z', null),
  (3, 1, 'inbound', '2026-03-25T10:00Z', 'auto_reply'),
  (4, 2, 'outbound', '2026-03-23T09:00Z', null),
  (5, 3, 'outbound', '2026-03-24T10:00Z', null),
  (6, 4, 'outbound', '2026-03-23T10:00Z', null),
  (7, 4, 'inbound', '2026-03-26T14:00Z', 'human_reply'),
  (8, 4, 'inbound', '2026-03-27T14:00Z', 'human_reply'),
  (9, 5, 'outbound', '2026-03-23T10:00Z', null),
  (10, 5, 'outbound', '2026-03-28T10:00Z', null),
  (11, 6, 'outbound', '2026-03-23T10:00Z', null),
  (12, 7, 'outbound', '2026-03-23T10:00Z', null),
  (13, 11, 'inbound', '2026-03-26T10:00Z', null),
  (14, 12, 'outbound', '2026-03-23T10:00Z', null)
) as seed(n, lead, direction, occurred_at, classification);

insert into follow_ups
select lpad((300+n)::text,32,'0')::uuid, lpad(lead::text,32,'0')::uuid, step,
       due::timestamptz, state, lpad(msg::text,32,'0')::uuid, created_at::timestamptz
from (values
  (1, 1, 1, '2026-03-24T11:00Z', 'sent', 202, '2026-03-22T11:00Z'),
  (2, 1, 2, '2026-03-29T11:00Z', 'proposed', null, '2026-03-25T12:00Z'),
  (3, 1, 3, '2026-03-30T11:00Z', 'approved', null, '2026-03-25T12:00Z'),
  (4, 2, 1, '2026-03-28T11:00Z', 'approved', null, '2026-03-25T12:00Z'),
  (5, 3, 1, '2026-03-28T11:00Z', 'approved', null, '2026-03-25T12:00Z'),
  (6, 4, 1, '2026-03-28T11:00Z', 'proposed', null, '2026-03-25T12:00Z'),
  (7, 5, 1, '2026-03-28T11:00Z', 'proposed', null, '2026-03-25T12:00Z'),
  (8, 6, 1, '2026-03-28T11:00Z', 'proposed', null, '2026-03-25T12:00Z'),
  (9, 7, 1, '2026-03-28T11:00Z', 'proposed', null, '2026-03-25T12:00Z'),
  (10, 11, 1, '2026-03-28T11:00Z', 'approved', null, '2026-03-25T12:00Z'),
  (11, 12, 1, '2026-03-28T11:00Z', 'approved', null, '2026-03-25T12:00Z')
) as seed(n, lead, step, due, state, msg, created_at);

insert into lead_notes (lead_id, note_type, content, created_at) values
('00000000-0000-0000-0000-000000000001', 'research', 'Sample note', '2026-03-25T11:00Z');
insert into activities (lead_id, event_type, occurred_at) values
('00000000-0000-0000-0000-000000000001', 'job_noise', '2026-03-25T11:00Z'),
('00000000-0000-0000-0000-000000000001', 'auto_reply_received', '2026-03-25T11:00Z');
reset search_path;
