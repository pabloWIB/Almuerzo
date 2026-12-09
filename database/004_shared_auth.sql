begin;
-- Per-application limits. Shared auth settings, users, triggers and email templates
-- are not changed by this migration.
create table mi_almuerzo.login_rate_limits (
 kind text not null check(kind in ('ip','email')),
 fingerprint text not null check(fingerprint ~ '^[a-f0-9]{64}$'),
 bucket timestamptz not null,
 count integer not null default 1,
 last_requested timestamptz not null default now(),
 primary key(kind,fingerprint,bucket)
);
alter table mi_almuerzo.login_rate_limits enable row level security;
revoke all on mi_almuerzo.login_rate_limits from anon,authenticated;
grant all on mi_almuerzo.login_rate_limits to service_role;
create function mi_almuerzo.reserve_login_email(p_ip_hash text,p_email_hash text)
returns void language plpgsql security definer set search_path='' as $$
declare n integer;last_email timestamptz;b timestamptz=date_trunc('hour',now());
begin
 if p_ip_hash is null or p_email_hash is null or p_ip_hash !~ '^[a-f0-9]{64}$' or p_email_hash !~ '^[a-f0-9]{64}$' then
  raise exception 'Invalid request' using errcode='22023';
 end if;
 perform pg_advisory_xact_lock(hashtextextended('mi-almuerzo-email:'||p_email_hash,0));
 select max(last_requested) into last_email from mi_almuerzo.login_rate_limits where kind='email' and fingerprint=p_email_hash;
 if last_email>now()-interval '60 seconds' then raise exception 'Rate limit' using errcode='P0429';end if;
 delete from mi_almuerzo.login_rate_limits where bucket<now()-interval '25 hours';
 insert into mi_almuerzo.login_rate_limits(kind,fingerprint,bucket) values('ip',p_ip_hash,b)
 on conflict(kind,fingerprint,bucket) do update set count=mi_almuerzo.login_rate_limits.count+1,last_requested=now() returning count into n;
 if n>5 then raise exception 'Rate limit' using errcode='P0429';end if;
 insert into mi_almuerzo.login_rate_limits(kind,fingerprint,bucket) values('email',p_email_hash,b)
 on conflict(kind,fingerprint,bucket) do update set count=mi_almuerzo.login_rate_limits.count+1,last_requested=now() returning count into n;
 if n>5 then raise exception 'Rate limit' using errcode='P0429';end if;
end;
$$;
revoke all on function mi_almuerzo.reserve_login_email(text,text) from public,anon,authenticated;
grant execute on function mi_almuerzo.reserve_login_email(text,text) to service_role;
create or replace function mi_almuerzo.purge_contact() returns integer language plpgsql security definer set search_path='' as $$
declare n integer;
begin
 delete from mi_almuerzo.contact_rate_limits where bucket<now()-interval '25 hours';
 delete from mi_almuerzo.login_rate_limits where bucket<now()-interval '25 hours';
 delete from mi_almuerzo.contact_requests where status in ('resolved','spam') and updated_at<now()-interval '12 months';
 get diagnostics n=row_count;
 return n;
end;
$$;
revoke all on function mi_almuerzo.purge_contact() from public,anon,authenticated;
grant execute on function mi_almuerzo.purge_contact() to service_role;
commit;
