-- Only a database administrator can designate the owner. Never trust raw_user_meta_data.
create schema portfolio_private;
revoke all on schema portfolio_private from public, anon, authenticated;
do $$ begin
  if not exists (select from pg_roles where rolname = 'portfolio_mcp') then
    create role portfolio_mcp nologin;
  end if;
end $$;
grant usage on schema portfolio_private to portfolio_mcp, authenticated;

create table portfolio_private.owner (
  singleton boolean primary key default true check (singleton),
  user_id uuid unique not null references auth.users(id) on delete cascade
);
insert into portfolio_private.owner(user_id)
select id from auth.users
where raw_app_meta_data @> '{"portfolio_owner":true}' and email_confirmed_at is not null;
do $$ begin
  if exists(select from auth.users) and not exists(select from portfolio_private.owner) then
    raise exception 'Mark one confirmed owner in auth.users.raw_app_meta_data before applying this migration. See services/README.md';
  end if;
end $$;

create function portfolio_private.is_owner() returns boolean language sql stable security definer
set search_path = '' as $$
  select exists (select from portfolio_private.owner where user_id = (select auth.uid()))
    and (select auth.jwt() ->> 'client_id') is null
    and coalesce((select auth.jwt() ->> 'is_anonymous')::boolean,false) = false;
$$;
revoke all on function portfolio_private.is_owner() from public;
grant execute on function portfolio_private.is_owner() to authenticated;

drop policy "Authenticated users can do anything on site settings table" on public.site_settings;
drop policy "Authenticated users can do anything on site skill_categories" on public.skill_categories;
drop policy "Authenticated users can do anything on experiences table" on public.experiences;
drop policy "Authenticated users can do anything on skills" on public.skills;
drop policy "Authenticated users can do anything on projects" on public.projects;
do $$ declare t text;
begin
  foreach t in array array['site_settings','skill_categories','skills','experiences','projects'] loop
    execute format('revoke all on public.%I from anon, authenticated', t);
    execute format('grant select on public.%I to anon, authenticated, portfolio_mcp', t);
    execute format('grant insert,update,delete on public.%I to authenticated', t);
    execute format('create policy owner_insert on public.%I for insert to authenticated
      with check ((select portfolio_private.is_owner()))', t);
    execute format('create policy owner_update on public.%I for update to authenticated
      using ((select portfolio_private.is_owner())) with check ((select portfolio_private.is_owner()))', t);
    execute format('create policy owner_delete on public.%I for delete to authenticated
      using ((select portfolio_private.is_owner()))', t);
  end loop;
end $$;
alter function public.get_visit_stats() set search_path = pg_catalog, public, pg_temp;
alter policy visits_insert_public on public.visits
  with check (path like '/%' and length(btrim(session_id)) > 0);
drop policy visits_select_authenticated on public.visits;
create policy visits_owner on public.visits for select to authenticated using ((select portfolio_private.is_owner()));
revoke all on public.visits from anon, authenticated;
grant insert on public.visits to anon, authenticated;
grant select on public.visits to authenticated, service_role;
grant execute on function public.get_visit_stats() to service_role;
drop policy "Allow authenticated uploads on portfolio-images" on storage.objects;
drop policy "Allow authenticated updates on portfolio-images" on storage.objects;
drop policy "Allow authenticated deletes on portfolio-images" on storage.objects;
drop policy "Allow authenticated uploads on resume" on storage.objects;
drop policy "Allow authenticated updates on resume" on storage.objects;
drop policy "Allow authenticated deletes on resume" on storage.objects;
create policy owner_images on storage.objects for all to authenticated
  using (bucket_id = 'portfolio-images' and (select portfolio_private.is_owner()))
  with check (bucket_id = 'portfolio-images' and (select portfolio_private.is_owner()));
-- PDF objects are written only by the backend service.

create table portfolio_private.oauth (
  model text not null, id text not null, payload jsonb not null, expires_at timestamptz not null,
  primary key (model,id)
);
create index oauth_grant on portfolio_private.oauth ((payload->>'grantId'));
create index oauth_uid on portfolio_private.oauth ((payload->>'uid'));
create index oauth_expiry on portfolio_private.oauth(expires_at);
create table portfolio_private.requests (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references portfolio_private.owner(user_id) on delete cascade,
  client_id text not null, summary text not null, payload jsonb not null,
  status text not null default 'pending' check(status in
    ('pending','processing','preview','applied','failed','rejected','expired','stale')),
  created_at timestamptz not null default now(), expires_at timestamptz not null default now()+interval '24 hours',
  updated_at timestamptz not null default now(), result jsonb
);
create index request_history on portfolio_private.requests(created_at desc);
create table portfolio_private.events (
  request_id uuid references portfolio_private.requests on delete cascade not null,
  happened_at timestamptz not null default clock_timestamp(), status text not null
);
create index events_request on portfolio_private.events(request_id,happened_at);
create table portfolio_private.assets (
  request_id uuid primary key references portfolio_private.requests on delete cascade,
  bytes bytea not null, digest text not null
);
create function portfolio_private.record_event() returns trigger language plpgsql security definer
set search_path = '' as $$
begin
  insert into portfolio_private.events(request_id,status) values(new.id,new.status);
  return new;
end $$;
create trigger record_event after insert or update of status on portfolio_private.requests
 for each row execute function portfolio_private.record_event();

grant select on portfolio_private.owner, portfolio_private.events to portfolio_mcp;
grant select,insert,update,delete on portfolio_private.oauth to portfolio_mcp;
grant select,insert,delete on portfolio_private.assets to portfolio_mcp;
grant select,delete,insert(owner_id,client_id,summary,payload),update(status,result,updated_at)
  on portfolio_private.requests to portfolio_mcp;

-- The caller supplies only the request ID. Payloads are immutable after creation.
create function portfolio_private.apply_batch(request uuid, actor uuid) returns void
language plpgsql security definer set search_path = '' set timezone = 'UTC' as $$
declare
  r portfolio_private.requests;
  step jsonb; previous jsonb; current_row jsonb; desired jsonb; applied jsonb := '[]';
  relation text; target uuid; columns_sql text; values_sql text;
begin
  select * into strict r from portfolio_private.requests
    where id=request and owner_id=actor and status='pending' and expires_at>clock_timestamp() for update;
  if r.payload->>'kind' is distinct from 'batch' then raise exception 'Invalid batch'; end if;
  -- Short, deterministic locks prevent new cascading dependents during the comparison.
  lock table public.skill_categories, public.skills, public.experiences, public.projects, public.site_settings
    in share row exclusive mode;
  for step in select value from jsonb_array_elements(r.payload->'steps') loop
    relation := step->>'table';
    if relation not in ('skill_categories','skills','experiences','projects','site_settings') then
      raise exception 'Invalid resource';
    end if;
    target := (step->>'id')::uuid;
    previous := nullif(step->'before','null'::jsonb);
    desired := nullif(step->'after','null'::jsonb);
    execute format('select to_jsonb(t) from public.%I t where id=$1',relation) into current_row using target;
    if current_row is distinct from previous then raise exception 'Stale content' using errcode='P4001'; end if;
    if relation='site_settings' then
      if previous is null or desired is null or previous->>'key'='resume_link'
        or (previous-'value') is distinct from (desired-'value') then raise exception 'Protected setting'; end if;
      update public.site_settings set value=desired->'value' where id=target;
    elsif desired is null then
      if relation='skill_categories' and exists(select from public.skills where skill_category_id=target) then
        raise exception 'Unreviewed cascade' using errcode='P4001';
      end if;
      execute format('delete from public.%I where id=$1',relation) using target;
    else
      if (desired->>'id')::uuid is distinct from target then raise exception 'ID mismatch'; end if;
      if relation='projects' then
        desired := (desired-'slug') || jsonb_build_object('updated_at',now());
        if previous is null and not (desired ? 'created_at') then
          desired := desired || jsonb_build_object('created_at',now());
        end if;
      end if;
      select string_agg(format('%I',key),',' order by key), string_agg(format('v.%I',key),',' order by key)
       into columns_sql, values_sql from jsonb_object_keys(desired) key;
      if previous is null then
        execute format('insert into public.%1$I (%2$s) select %3$s from jsonb_populate_record(null::public.%1$I,$1) v',
          relation,columns_sql,values_sql) using desired;
      else
        execute format('update public.%1$I set (%2$s)=(select %3$s from jsonb_populate_record(null::public.%1$I,$1) v) where id=$2',
          relation,columns_sql,values_sql) using desired,target;
      end if;
    end if;
    execute format('select to_jsonb(t) from public.%I t where id=$1',relation) into current_row using target;
    applied := applied || jsonb_build_array(step || jsonb_build_object('after',current_row));
  end loop;
  insert into portfolio_private.events(request_id,status) values(request,'approved');
  update portfolio_private.requests set status='applied', result=jsonb_build_object('steps',applied), updated_at=now() where id=request;
end $$;
revoke all on all functions in schema portfolio_private from public;
grant execute on function portfolio_private.apply_batch(uuid,uuid) to portfolio_mcp;

-- No network calls are made while the content tables are locked.
create function portfolio_private.resume_snapshot() returns jsonb
language sql stable set search_path='' set timezone='UTC' as $$
 select jsonb_build_object(
   'site_settings',(select jsonb_agg(t order by id) from public.site_settings t),
   'experiences',(select jsonb_agg(t order by id) from public.experiences t),
   'projects',(select jsonb_agg(t order by id) from public.projects t),
   'skills',(select jsonb_agg(t order by id) from public.skills t),
   'skill_categories',(select jsonb_agg(t order by id) from public.skill_categories t)
 );
$$;

create function portfolio_private.publish_asset(request uuid, actor uuid, link text) returns void
language plpgsql security definer set search_path='' set timezone='UTC' as $$
declare r portfolio_private.requests;
begin
  select * into strict r from portfolio_private.requests where id=request and owner_id=actor
    and status='processing' and expires_at>clock_timestamp() for update;
  if r.payload->>'kind'='resume' then
    lock table public.skill_categories, public.skills, public.experiences, public.projects, public.site_settings
      in share row exclusive mode;
    if r.payload->'snapshot' is distinct from portfolio_private.resume_snapshot() then
      raise exception 'Stale content' using errcode='P4001';
    end if;
    insert into public.site_settings(key,value,structure) values ('resume_link',to_jsonb(link),'{"type":"string"}')
    on conflict(key) do update set value=excluded.value;
  elsif r.payload->>'kind' in ('capture','upload','attach','detach') then
    update public.projects p set image_url=link,updated_at=now()
      where id=(r.payload->'project'->>'id')::uuid and to_jsonb(p)=r.payload->'project';
    if not found then raise exception 'Stale project' using errcode='P4001'; end if;
  else raise exception 'Invalid asset request';
  end if;
  update portfolio_private.requests set status='applied', result=jsonb_build_object('url',link),updated_at=now() where id=request;
end $$;
revoke all on function portfolio_private.resume_snapshot(), portfolio_private.publish_asset(uuid,uuid,text) from public;
grant execute on function portfolio_private.resume_snapshot(), portfolio_private.publish_asset(uuid,uuid,text) to portfolio_mcp;

-- Hold a reservation across the Storage API call so a concurrent dashboard edit
-- cannot attach the object between checking references and deleting it.
create table portfolio_private.removals (url text primary key, request_id uuid not null unique);
grant select,insert,delete on portfolio_private.removals to portfolio_mcp;
create function portfolio_private.check_image() returns trigger language plpgsql security definer set search_path='' as $$
begin
  if new.image_url <> '' then
    perform pg_advisory_xact_lock(hashtextextended(regexp_replace(new.image_url,'[?#].*$',''),0));
    if exists(select from portfolio_private.removals where url=regexp_replace(new.image_url,'[?#].*$','')) then
      raise exception 'Image unavailable';
    end if;
  end if;
  return new;
end $$;
revoke all on function portfolio_private.check_image() from public;
create trigger check_project_image before insert or update of image_url on public.projects
  for each row execute function portfolio_private.check_image();

create function portfolio_private.reserve_removal(target text, request uuid) returns void
language plpgsql set search_path='' as $$
begin
  perform pg_advisory_xact_lock(hashtextextended(target,0));
  if exists(select from public.projects where regexp_replace(image_url,'[?#].*$','')=target) then
    raise exception 'Image in use' using errcode='P4001';
  end if;
  insert into portfolio_private.removals values(target,request);
end $$;
revoke all on function portfolio_private.reserve_removal(text,uuid) from public;
grant execute on function portfolio_private.reserve_removal(text,uuid) to portfolio_mcp;
