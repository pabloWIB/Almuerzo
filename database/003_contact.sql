begin;
create table mi_almuerzo.contact_requests (
 id uuid primary key default gen_random_uuid(),
 request_id uuid not null unique,
 reference text not null unique default ('MA-'||upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
 name text not null check(char_length(name) between 2 and 80),
 email text not null check(char_length(email)<=254),
 topic text not null check(topic in ('support','menu','suggestion','privacy','deletion','business','other')),
 message text not null check(char_length(message) between 20 and 5000),
 consent_version text not null,
 consent_at timestamptz not null default now(),
 status text not null default 'open' check(status in ('open','in_progress','resolved','spam')),
 notification_status text not null default 'pending' check(notification_status in ('pending','sent')),
 notification_provider_id text,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table mi_almuerzo.contact_events (
 id uuid primary key default gen_random_uuid(),request_id uuid not null references mi_almuerzo.contact_requests(id) on delete cascade,
 action_id uuid not null unique,kind text not null check(kind='reply'),body text not null check(char_length(body) between 10 and 5000),
 actor_id uuid references auth.users(id) on delete set null,status text not null default 'pending' check(status in ('pending','sent')),
 provider_id text,created_at timestamptz not null default now()
);
create table mi_almuerzo.contact_rate_limits (
 ip_hash text not null check(ip_hash ~ '^[a-f0-9]{64}$'),bucket timestamptz not null,count integer not null default 1,
 primary key(ip_hash,bucket)
);
alter table mi_almuerzo.contact_requests enable row level security;
alter table mi_almuerzo.contact_events enable row level security;
alter table mi_almuerzo.contact_rate_limits enable row level security;
revoke all on mi_almuerzo.contact_requests,mi_almuerzo.contact_events,mi_almuerzo.contact_rate_limits from anon,authenticated;
grant all on mi_almuerzo.contact_requests,mi_almuerzo.contact_events,mi_almuerzo.contact_rate_limits to service_role;
create index contact_status_time on mi_almuerzo.contact_requests(status,created_at desc);
create trigger contact_updated before update on mi_almuerzo.contact_requests for each row execute function mi_almuerzo.touch_profile();
create function mi_almuerzo.submit_contact(p_request_id uuid,p_name text,p_email text,p_topic text,p_message text,p_consent_version text,p_ip_hash text)
returns jsonb language plpgsql security definer set search_path='' as $$
declare old mi_almuerzo.contact_requests;ticket mi_almuerzo.contact_requests;n integer;
begin
 if p_request_id is null or p_name is null or p_email is null or p_topic is null or p_message is null or p_consent_version is null or p_ip_hash is null
  or char_length(p_name) not between 2 and 80 or char_length(p_message) not between 20 and 5000
  or char_length(p_email)>254 or p_email not like '%@%.%' or p_ip_hash !~ '^[a-f0-9]{64}$'
  or p_topic not in ('support','menu','suggestion','privacy','deletion','business','other') then raise exception 'Invalid request' using errcode='22023';end if;
 perform pg_advisory_xact_lock(hashtextextended(p_request_id::text,0));
 select * into old from mi_almuerzo.contact_requests where request_id=p_request_id;
 if found then
  if old.email<>p_email or old.name<>p_name or old.message<>p_message or old.topic<>p_topic then raise exception 'Request changed' using errcode='23505';end if;
  return to_jsonb(old);
 end if;
 delete from mi_almuerzo.contact_rate_limits where bucket<now()-interval '25 hours';
 insert into mi_almuerzo.contact_rate_limits(ip_hash,bucket) values(p_ip_hash,date_trunc('hour',now()))
 on conflict(ip_hash,bucket) do update set count=mi_almuerzo.contact_rate_limits.count+1 returning count into n;
 if n>5 then raise exception 'Rate limit' using errcode='P0429';end if;
 insert into mi_almuerzo.contact_requests(request_id,name,email,topic,message,consent_version)
 values(p_request_id,p_name,p_email,p_topic,p_message,p_consent_version) returning * into ticket;
 return to_jsonb(ticket);
end;
$$;
revoke all on function mi_almuerzo.submit_contact(uuid,text,text,text,text,text,text) from public,anon,authenticated;
grant execute on function mi_almuerzo.submit_contact(uuid,text,text,text,text,text,text) to service_role;
create function mi_almuerzo.purge_contact() returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 delete from mi_almuerzo.contact_rate_limits where bucket<now()-interval '25 hours';
 delete from mi_almuerzo.contact_requests where status in ('resolved','spam') and updated_at<now()-interval '12 months';
 get diagnostics n=row_count;
 return n;
end;
$$;
revoke all on function mi_almuerzo.purge_contact() from public,anon,authenticated;
grant execute on function mi_almuerzo.purge_contact() to service_role;
commit;
