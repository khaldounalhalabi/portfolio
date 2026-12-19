const MACHINE = [
  "auto_reply",
  "automatic_reply",
  "bounce",
  "bounced",
  "delivery_failure",
  "delivery_status",
  "machine_notification",
  "notification",
  "out_of_office",
];
const OPT_OUT = ["unsubscribe", "unsubscribed", "opt_out"];
export const NON_HUMAN = [...MACHINE, ...OPT_OUT];
const TERMINAL_RECIPIENT = [
  "bounce",
  "bounced",
  "delivery_failure",
  ...OPT_OUT,
];

export const settingsSql = `
  select coalesce((select name from pg_catalog.pg_timezone_names
                   where name = (select value #>> '{}' from freelance_crm.settings where key = 'timezone')),
                  'Europe/Paris') as timezone
`;

export const windowSql = `
  with local_clock as (select $2::timestamptz at time zone $1 as local_now),
  days as (
    select date_trunc('week', local_now) - $3::int * interval '7 days' as monday,
           date_trunc('day', local_now) + interval '1 day' as tomorrow
    from local_clock
  )
  select (monday at time zone $1) as starts,
         ((monday + interval '7 days') at time zone $1) as ends,
         tomorrow at time zone $1 as tomorrow
  from days
`;

const researchText = (key: string) =>
  `case when jsonb_typeof(l.research_context->'${key}') = 'string' then l.research_context->>'${key}' end`;
const channel = (path: string) =>
  `coalesce(nullif(btrim(${path}), ''), 'Unknown')`;
const discovery = channel(researchText("discovery_channel"));
const gmailId = "^[0-9a-f]{12,}$";
const gmail = (alias: string) =>
  `${alias}.gmail_message_id ~ '${gmailId}' and ${alias}.gmail_thread_id ~ '${gmailId}'`;

const outreach = `case when ${gmail("sent")} then 'Email'
                      else ${channel(researchText("outreach_channel"))} end`;

const leadFields = `
  l.id, coalesce(c.name, 'Unknown company') as company, l.title, l.status,
  l.fit_score, ${discovery} as discovery_channel, ${outreach} as outreach_channel,
  latest_touch.occurred_at as latest_touch,
  case when recipient.state <> 'blocked' then l.next_action end as next_action,
  recipient.state as recipient_state,
  due.due_at, due.state as follow_state
`;

// Bind the follow-up to the send that existed when it was created. A later
// human or unresolved inbound may change what should happen next.
const currentActionJoins = (nonHuman: string) => `
  left join lateral (
    select occurred_at from freelance_crm.messages
    where lead_id = l.id order by occurred_at desc, id desc limit 1
  ) latest_touch on true
  left join lateral (
    select id, contact_id, recipient, occurred_at, gmail_message_id, gmail_thread_id
    from freelance_crm.messages
    where lead_id = l.id and direction = 'outbound'
    order by occurred_at desc, id desc limit 1
  ) sent on true
  left join freelance_crm.contacts ct on ct.id = sent.contact_id and ct.company_id = l.company_id
  cross join lateral (
    select case
      when exists (
        select 1 from freelance_crm.suppression_list s
        where lower(btrim(s.email)) = lower(btrim(sent.recipient))
      ) or exists (
        select 1 from freelance_crm.contacts bounced
        where bounced.company_id = l.company_id
          and lower(btrim(bounced.email)) = lower(btrim(sent.recipient))
          and bounced.verification_status = 'bounced'
      )
        or exists (
          select 1 from freelance_crm.messages m
          where m.lead_id = l.id and m.direction = 'inbound'
            and lower(btrim(m.sender)) = lower(btrim(sent.recipient))
            and lower(btrim(m.classification)) = any(array[${TERMINAL_RECIPIENT.map((value) => `'${value}'`).join(",")}])
        ) then 'blocked'
      when ct.verification_status in ('provider_verified', 'publicly_listed')
        and lower(btrim(ct.email)) = lower(btrim(sent.recipient)) then 'verified'
      else 'unknown'
    end as state
  ) recipient
  left join lateral (
    select f.due_at, f.state
    from freelance_crm.follow_ups f
    where l.status = 'awaiting_reply' and f.lead_id = l.id
      and f.state in ('proposed', 'approved') and f.due_at is not null
      and f.sent_message_id is null and recipient.state <> 'blocked'
      and (sent.id is null or sent.occurred_at <= f.created_at)
      and not exists (
        select 1 from freelance_crm.messages m
        where m.lead_id = l.id and m.direction = 'inbound'
          and (sent.id is null or m.occurred_at >= sent.occurred_at)
          and not coalesce(lower(btrim(m.classification)) = any(${nonHuman}::text[]), false)
      )
    order by f.due_at, f.step, f.id limit 1
  ) due on true
`;

export const queueSql = `
  select ${leadFields}
  from freelance_crm.leads l
  left join freelance_crm.companies c on c.id = l.company_id
  ${currentActionJoins("$1")}
  where l.status in ('discovered', 'qualified', 'approved')
     or (l.status = 'awaiting_reply' and due.due_at < $2::timestamptz)
  order by due.due_at nulls last, l.fit_score desc nulls last, l.created_at desc, l.id
`;

export const latestRepliesSql = `
  with recent as (
    select distinct on (l.id, kind) l.id, c.name as company, l.title,
           m.occurred_at, kind
    from freelance_crm.messages m
    join freelance_crm.leads l on l.id = m.lead_id
    join freelance_crm.companies c on c.id = l.company_id
    cross join lateral (
      select case when lower(btrim(m.classification)) = any($1::text[])
        then 'human' else 'unclassified' end as kind
    ) reply
    where m.direction = 'inbound'
      and not coalesce(lower(btrim(m.classification)) = any($2::text[]), false)
      and l.status <> all($3::text[])
      and m.occurred_at >= $4::timestamptz - interval '14 days'
      and m.occurred_at <= $4::timestamptz
    order by l.id, kind, m.occurred_at desc, m.id desc
  )
  select * from recent order by occurred_at desc, id, kind
`;

const filteredLeads = `
  from freelance_crm.leads l left join freelance_crm.companies c on c.id = l.company_id
  where ($1 = 'all' or ($1 = 'closed' and l.status = any($2::text[]))
                    or ($1 = 'active' and l.status <> all($2::text[]) and l.status <> 'on_hold'))
    and ($3 = '' or l.status = $3)
    and ($4 = '' or ${discovery} = $4)
    and ($5 = '' or strpos(lower(l.title), lower($5)) > 0
                 or strpos(lower(c.name), lower($5)) > 0
                 or strpos(lower(c.domain), lower($5)) > 0)
`;

export const pipelineSql = `
  with page as (
    select l.id ${filteredLeads}
    order by l.created_at desc, l.id
    limit $6::int offset $7::bigint
  )
  select ${leadFields}
  from page
  join freelance_crm.leads l on l.id = page.id
  left join freelance_crm.companies c on c.id = l.company_id
  ${currentActionJoins("$8")}
  order by l.created_at desc, l.id
`;

export const countSql = `select count(*)::int as total ${filteredLeads}`;
export const channelsSql = `select distinct ${discovery} as channel from freelance_crm.leads l order by channel`;

export const weeklySql = `
  with first_contacts as (
    select distinct on (m.lead_id) m.lead_id, m.occurred_at,
           case when ${gmail("m")} then 'Email' else 'Unknown' end as channel
    from freelance_crm.messages m
    where m.direction = 'outbound' and m.occurred_at < $2::timestamptz
    order by m.lead_id, m.occurred_at, m.id
  ), human_replies as (
    select m.lead_id,
           case when bool_and(${gmail("m")}) then 'Email' else 'Unknown' end as channel
    from freelance_crm.messages m
    where m.direction = 'inbound' and lower(btrim(m.classification)) = any($3::text[])
      and m.occurred_at >= $1::timestamptz and m.occurred_at < $2::timestamptz
    group by m.lead_id
  ), events as (
    select 'New leads' as metric, ${discovery} as channel
    from freelance_crm.leads l
    where l.created_at >= $1::timestamptz and l.created_at < $2::timestamptz
    union all
    select 'First contacts', channel from first_contacts where occurred_at >= $1::timestamptz
    union all
    select 'Follow-ups sent', case when ${gmail("m")} then 'Email' else 'Unknown' end
    from freelance_crm.follow_ups f
    join freelance_crm.messages m on m.id = f.sent_message_id and m.lead_id = f.lead_id
    where m.direction = 'outbound'
      and m.occurred_at >= $1::timestamptz and m.occurred_at < $2::timestamptz
    union all
    select 'Human replies', channel from human_replies
  )
  select metric, channel, count(*)::int as count from events group by metric, channel
  order by metric, channel
`;
export const winsSql =
  "select count(*)::int as count from freelance_crm.leads where status = 'won'";

export const detailSql = `
  select l.id, l.title, l.status, l.fit_score, l.fit_reason, l.recommended_service,
         l.demand_type, l.evidence_url, l.evidence_date::text, l.evidence_verified_at,
         l.eligibility_notes, l.context_updated_at, l.handover_summary,
         ${discovery} as discovery_channel,
         ${outreach} as outreach_channel,
         ${researchText("portfolio_match")} as portfolio_match,
         ${researchText("original_outreach_url")} as original_outreach_url,
         ${researchText("closure_reason")} as closure_reason,
         c.name as company, c.website, c.market,
         recipient.state as recipient_state,
         case when recipient.state <> 'blocked' then l.next_action end as next_action
  from freelance_crm.leads l
  join freelance_crm.companies c on c.id = l.company_id
  ${currentActionJoins("$1")}
  where l.id = $2::uuid
`;

export const contactsSql = `
  select c.name, c.email, c.job_title, c.verification_status, c.source_url, c.id,
         exists (select 1 from freelance_crm.messages m where m.lead_id = l.id and m.contact_id = c.id) as associated,
         exists (select 1 from freelance_crm.suppression_list s where lower(btrim(s.email)) = lower(btrim(c.email))) as suppressed
  from freelance_crm.leads l
  join freelance_crm.contacts c on c.company_id = l.company_id
    or exists (select 1 from freelance_crm.messages m where m.lead_id = l.id and m.contact_id = c.id)
  where l.id = $1::uuid
  order by associated desc, c.name nulls last, c.id
`;

export const followUpsSql = `
  select f.step, f.state, f.due_at, m.occurred_at as sent_at
  from freelance_crm.follow_ups f
  left join freelance_crm.messages m on m.id = f.sent_message_id and m.lead_id = f.lead_id and m.direction = 'outbound'
  where f.lead_id = $1::uuid order by f.step
`;

export const timelineSql = `
  with timeline as (
    select id, occurred_at, direction as kind, subject as title, summary as text,
           classification, case when ${gmail("m")} then gmail_thread_id end as thread, null::text as url
    from freelance_crm.messages m where lead_id = $1::uuid
    union all
    select id, created_at, 'note', initcap(note_type) || ' note', content, null, null, source_url
    from freelance_crm.lead_notes where lead_id = $1::uuid
    union all
    select id, occurred_at, 'activity', 'Automatic reply recorded', null, null, null, null
    from freelance_crm.activities where lead_id = $1::uuid and event_type = 'auto_reply_received'
  )
  select * from timeline order by occurred_at, kind, id
`;
