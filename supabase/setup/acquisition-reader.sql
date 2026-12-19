-- Optional provisioning for a database that already contains freelance_crm.
-- Run on a development database first. Create the password-bearing login
-- separately and grant it membership only in portfolio_acquisition_reader.
begin;

create role portfolio_acquisition_reader nologin noinherit nobypassrls;
grant usage on schema freelance_crm to portfolio_acquisition_reader;

grant select (id, company_id, title, status, fit_score, fit_reason,
  recommended_service, demand_type, evidence_url, evidence_date,
  evidence_verified_at, eligibility_notes, created_at, research_context,
  handover_summary, next_action, context_updated_at)
  on freelance_crm.leads to portfolio_acquisition_reader;
grant select (id, name, domain, website, market)
  on freelance_crm.companies to portfolio_acquisition_reader;
grant select (id, company_id, name, job_title, email, verification_status, source_url)
  on freelance_crm.contacts to portfolio_acquisition_reader;
grant select (id, lead_id, contact_id, gmail_message_id, gmail_thread_id, direction,
  sender, recipient, occurred_at, classification, subject, summary)
  on freelance_crm.messages to portfolio_acquisition_reader;
grant select (id, lead_id, step, due_at, state, sent_message_id, created_at)
  on freelance_crm.follow_ups to portfolio_acquisition_reader;
grant select (id, lead_id, event_type, occurred_at)
  on freelance_crm.activities to portfolio_acquisition_reader;
grant select (id, lead_id, note_type, content, source_url, created_at)
  on freelance_crm.lead_notes to portfolio_acquisition_reader;
grant select (email) on freelance_crm.suppression_list to portfolio_acquisition_reader;
grant select (key, value) on freelance_crm.settings to portfolio_acquisition_reader;

create policy portfolio_acquisition_read on freelance_crm.leads for select to portfolio_acquisition_reader using (true);
create policy portfolio_acquisition_read on freelance_crm.companies for select to portfolio_acquisition_reader using (true);
create policy portfolio_acquisition_read on freelance_crm.contacts for select to portfolio_acquisition_reader using (true);
create policy portfolio_acquisition_read on freelance_crm.messages for select to portfolio_acquisition_reader using (true);
create policy portfolio_acquisition_read on freelance_crm.follow_ups for select to portfolio_acquisition_reader using (true);
create policy portfolio_acquisition_read on freelance_crm.activities for select to portfolio_acquisition_reader using (lead_id is not null and event_type = 'auto_reply_received');
create policy portfolio_acquisition_read on freelance_crm.lead_notes for select to portfolio_acquisition_reader using (true);
create policy portfolio_acquisition_read on freelance_crm.suppression_list for select to portfolio_acquisition_reader using (true);
create policy portfolio_acquisition_read on freelance_crm.settings for select to portfolio_acquisition_reader using (key = 'timezone');

commit;
