begin;

-- Isolated application schema inside the existing WIB Supabase project.
create schema mi_almuerzo;
revoke all on schema mi_almuerzo from public;
grant usage on schema mi_almuerzo to anon,authenticated,service_role;

create table mi_almuerzo.cities (
 id text primary key,
 name text not null,
 region text not null check(region in ('interior','costa')),
 country text not null default 'CO' check(country='CO')
);
create table mi_almuerzo.products (
 id text primary key,
 name text not null,
 category text not null,
 kind text not null check(kind in ('sal','dulce','bebida','brunch')),
 source_url text not null,
 image_url text not null
);
create table mi_almuerzo.product_availability (
 city_id text references mi_almuerzo.cities(id) on delete cascade,
 product_id text references mi_almuerzo.products(id) on delete cascade,
 status text not null check(status in ('available','unavailable')),
 source_url text not null check(source_url like 'https://%'),
 verified_at timestamptz not null,
 primary key(city_id,product_id)
);
comment on table mi_almuerzo.product_availability is 'Solo evidencia verificada por ciudad. No se infiere disponibilidad a partir de votos.';

create table mi_almuerzo.profiles (
 id uuid primary key references auth.users(id) on delete cascade,
 username text unique check(username ~ '^[a-z0-9][a-z0-9_]{2,23}$'),
 display_name text not null default '' check(char_length(display_name)<=60),
 avatar text not null default 'coral' check(avatar in ('coral','azul','verde','uva','naranja','gris','menta','rosa') or avatar ~ '^n(-[0-9]{1,2}){12}$'),
 city_id text references mi_almuerzo.cities(id),
 is_public boolean not null default false,
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now()
);
create table mi_almuerzo.user_states (
 user_id uuid primary key references auth.users(id) on delete cascade,
 decisions jsonb not null default '{}'::jsonb check(jsonb_typeof(decisions)='object'),
 winners jsonb not null default '{}'::jsonb check(jsonb_typeof(winners)='object'),
 revision integer not null default 0 check(revision>=0),
 updated_at timestamptz not null default now()
);
create index profiles_public_city on mi_almuerzo.profiles(city_id,updated_at desc) where is_public=true;

alter table mi_almuerzo.cities enable row level security;
alter table mi_almuerzo.products enable row level security;
alter table mi_almuerzo.product_availability enable row level security;
alter table mi_almuerzo.profiles enable row level security;
alter table mi_almuerzo.user_states enable row level security;
revoke all on mi_almuerzo.cities,mi_almuerzo.products,mi_almuerzo.product_availability,mi_almuerzo.profiles,mi_almuerzo.user_states from anon,authenticated;
grant select on mi_almuerzo.cities,mi_almuerzo.products,mi_almuerzo.product_availability,mi_almuerzo.profiles to anon,authenticated;
grant select on mi_almuerzo.user_states to authenticated;
grant update(username,display_name,avatar,city_id,is_public) on mi_almuerzo.profiles to authenticated;
create policy cities_read on mi_almuerzo.cities for select to anon,authenticated using(true);
create policy products_read on mi_almuerzo.products for select to anon,authenticated using(true);
create policy availability_read on mi_almuerzo.product_availability for select to anon,authenticated using(true);
create policy profiles_read on mi_almuerzo.profiles for select to anon,authenticated using(is_public or id=(select auth.uid()));
create policy profile_update on mi_almuerzo.profiles for update to authenticated using(id=(select auth.uid())) with check(id=(select auth.uid()));
create policy state_read on mi_almuerzo.user_states for select to authenticated using(user_id=(select auth.uid()));

-- Membership is created only after this app receives a verified session.
-- Do not attach triggers to the shared auth.users table.
create function mi_almuerzo.ensure_my_account() returns void
language plpgsql security definer set search_path='' as $$
declare uid uuid=auth.uid();
begin
 if uid is null then raise insufficient_privilege;end if;
 insert into mi_almuerzo.profiles(id) values(uid) on conflict do nothing;
 insert into mi_almuerzo.user_states(user_id) values(uid) on conflict do nothing;
end;
$$;
revoke all on function mi_almuerzo.ensure_my_account() from public,anon;
grant execute on function mi_almuerzo.ensure_my_account() to authenticated;

create function mi_almuerzo.touch_profile() returns trigger language plpgsql set search_path='' as $$
begin
 new.updated_at=now();return new;
end;
$$;
revoke all on function mi_almuerzo.touch_profile() from public,anon,authenticated;
create trigger profile_updated before update on mi_almuerzo.profiles for each row execute function mi_almuerzo.touch_profile();

create function mi_almuerzo.save_my_state(p_expected_revision integer,p_decisions jsonb,p_winners jsonb)
returns jsonb language plpgsql security definer set search_path='' as $$
declare uid uuid=auth.uid(); result mi_almuerzo.user_states;
begin
 if uid is null then raise insufficient_privilege;end if;
 if p_expected_revision is null or p_expected_revision<0 or p_expected_revision>=2147483647
  or p_decisions is null or p_winners is null
  or jsonb_typeof(p_decisions)<>'object' or jsonb_typeof(p_winners)<>'object'
  or octet_length(p_decisions::text)>100000 then raise exception 'Invalid state' using errcode='22023';end if;
 if exists(select 1 from jsonb_each_text(p_decisions) d left join mi_almuerzo.products p on p.id=d.key where p.id is null or d.value is null or d.value not in ('yes','no')) then
  raise exception 'Invalid decisions' using errcode='22023';end if;
 if exists(select 1 from jsonb_each_text(p_winners) w left join mi_almuerzo.products p on p.id=w.value where p.id is null or p.kind<>w.key or p_decisions->>w.value is distinct from 'yes') then
  raise exception 'Invalid winners' using errcode='22023';end if;
 insert into mi_almuerzo.user_states(user_id) values(uid) on conflict do nothing;
 update mi_almuerzo.user_states set decisions=p_decisions,winners=p_winners,revision=revision+1,updated_at=now()
  where user_id=uid and revision=p_expected_revision returning * into result;
 if not found then raise exception 'State conflict' using errcode='40001';end if;
 return jsonb_build_object('decisions',result.decisions,'winners',result.winners,'revision',result.revision,'updated_at',result.updated_at);
end;
$$;
revoke all on function mi_almuerzo.save_my_state(integer,jsonb,jsonb) from public,anon;
grant execute on function mi_almuerzo.save_my_state(integer,jsonb,jsonb) to authenticated;

create function mi_almuerzo.public_profile(p_username text) returns jsonb
language sql stable security definer set search_path='' as $$
 select jsonb_build_object('profile',jsonb_build_object('username',p.username,'display_name',p.display_name,'avatar',p.avatar,'city_id',p.city_id),
  'favorites',coalesce((select jsonb_agg(d.key order by d.key) from mi_almuerzo.user_states s cross join lateral jsonb_each_text(s.decisions) d where s.user_id=p.id and d.value='yes'),'[]'::jsonb))
 from mi_almuerzo.profiles p where p.username=p_username and p.is_public=true limit 1;
$$;
revoke all on function mi_almuerzo.public_profile(text) from public;
grant execute on function mi_almuerzo.public_profile(text) to anon,authenticated;

create function mi_almuerzo.popular_products(p_city text default null)
returns table(product_id text,favorites bigint) language sql stable security definer set search_path='' as $$
 select d.key,count(*) from mi_almuerzo.user_states s
 join mi_almuerzo.profiles p on p.id=s.user_id and p.is_public=true
 cross join lateral jsonb_each_text(s.decisions) d
 where d.value='yes' and (p_city is null or p.city_id=p_city)
 group by d.key order by count(*) desc,d.key limit 50;
$$;
revoke all on function mi_almuerzo.popular_products(text) from public;
grant execute on function mi_almuerzo.popular_products(text) to anon,authenticated;

grant all on all tables in schema mi_almuerzo to service_role;

commit;
