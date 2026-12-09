-- Almuerzo: install once in the Supabase SQL Editor.
-- This file creates only the mi_almuerzo schema and its objects.
-- Do not run the four source migrations again after running this bundle.
-- All changes are committed together; an error rolls back the installation.
begin;
select pg_advisory_xact_lock(hashtextextended('mi-almuerzo-install',0));
-- 001_initial.sql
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

-- 002_catalog.sql
insert into mi_almuerzo.cities(id,name,region,country) values
('bogota','Bogotá','interior','CO'),
('medellin','Medellín','interior','CO'),
('cali','Cali','interior','CO'),
('bucaramanga','Bucaramanga','interior','CO'),
('manizales','Manizales','interior','CO'),
('pereira','Pereira','interior','CO'),
('villavicencio','Villavicencio','interior','CO'),
('barranquilla','Barranquilla','costa','CO'),
('cartagena','Cartagena','costa','CO'),
('santa-marta','Santa Marta','costa','CO')
on conflict(id) do update set name=excluded.name,region=excluded.region;
insert into mi_almuerzo.products(id,name,category,kind,source_url,image_url) values
('63','Crepe Pollo Chipotle','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-pollo-chipotle-63/','https://us-mia-1.linodeobjects.com/crepes-main/product/30c6da52f49e42b6b7cca0a986ee2ef8/767x432pollochampi.jpg'),
('693','Crepe Pollo al Pastor','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-pollo-al-pastor-693/','https://us-mia-1.linodeobjects.com/crepes-main/product/c16138de0bda4b20b6ebc73badf3136d/crepe-pollo-al-pastor_767x432px.jpg'),
('58','Crepe de Pollo Mexicano','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-mexicano-58/','https://us-mia-1.linodeobjects.com/crepes-main/product/2b1de29d33d34d57945c41f57a015fb1/crepe_pollo_mexicano_767x432.jpg'),
('57','Crepe de Pollo Peruano','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-peruano-57/','https://us-mia-1.linodeobjects.com/crepes-main/product/e9f79c65e5eb42b0a9823455c7a07744/767x432peruano.jpg'),
('60','Crepe de Pollo Rosarito','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-rosarito-60/','https://us-mia-1.linodeobjects.com/crepes-main/product/d81859a3f795429c85e64cff1ffbbd3a/767x432pollorosrito.jpg'),
('59','Crepe de Pollo Thai','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-thai-59/','https://us-mia-1.linodeobjects.com/crepes-main/product/4efce0b209584500bc2d3d03970db080/crepe-pollo-thai_767x432px.jpg'),
('55','Crepe de Pollo Trufa Mexicano','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-trufa-mexicano-55/','https://us-mia-1.linodeobjects.com/crepes-main/product/6613d7b1d0ae46c6b5e940817472ee9f/crepe_pollo_trufa_767x432.jpg'),
('62','Crepe de Pollo al Ají Panka','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-al-aji-panka-62/','https://us-mia-1.linodeobjects.com/crepes-main/product/574108376a154db48113f2500c5b3460/crepe-pollo-aji-panka_767x432px.jpg'),
('53','Crepe de Pollo al Curry','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-al-curry-53/','https://us-mia-1.linodeobjects.com/crepes-main/product/6b5521b931bd478fac6cbe0faec24989/crepe-pollo-al-curry_767x432.jpg'),
('61','Crepe de Pollo al Curry al estilo Hindú','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-al-curry-al-estilo-hindu-61/','https://us-mia-1.linodeobjects.com/crepes-main/product/0b07f45574324ee2b840120481f61e14/767x432pollocurry.jpg'),
('609','Crepe de Pollo en Salsa Verde Mexicana','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-en-salsa-verde-mexicana-609/','https://us-mia-1.linodeobjects.com/crepes-main/product/d04403bf70994f46805e95ddd49ad8a8/767x432pollotomatilloverde.jpg'),
('50','Crepe de Pollo y Champiñones','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-y-champinones-50/','https://us-mia-1.linodeobjects.com/crepes-main/product/2258a1067d044dbab760e96d3621c221/crepe-pollo-champinon_767x432.jpg'),
('51','Crepe de Pollo y Queso','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-y-queso-51/','https://us-mia-1.linodeobjects.com/crepes-main/product/11915b93062e42d498f21da0096cb3a3/crepe_pollo_queso_767x432.jpg'),
('56','Crepe de Pollo, Brócoli y Queso','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-brocoli-y-queso-56/','https://us-mia-1.linodeobjects.com/crepes-main/product/aa965d7f466148f0afedb09711a7322a/767x432pollobrocoli.jpg'),
('49','Crepe de Pollo, Queso y Champiñones','Crepes de Pollo','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pollo-queso-y-champinones-49/','https://us-mia-1.linodeobjects.com/crepes-main/product/6b9d416a39714648a0bb60832157f15d/crepe-de-pollo-queso-champinones_767x432.jpg'),
('136','PanneCook de Calamares al Curry','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-calamares-al-curry-136/','https://us-mia-1.linodeobjects.com/crepes-main/product/bb0ba25899c6475cb15a34f4a3dee7dc/767x432calamarescur.jpg'),
('138','PanneCook de Calamares en salsa de la Casa (Marcopolo)','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-calamares-en-salsa-de-la-casa-marcopo-138/','https://us-mia-1.linodeobjects.com/crepes-main/product/b4e928647f484783a513210353488f1f/767x432calamarescas.jpg'),
('140','PanneCook de Camarones al Ajillo','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-camarones-al-ajillo-140/','https://us-mia-1.linodeobjects.com/crepes-main/product/2081afecd1524c5d8a5d648ae551d02b/767x432camaronesaji-1.jpg'),
('139','PanneCook de Camarones al Curry','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-camarones-al-curry-139/','https://us-mia-1.linodeobjects.com/crepes-main/product/4c27ee4aab564225a5aefd8991f37096/panne-cook-camarones-al-curry_767x432px-1.jpg'),
('142','PanneCook de Camarones en salsa de la Casa (Marcopolo)','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-camarones-en-salsa-de-la-casa-marcopo-142/','https://us-mia-1.linodeobjects.com/crepes-main/product/7913f1855583418f8f928fd8422fa2bc/767x432camaronescas.jpg'),
('132','PanneCook de Lomito Pimienta','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-lomito-pimienta-132/','https://us-mia-1.linodeobjects.com/crepes-main/product/4c9c6d82638c4d27a47fe11c125a6c47/767x432lomitop.jpg'),
('133','PanneCook de Palmitos de cangrejo al Curry','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-palmitos-de-cangrejo-al-curry-133/','https://us-mia-1.linodeobjects.com/crepes-main/product/528e9975cb364fce853acf3d722afdc3/767x432palmitoscangrejocurry.jpg'),
('135','PanneCook de Palmitos de cangrejo en salsa de la Casa (Marcopolo)','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-palmitos-de-cangrejo-en-salsa-de-la-c-135/','https://us-mia-1.linodeobjects.com/crepes-main/product/6e2a6d799a5a40508c56c4509d16c36b/767x432palmitoscasa.jpg'),
('128','PanneCook de Pollo','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-pollo-128/','https://us-mia-1.linodeobjects.com/crepes-main/product/9229ac49e45e46e19c6e9787e16c3eef/767x432ppollo.jpg'),
('127','PanneCook de Pollo al Curry','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-pollo-al-curry-127/','https://us-mia-1.linodeobjects.com/crepes-main/product/001531aeea9e4136b347ad691843b4a4/767x432ppollocurry.jpg'),
('129','PanneCook de Pollo, Queso y Champiñones','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-pollo-queso-y-champinones-129/','https://us-mia-1.linodeobjects.com/crepes-main/product/601efc10c6a04b599256c89db2506059/767x432polloquesochampi.jpg'),
('144','PanneCook de Stroganoff','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-stroganoff-144/','https://us-mia-1.linodeobjects.com/crepes-main/product/466ece4627304142a1cf106417a4df43/panne-cook-stroganoff_767x432px.jpg'),
('141','PanneCook de Ternera','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-ternera-141/','https://us-mia-1.linodeobjects.com/crepes-main/product/af630bfbc586405dae643884f908c89e/pannecook-de-ternera.jpg'),
('143','PanneCook de Ternera y Champiñones','Panne Cook','sal','https://domicilios.crepesywaffles.com/catalogo/pannecook-de-ternera-y-champinones-143/','https://us-mia-1.linodeobjects.com/crepes-main/product/d844a476099745a7a111dfc5f3f3086b/pannecook-de-ternera-y-champinones.jpg'),
('72','Crepe Mexicano','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-mexicano-72/','https://us-mia-1.linodeobjects.com/crepes-main/product/011c326270f24ca58cb243affd0ab366/crepe-mexicano-carne_767x432px.jpg'),
('74','Crepe Sombrero "Vueltiao"','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-sombrero-vueltiao-74/','https://us-mia-1.linodeobjects.com/crepes-main/product/f5fb91310c4c4fd490836dad3295648c/767x432sombrerovuel.jpg'),
('64','Crepe de Boloñesa y Queso','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-bolonesa-y-queso-64/','https://us-mia-1.linodeobjects.com/crepes-main/product/8323b8c8173f4ac39d16e18789a38aa5/767x432pollothai.jpg'),
('66','Crepe de Boloñesa, Jamón y Queso','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-bolonesa-jamon-y-queso-66/','https://us-mia-1.linodeobjects.com/crepes-main/product/802c4914c8ae4f9598f11facbe54921e/crepe-de-bolonesa-jamon-y-queso.jpg'),
('65','Crepe de Boloñesa, Queso y Champiñones','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-bolonesa-queso-y-champinones-65/','https://us-mia-1.linodeobjects.com/crepes-main/product/3e4dc18821cc43ab982679c30441ceb1/crepe-bolonesa-queso-y-champinon_767x432px.jpg'),
('76','Crepe de Cochinita Pibill','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-cochinita-pibill-76/','https://us-mia-1.linodeobjects.com/crepes-main/product/fed60c1620824d33af92c68e5a169a1b/767x432cochinita.jpg'),
('68','Crepe de Lomito Pimienta','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-lomito-pimienta-68/','https://us-mia-1.linodeobjects.com/crepes-main/product/c0e7c5f9aa3744fab3737f02db5c2075/767x432lomitopimien.jpg'),
('73','Crepe de Lomo Árabe','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-lomo-arabe-73/','https://us-mia-1.linodeobjects.com/crepes-main/product/6e991da9f9744897b0e0884475a9ac71/767x432lomoarabe.jpg'),
('75','Crepe de Roastbeef','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-roastbeef-75/','https://us-mia-1.linodeobjects.com/crepes-main/product/e2669a7105284c9aa2e73f738b91e2a0/767x432roastbeef.jpg'),
('67','Crepe de Stroganoff','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-stroganoff-67/','https://us-mia-1.linodeobjects.com/crepes-main/product/e588d39913dc4560b05704b9154e3296/767x432stroganoff.jpg'),
('69','Crepe de Ternera','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-ternera-69/','https://us-mia-1.linodeobjects.com/crepes-main/product/79d20f2dbbe54c73b54ed6b4c9a3cff5/767x432crepeternera-1.jpg'),
('70','Crepe de Ternera y Champiñones','Crepes de Carne','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-ternera-y-champinones-70/','https://us-mia-1.linodeobjects.com/crepes-main/product/c5808e2a13a346af9cd12f6be170e0e4/767x432crepeternera-2.jpg'),
('92','Crepe Camarones al Ají Panka','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-camarones-al-aji-panka-92/','https://us-mia-1.linodeobjects.com/crepes-main/product/dc0b4d218c13438dbd8866e35ce25486/crepe-aji-panka_767x432px.jpg'),
('539','Crepe Mar Encocado','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-mar-encocado-2-539/','https://us-mia-1.linodeobjects.com/crepes-main/product/c13d5243ee1d48f4b1a8ee1e0ef736d4/crepe-mar-encocado_767x432px.jpg'),
('90','Crepe Salmon Roll','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-salmon-roll-90/','https://us-mia-1.linodeobjects.com/crepes-main/product/0aeb3ee0fd0f4c27b6e4fb4a6aa3fe77/767x432salmonroll.jpg'),
('603','Crepe Zeus','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-zeus-603/','https://us-mia-1.linodeobjects.com/crepes-main/product/2ddb2a6f40d24d04aafd98d7a6cd3b76/767x432zeus.jpg'),
('82','Crepe de Calamares al Ajillo','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-calamares-al-ajillo-82/','https://us-mia-1.linodeobjects.com/crepes-main/product/a68b7963338540a4bbc093b555a54514/767x432crepecalamarajillo.jpg'),
('81','Crepe de Calamares al Curry','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-calamares-al-curry-81/','https://us-mia-1.linodeobjects.com/crepes-main/product/e4fe3c5700104911a304bce41de45438/767x432calamarescur.jpg'),
('80','Crepe de Calamares en Salsa de la Casa (Marco Polo)','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-calamares-en-salsa-de-la-casa-marco-polo-80/','https://us-mia-1.linodeobjects.com/crepes-main/product/3d880710c6a14452a7c2a1445494f1e4/767x432calamarescas.jpg'),
('91','Crepe de Camarones Rosarito','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-camarones-rosarito-91/','https://us-mia-1.linodeobjects.com/crepes-main/product/295ec39f986a40c1ba96f3b5c8b12c94/crepe-camarones-rosarito_767x432px.jpg'),
('85','Crepe de Camarones al Ajillo','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-camarones-al-ajillo-85/','https://us-mia-1.linodeobjects.com/crepes-main/product/c5fc8e9f26ad48bfb49f20c47609b8c8/767x432camaronesaji.jpg'),
('83','Crepe de Camarones al Curry','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-camarones-al-curry-83/','https://us-mia-1.linodeobjects.com/crepes-main/product/e3ac62dbfe284b9782cc42c95611ab0f/767x432camaronescur.jpg'),
('84','Crepe de Camarones en Salsa de la Casa (Marco Polo)','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-camarones-en-salsa-de-la-casa-marco-polo-84/','https://us-mia-1.linodeobjects.com/crepes-main/product/4bb94972e1544d35acc0c3b012a856db/767x432camaronescasa.jpg'),
('77','Crepe de Palmitos de Cangrejo en Salsa de la Casa (Marco Polo)','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-palmitos-de-cangrejo-en-salsa-de-la-casa-77/','https://us-mia-1.linodeobjects.com/crepes-main/product/de8f37426e2d4f5795ceff0d471cc72a/767x432palmitoscasa.jpg'),
('79','Crepe de Palmitos de cangrejo al Ajillo','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-palmitos-de-cangrejo-al-ajillo-79/','https://us-mia-1.linodeobjects.com/crepes-main/product/184b1e8dbef84aeebfc096181e841e8b/767x432palmitosajil.jpg'),
('78','Crepe de Palmitos de cangrejo al Curry','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-palmitos-de-cangrejo-al-curry-78/','https://us-mia-1.linodeobjects.com/crepes-main/product/3dc5816c87ce4791a98c107ac621e928/767x432palmitoscurr.jpg'),
('604','Salmón Ahumado','Crepes de Mar','sal','https://domicilios.crepesywaffles.com/catalogo/salmon-ahumado-604/','https://us-mia-1.linodeobjects.com/crepes-main/product/48a854e8c96e43378b34a306840f7791/767x432salmonahumad-1.jpg'),
('102','Crepe Caprino','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-caprino-102/','https://us-mia-1.linodeobjects.com/crepes-main/product/2d5d744441064e558bb2d5b04acf362b/767x432caprino.jpg'),
('100','Crepe Normanda','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-normanda-100/','https://us-mia-1.linodeobjects.com/crepes-main/product/a97347b6daab42daa0a58eed735ee586/767x432normanda.jpg'),
('99','Crepe Poblana','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-poblana-99/','https://us-mia-1.linodeobjects.com/crepes-main/product/1c160105f0594e4ab08d330aeb0e676d/767x432poblana.jpg'),
('103','Crepe Romana','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-romana-103/','https://us-mia-1.linodeobjects.com/crepes-main/product/b002294b298046ab94347e64028c4bb2/767x432creperomana.jpg'),
('104','Crepe Sicilia','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-sicilia-104/','https://us-mia-1.linodeobjects.com/crepes-main/product/462c7121fbb94ed3a3cf90abdba74a4f/767x432sicilia.jpg'),
('114','Crepe Sombrero "Vueltiao" Vegano','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-sombrero-vueltiao-vegano-114/','https://us-mia-1.linodeobjects.com/crepes-main/product/37c621fcdb2b41979c3a7f23710b0105/767x432sombrerovuelveg.jpg'),
('101','Crepe Toscana','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-toscana-101/','https://us-mia-1.linodeobjects.com/crepes-main/product/cf99349340d747868de10d3f87a3fa30/767x432crepetoscana.jpg'),
('113','Crepe de Champiñones al Ajillo','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-champinones-al-ajillo-113/','https://us-mia-1.linodeobjects.com/crepes-main/product/196d85751b364a67b50a04d5ec1d926c/767x432champiajillo.jpg'),
('110','Crepe de Champiñones, Alcachofa y Queso','Crepes Vegetarianos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-champinones-alcachofa-y-queso-110/','https://us-mia-1.linodeobjects.com/crepes-main/product/d7c0f29ea76346778c0fd9e96054f9cd/767x432alcachampque.jpg'),
('98','Crepe Sensación','Crepes Clásicos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-sensacion-98/','https://us-mia-1.linodeobjects.com/crepes-main/product/42c3deefd30e427d897b511b1177a194/crepe-sensacion_767x432px.jpg'),
('97','Crepe Sensación Colombia','Crepes Clásicos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-sensacion-colombia-97/','https://us-mia-1.linodeobjects.com/crepes-main/product/e978cdb011f344d296792b64f636a0d7/sensacioncolombia_767x432px.jpg'),
('94','Crepe de Jamón y Queso','Crepes Clásicos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-jamon-y-queso-94/','https://us-mia-1.linodeobjects.com/crepes-main/product/05f05734ee3c46dca21be496489e8412/crepe-jamon-y-queso_767x432px.jpg'),
('95','Crepe de Jamón, Queso y Champiñones','Crepes Clásicos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-jamon-queso-y-champinones-95/','https://us-mia-1.linodeobjects.com/crepes-main/product/b7bf5b329b304c8ab8b08b44112172ef/767x432jamonyquesoc.jpg'),
('96','Crepe de Pavo y Queso Holandés con Salsa Dijonnaise','Crepes Clásicos','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-de-pavo-y-queso-holandes-con-salsa-dijonnais-96/','https://us-mia-1.linodeobjects.com/crepes-main/product/56da0bde00b44a96932389b814ec6b2f/767x432pavoquesodj.jpg'),
('93','French Connection','Crepes Clásicos','sal','https://domicilios.crepesywaffles.com/catalogo/french-connection-93/','https://us-mia-1.linodeobjects.com/crepes-main/product/12b28d58ba6e49338a8ce2d0e33e6e93/crepe-french-connection_767x432px.jpg'),
('121','Pita Capresa','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-capresa-121/','https://us-mia-1.linodeobjects.com/crepes-main/product/63a4f9a86abb420ea498c48c57cbfdc7/767x432polloarabe.jpg'),
('123','Pita Champiñón Pocket','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-champinon-pocket-123/','https://us-mia-1.linodeobjects.com/crepes-main/product/0541478326b2400b8eb569c26ffd85eb/767x432champinonpoc.jpg'),
('124','Pita Champiñón Pocket con huevo','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-champinon-pocket-con-huevo-124/','https://us-mia-1.linodeobjects.com/crepes-main/product/1f51c25ff7674effa615b6b443a8361f/767x432champinonph.jpg'),
('120','Pita Doble Pocket','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-doble-pocket-120/','https://us-mia-1.linodeobjects.com/crepes-main/product/518c1346f6b6477caa944580fd7a45d0/767x432doblepocket.jpg'),
('125','Pita Griega','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-griega-125/','https://us-mia-1.linodeobjects.com/crepes-main/product/9b4bbba324b044488cdaac19afa6dc82/767x432griega.jpg'),
('116','Pita Mozzarella Pocket','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-mozzarella-pocket-116/','https://us-mia-1.linodeobjects.com/crepes-main/product/5755606739644f99b30458ac86f769e0/767x432mozzarellapo.jpg'),
('126','Pita Popeye Pocket','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-popeye-pocket-126/','https://us-mia-1.linodeobjects.com/crepes-main/product/05d24f0707d74c3d9e0323c3275eb921/767x432popeyepocket.jpg'),
('117','Pita Siciliana','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-siciliana-117/','https://us-mia-1.linodeobjects.com/crepes-main/product/834ede63d4ea44beb60b26c5c2caf18c/767x432siciliana.jpg'),
('118','Pita Vegetariana','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-vegetariana-118/','https://us-mia-1.linodeobjects.com/crepes-main/product/2bf4d035d0d9472cb6a63caa87310c77/767x432vegetariana.jpg'),
('115','Pita de Pavo','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-de-pavo-115/','https://us-mia-1.linodeobjects.com/crepes-main/product/4032ee3c50c6434b9eca02576a8e4953/767x432pitapavo.jpg'),
('624','Pita de Pollo Árabe','Pitas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-de-pollo-arabe-624/','https://us-mia-1.linodeobjects.com/crepes-main/product/dbb8314074e44d89bf94af5b5b6365ce/767x432polloarabe.jpg'),
('156','Ensalada Cesar','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-cesar-156/','https://us-mia-1.linodeobjects.com/crepes-main/product/f626b4ef3d794100a72f0b31ca2cc1e0/en_cesar_767x432px.jpg'),
('155','Ensalada Cesar con Pollo','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-cesar-con-pollo-155/','https://us-mia-1.linodeobjects.com/crepes-main/product/0aff445999234e50891235711a4b67db/en_cesarpollo_767x432px.jpg'),
('154','Ensalada Cesar con Salmón','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-cesar-con-salmon-154/','https://us-mia-1.linodeobjects.com/crepes-main/product/ec1113dddfbe4680a3dcacd4820713ca/en_cesarpollo_767x432px.jpg'),
('150','Ensalada Florentina','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-florentina-150/','https://us-mia-1.linodeobjects.com/crepes-main/product/5273066f1eb047d597a07f65207dde7e/ensalada_florentina_767x432px.jpg'),
('698','Ensalada Fuerza del Mar','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-fuerza-del-mar-698/','https://us-mia-1.linodeobjects.com/crepes-main/product/c47dc3e7132543279a8cb5b89ea4241d/767x432ensalada_fue.jpg'),
('152','Ensalada Marroquí con Camarón','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-marroqui-con-camaron-152/','https://us-mia-1.linodeobjects.com/crepes-main/product/8aac76aea403487dacdf272b3dd00e48/en_marroquicamaron_767x432px.jpg'),
('147','Ensalada Mediterránea','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-mediterranea-147/','https://us-mia-1.linodeobjects.com/crepes-main/product/8606b826a282497abd403db4d4871369/ensalada_mediterranea_767x432px.jpg'),
('148','Ensalada Mediterránea Calamares','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-mediterranea-calamares-148/','https://us-mia-1.linodeobjects.com/crepes-main/product/7b9da3a0347845af975843086bd082c0/en_mediterranea_calamares_767x432px.jpg'),
('149','Ensalada Mediterránea Camarones','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-mediterranea-camarones-149/','https://us-mia-1.linodeobjects.com/crepes-main/product/11ffdd0202f64b029619ca22969d4eeb/en_mediterranea_camaron_767x432px.jpg'),
('601','Ensalada Mikonos','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-mikonos-601/','https://us-mia-1.linodeobjects.com/crepes-main/product/cbfda7003e4a40b59ae453335503c3c3/ensalada_mikonos_767x432px.jpg'),
('160','Ensalada Montes de María','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-montes-de-maria-160/','https://us-mia-1.linodeobjects.com/crepes-main/product/648b78f556094183832358dbc7fe37b5/ensalada-montes-de-maria_767x432px.jpg'),
('696','Ensalada Naturaleza Salvaje','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-naturaleza-salvaje-696/','https://us-mia-1.linodeobjects.com/crepes-main/product/4dbb3ce464f241d98b70a25fdeb06a00/767x432ensalada_nat.jpg'),
('153','Ensalada Pollo Marroquí','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-pollo-marroqui-153/','https://us-mia-1.linodeobjects.com/crepes-main/product/ee1efaeaad464081be343409359fb80c/en_pollomarroqui_767x432px.jpg'),
('602','Ensalada Portofino','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-portofino-602/','https://us-mia-1.linodeobjects.com/crepes-main/product/370a927f1da345b48dde47c13e936543/ensalada-portofino_767x432px.jpg'),
('151','Ensalada Thai','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-thai-151/','https://us-mia-1.linodeobjects.com/crepes-main/product/8f1d5544db4c4ea9bf775c02bb83d6a0/ensalada_thai_767x432px.jpg'),
('699','Ensalada Thai Beef Salad','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-thai-beef-salad-699/','https://us-mia-1.linodeobjects.com/crepes-main/product/cb29e17cc7ed4fdd931fa348c6e7362a/767x432ensalada_tha.jpg'),
('697','Ensalada Tierra de Fuego','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-tierra-de-fuego-697/','https://us-mia-1.linodeobjects.com/crepes-main/product/f49b66d005be4574bca7d4a72fc1b17b/767x432ensalada_tie.jpg'),
('158','Ensalada Torina','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-torina-158/','https://us-mia-1.linodeobjects.com/crepes-main/product/e1dde26f772b45e9895a22de8b54dcac/en_torina_767x432px.jpg'),
('159','Ensalada Tuna Salad','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-tuna-salad-159/','https://us-mia-1.linodeobjects.com/crepes-main/product/1936c50ea3eb4e63b012945a68d322f3/en_tunasalad_767x432px.jpg'),
('157','Ensalada Valparaíso','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-valparaiso-157/','https://us-mia-1.linodeobjects.com/crepes-main/product/499cd00099ab4c1eb8ad14a2462470f0/en_valparaiso_767x432px.jpg'),
('354','Ensalada de la Barra','Ensaladas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-de-la-barra-354/','https://us-mia-1.linodeobjects.com/crepes-main/product/a5100c174ad040bf82b4d596b248a443/ensalada_barra_767x432px.jpg'),
('45','Sopa Covarachía','Sopas','sal','https://domicilios.crepesywaffles.com/catalogo/sopa-covarachia-45/','https://us-mia-1.linodeobjects.com/crepes-main/product/7c205003f9d743e6ae274cf76504de54/sopa_covarachia_767x432px.jpg'),
('43','Sopa Mexicana de Pollo','Sopas','sal','https://domicilios.crepesywaffles.com/catalogo/sopa-mexicana-de-pollo-43/','https://us-mia-1.linodeobjects.com/crepes-main/product/46515ec0d8de4269a2631a87320085ad/sopa_mexicana_pollo_767x432px.jpg'),
('632','Sopa Vida en Verdes','Sopas','sal','https://domicilios.crepesywaffles.com/catalogo/sopa-vida-en-verdes-632/','https://us-mia-1.linodeobjects.com/crepes-main/product/76bfd39767ab4c0f9fa4f14f9d2434b0/sopa_vidaenverdes_767x432px.jpg'),
('42','Sopa de Espinaca','Sopas','sal','https://domicilios.crepesywaffles.com/catalogo/sopa-de-espinaca-42/','https://us-mia-1.linodeobjects.com/crepes-main/product/28fccdbecebc4e6c92f174872d3fa0c7/sopa_espinaca_767x432px-1.jpg'),
('44','Sopa de Lentejas','Sopas','sal','https://domicilios.crepesywaffles.com/catalogo/sopa-de-lentejas-44/','https://us-mia-1.linodeobjects.com/crepes-main/product/f490df296e874306850da9db84b64b30/sopa_lentejas_767x432px.jpg'),
('48','Sopa del Sol','Sopas','sal','https://domicilios.crepesywaffles.com/catalogo/sopa-del-sol-48/','https://us-mia-1.linodeobjects.com/crepes-main/product/985e63175409474094fe87c3111490ac/sopa_sol_767x432px.jpg'),
('598','Crepe Montes de María Vegano','Opciones Veganas','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-montes-de-maria-vegano-598/','https://us-mia-1.linodeobjects.com/crepes-main/product/7f1daf49018d4b7aa2d82e4c2f4d4ab5/767x432montesmaria.jpg'),
('611','Crepe Sombrero Vueltiao Vegano','Opciones Veganas','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-sombrero-vueltiao-vegano-2-611/','https://us-mia-1.linodeobjects.com/crepes-main/product/836c9eb4802a46bda30eb917249b2f59/767x432sombrerovuelveg.jpg'),
('599','Crepe Vegan Boloñesa','Opciones Veganas','sal','https://domicilios.crepesywaffles.com/catalogo/crepe-vegan-bolonesa-599/','https://us-mia-1.linodeobjects.com/crepes-main/product/bdf0fcf16c4e4a9e9bea705551c943e1/vegan-bolonesa.jpg'),
('597','Ensalada Tofu Marroquí','Opciones Veganas','sal','https://domicilios.crepesywaffles.com/catalogo/ensalada-tofu-marroqui-597/','https://us-mia-1.linodeobjects.com/crepes-main/product/f82c35fe68b546a3bd9872af620b5543/dsc_0567-ensalada-marroqui-tofu-sku-50596-copia.jpg'),
('600','Pita En El Bosque','Opciones Veganas','sal','https://domicilios.crepesywaffles.com/catalogo/pita-en-el-bosque-600/','https://us-mia-1.linodeobjects.com/crepes-main/product/2ff884b55e464b7496428c1bf0034dc2/pitadelbosque02-copia.jpg'),
('596','Sopa Covarachía Vegana','Opciones Veganas','sal','https://domicilios.crepesywaffles.com/catalogo/sopa-covarachia-vegana-596/','https://us-mia-1.linodeobjects.com/crepes-main/product/9a35c122119842c796ef3f559849b165/sopa_covarachia_767x432px-1.jpg'),
('606','Sopa Soy Otoño','Opciones Veganas','sal','https://domicilios.crepesywaffles.com/catalogo/sopa-soy-otono-606/','https://us-mia-1.linodeobjects.com/crepes-main/product/90d0adbec3a446beb45a8db82c7ed14a/sopa-soy-otono.jpg'),
('229','Agua Manantial 500ml','Otras bebidas','bebida','https://domicilios.crepesywaffles.com/catalogo/agua-manantial-500ml-229/','https://us-mia-1.linodeobjects.com/crepes-main/product/9d5a45d198574bf1a0f15033a9ee4a4d/agua-manantial_767x432px.jpg'),
('447','Agua Manantial 500ml','Otras bebidas','bebida','https://domicilios.crepesywaffles.com/catalogo/agua-manantial-500ml-2-447/','https://us-mia-1.linodeobjects.com/crepes-main/product/773d8416c621454693b0994434728545/agua-manantial-500-copia-4.jpg'),
('228','Agua Manantial con gas 300ml','Otras bebidas','bebida','https://domicilios.crepesywaffles.com/catalogo/agua-manantial-con-gas-300ml-228/','https://us-mia-1.linodeobjects.com/crepes-main/product/616882e8c5314c83becb3c6934fc4c83/agua-manantial-con-gas_767x432px.jpg'),
('224','Agua Siembra 477ml','Otras bebidas','bebida','https://domicilios.crepesywaffles.com/catalogo/agua-siembra-477ml-224/','https://us-mia-1.linodeobjects.com/crepes-main/product/be8cd85a41774d3da601ffc0e1cd508d/agua-siembra_767x432px.jpg'),
('320','Banana Split','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/banana-split-320/','https://us-mia-1.linodeobjects.com/crepes-main/product/b3893db3247649ada5e9cdcd027b9795/bananasplit_767x432px.jpg'),
('219','Batido Alegría','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/batido-alegria-219/','https://us-mia-1.linodeobjects.com/crepes-main/product/9f3a713dd69047918eacb440af9ed604/batido_alegria_767x432px.jpg'),
('220','Batido Bienestar','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/batido-bienestar-220/','https://us-mia-1.linodeobjects.com/crepes-main/product/ffda901248e64d94ba366c33ed4468ab/batido-bienestar_767x432.jpg'),
('221','Batido de Piña, Jengibre Yerbabuena','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/batido-de-pina-jengibre-yerbabuena-221/','https://us-mia-1.linodeobjects.com/crepes-main/product/0d5c0bedf1d745fe95a200e2ab55d061/batido-pina-jengibre-hierbabuena_767x432px.jpg'),
('283','Bowl de Açaí','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/bowl-de-acai-283/','https://us-mia-1.linodeobjects.com/crepes-main/product/984de173255b4ae4b8798984b7814675/bowlacai_767x432px.jpg'),
('314','Bretonne.','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/bretonne-314/','https://us-mia-1.linodeobjects.com/crepes-main/product/9556e36f3f6b4488afcbf9e29d4ffd2c/bretonne_767x432px.jpg'),
('323','Capricho de Maracuyá','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/capricho-de-maracuya-323/','https://us-mia-1.linodeobjects.com/crepes-main/product/88420c4b068044a8b9517caa8d50d4c8/caprichodemaracuya_767x432px.jpg'),
('245','Cerveza Club Colombia 330ml','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/cerveza-club-colombia-330ml-245/','https://us-mia-1.linodeobjects.com/crepes-main/product/dab53fac473e453f9bb9113bb7896e33/cerveza-club-colombia_767x432px.jpg'),
('248','Cerveza Heineken 330ml','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/cerveza-heineken-330ml-248/','https://us-mia-1.linodeobjects.com/crepes-main/product/06ef241d42434259a8df737370c72c7c/cerveza-heineken_767x432px.jpg'),
('246','Cerveza Stella Artois 330ml','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/cerveza-stella-artois-330ml-246/','https://us-mia-1.linodeobjects.com/crepes-main/product/f85a9e181fb54388a43b926270b30794/cerveza-stella-artois_767x432px.jpg'),
('225','Coca-Cola Sabor Original 300ml','Otras bebidas','bebida','https://domicilios.crepesywaffles.com/catalogo/coca-cola-sabor-original-300ml-225/','https://us-mia-1.linodeobjects.com/crepes-main/product/d6e9c74f4f8347ac8e43865cfe0a1cc2/coca-cola-300-ml_767x432px.jpg'),
('226','Coca-Cola Zero 300ml','Otras bebidas','bebida','https://domicilios.crepesywaffles.com/catalogo/coca-cola-zero-300ml-226/','https://us-mia-1.linodeobjects.com/crepes-main/product/30505d562df6484b80cb25c5630ecd49/coca-cola-zero-300ml_767x432px.jpg'),
('347','Conos x 10 unidades','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/conos-x-10-unidades-347/','https://us-mia-1.linodeobjects.com/crepes-main/product/88125d641e654b4faa58293113b0943d/conos-x-4-unidades.jpg'),
('346','Conos x 4 unidades','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/conos-x-4-unidades-346/','https://us-mia-1.linodeobjects.com/crepes-main/product/8d11b733021f4d1a9cb4562efb7d2e54/conos-x-4-unidades.jpg'),
('324','Copa Alaska','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-alaska-324/','https://us-mia-1.linodeobjects.com/crepes-main/product/cc29a92981974151a6512d6d7c3b42a3/copa_alaska_767x432px.jpg'),
('319','Copa Arequipe','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-arequipe-319/','https://us-mia-1.linodeobjects.com/crepes-main/product/935592ec5259431abbd56a5295c63b90/copa_arequipe_767x432px.jpg'),
('336','Copa Banana Royal','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-banana-royal-336/','https://us-mia-1.linodeobjects.com/crepes-main/product/3dea53e5fea24ea794ba34002b2965a0/copa_bananaroyal_767x432px.jpg'),
('334','Copa Brownie','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-brownie-334/','https://us-mia-1.linodeobjects.com/crepes-main/product/2194b3a650414398896442022e5d09f8/copa_brownie_767x432px.jpg'),
('326','Copa Dama Blanca','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-dama-blanca-326/','https://us-mia-1.linodeobjects.com/crepes-main/product/eecae3e1ebe14ec3b8b7ae48032a30ff/copa_damablanca_767x432px.jpg'),
('325','Copa Dulce Encanto','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-dulce-encanto-325/','https://us-mia-1.linodeobjects.com/crepes-main/product/448c914ef57a49d3af62fbb0a644388e/dulce_encanto-_767x432px.jpg'),
('329','Copa Festival','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-festival-329/','https://us-mia-1.linodeobjects.com/crepes-main/product/b88b584937ce4c47aa953b384d4de5c0/copa_festival_767x432px.jpg'),
('335','Copa Limeña','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-limena-335/','https://us-mia-1.linodeobjects.com/crepes-main/product/f0aef1b641c04e6b8203da81bca9c096/copa_limena_767x432px.jpg'),
('332','Copa Melocotón','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-melocoton-332/','https://us-mia-1.linodeobjects.com/crepes-main/product/611f451a14d7481ab9eff9b3aca2c4fb/copa_melocoton_767x432px.jpg'),
('328','Copa Merengue Glazé','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-merengue-glaze-328/','https://us-mia-1.linodeobjects.com/crepes-main/product/be01b5f19c5e4390ad75089cabc2bcf1/copa_merengueglaze_767x432px.jpg'),
('322','Copa Suprema','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-suprema-322/','https://us-mia-1.linodeobjects.com/crepes-main/product/9784a861ee2b4b909a0dfb00e2432300/copa_suprema_767x432px-1.jpg'),
('318','Copa Tentación','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-tentacion-318/','https://us-mia-1.linodeobjects.com/crepes-main/product/7ebf50516ca2432ca0540eacfa680e94/copa_tentacion_767x432px-1.jpg'),
('321','Copa Vainilla Hot Chocolate','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-vainilla-hot-chocolate-321/','https://us-mia-1.linodeobjects.com/crepes-main/product/39eb39d90fb84ecba3d29f4afe4c8e67/copa_vainillahotchocolate_767x432px.jpg'),
('327','Copa Vesubio','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/copa-vesubio-327/','https://us-mia-1.linodeobjects.com/crepes-main/product/dc9321a4e78f431babb5ee53876bf7fa/copa_vesubio_767x432px.jpg'),
('284','Copa Yogurt Natural','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/copa-yogurt-natural-284/','https://us-mia-1.linodeobjects.com/crepes-main/product/5aa406df51814bbc9bdede3331c84d52/copayogurtnatural_767x432px.jpg'),
('162','Crepe Baby Doll','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-baby-doll-162/','https://us-mia-1.linodeobjects.com/crepes-main/product/cbadf7abf8734925941e3c08e589be12/767x432babydoll.jpg'),
('168','Crepe Chocolate Fondue','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-chocolate-fondue-168/','https://us-mia-1.linodeobjects.com/crepes-main/product/067a1550add74b5c9cd7f1b227a6d35d/767x432chocolatefon.jpg'),
('163','Crepe Cleopatra','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-cleopatra-163/','https://us-mia-1.linodeobjects.com/crepes-main/product/fadd651b959541e383ec7099eb923142/767x432cleopatra.jpg'),
('165','Crepe Mont Blanc','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-mont-blanc-165/','https://us-mia-1.linodeobjects.com/crepes-main/product/a1ea5a98bc0a4fa4bc9be1a975a68d69/767x432montblanc.jpg'),
('316','Crepe Sensación Carne Desmechada.','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/crepe-sensacion-carne-desmechada-316/','https://us-mia-1.linodeobjects.com/crepes-main/product/d4bf8d472933492da98d8cd3f61bfc0c/767x432crepe_sensacioncarnedes.jpg'),
('164','Crepe de Arequipe Flambé','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-de-arequipe-flambe-164/','https://us-mia-1.linodeobjects.com/crepes-main/product/9f6339c472944046b42ff5f0be9e59b2/767x432arequipeflam.jpg'),
('167','Crepe de Guayaba y Queso','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-de-guayaba-y-queso-167/','https://us-mia-1.linodeobjects.com/crepes-main/product/02205ea9de5b4b2d96f3df39290346b5/crepe-guayaba-y-queso_767x432px.jpg'),
('312','Crepe de Jamón y queso.','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/crepe-de-jamon-y-queso-2-312/','https://us-mia-1.linodeobjects.com/crepes-main/product/9d088acf56734f8396bb737ebf36b15f/dsc_0267-crepe-jamon-y-queso-sku-50149-copia-2.jpg'),
('169','Crepe de Nutella®','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-de-nutella-169/','https://us-mia-1.linodeobjects.com/crepes-main/product/2e1eed8cc43549899e191922ab972e05/767x432nutella.jpg'),
('170','Crepe de Nutella® y Banano','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-de-nutella-y-banano-170/','https://us-mia-1.linodeobjects.com/crepes-main/product/4eba18e0435343a7a8c9d1148058f29d/767x432nutellabanan-1.jpg'),
('171','Crepe de Nutella® y Fresas','Crepes Dulces','dulce','https://domicilios.crepesywaffles.com/catalogo/crepe-de-nutella-y-fresas-171/','https://us-mia-1.linodeobjects.com/crepes-main/product/a549cc86406d4fe5a3f0de71d1ccb952/crepe-nutella-fresa_767x432px.jpg'),
('315','Crespolinis','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/crespolinis-315/','https://us-mia-1.linodeobjects.com/crepes-main/product/33bb2b1152244170bd8713952cc81359/crepecrespolinis_767x432px.jpg'),
('674','Dulce de Leche (470 ml)','Helados de Temporada','dulce','https://domicilios.crepesywaffles.com/catalogo/dulce-de-leche-470-ml-674/','https://us-mia-1.linodeobjects.com/crepes-main/product/665c2c993d44415693d5197f701a2a07/dulce-de-leche-3.jpg'),
('442','Extracto Energía Verde','Extractos','bebida','https://domicilios.crepesywaffles.com/catalogo/extracto-energia-verde-442/','https://us-mia-1.linodeobjects.com/crepes-main/product/490400de88cb47e2ad6648b9709877a0/extracto-energia-verde_767x432px.jpg'),
('639','Extracto Frescura Naranja','Extractos','bebida','https://domicilios.crepesywaffles.com/catalogo/extracto-frescura-naranja-639/','https://us-mia-1.linodeobjects.com/crepes-main/product/46611fce6867484c85bd7f36973d5cf9/extracto-frescura-naranja_767x432px.jpg'),
('640','Extracto Patilla Limón','Extractos','bebida','https://domicilios.crepesywaffles.com/catalogo/extracto-patilla-limon-640/','https://us-mia-1.linodeobjects.com/crepes-main/product/ecbc891aa8fd4b2dbf6e88755618f602/extracto-patilla-limon_767x432px.jpg'),
('642','Extracto Shot de Jengibre','Extractos','bebida','https://domicilios.crepesywaffles.com/catalogo/extracto-shot-de-jengibre-642/','https://us-mia-1.linodeobjects.com/crepes-main/product/d3e365c0ad7a442297c06ad63b011e05/shot-de-jengibre_767x432px.jpg'),
('641','Extracto Verano Refrescante','Extractos','bebida','https://domicilios.crepesywaffles.com/catalogo/extracto-verano-refrescante-641/','https://us-mia-1.linodeobjects.com/crepes-main/product/94371b41324d4e19b5c495ec8785a219/extracto-verano-refrescante_767x432px.jpg'),
('638','Extractos Fourpack','Extractos','bebida','https://domicilios.crepesywaffles.com/catalogo/extractos-fourpack-638/','https://us-mia-1.linodeobjects.com/crepes-main/product/e21b92f980134607b9ad87c0bf5db3be/frescura-energia_767x432px.jpg'),
('337','Filosofía Acaramelada','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/filosofia-acaramelada-337/','https://us-mia-1.linodeobjects.com/crepes-main/product/d5f74d58496446f6be0af9bb244ff2c2/filosofia_acaramelada_767x432px.jpg'),
('317','French Connection.','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/french-connection-2-317/','https://us-mia-1.linodeobjects.com/crepes-main/product/b1b2bb28b2fd476ca724c453a0f24522/crepe-french-connection_767x432px.jpg'),
('196','Gofre Arequipe','Gofres','dulce','https://domicilios.crepesywaffles.com/catalogo/gofre-arequipe-196/','https://us-mia-1.linodeobjects.com/crepes-main/product/b962e18e2d31446293bcbf2c7df7ae36/dsc_0897-gofre-arequipe-sku-50569-copia-2.jpg'),
('200','Gofre Caramelo','Gofres','dulce','https://domicilios.crepesywaffles.com/catalogo/gofre-caramelo-200/','https://us-mia-1.linodeobjects.com/crepes-main/product/2ce991238647442fbe02dff36518f321/dsc_0293-gofre-caramelo.jpg'),
('198','Gofre Chocolate','Gofres','dulce','https://domicilios.crepesywaffles.com/catalogo/gofre-chocolate-198/','https://us-mia-1.linodeobjects.com/crepes-main/product/3e8359b7a039413fbec04e8ad9d87176/dsc_0210-gofre-chocolate-sku-50571-copia-2.jpg'),
('193','Gofre Chocolate Blanco','Gofres','dulce','https://domicilios.crepesywaffles.com/catalogo/gofre-chocolate-blanco-193/','https://us-mia-1.linodeobjects.com/crepes-main/product/89ae6448dca140d488539eef49f43791/dsc_0892-gofre-chocoblanco-sku-50565-copia-2.jpg'),
('199','Gofre Especial','Gofres','dulce','https://domicilios.crepesywaffles.com/catalogo/gofre-especial-199/','https://us-mia-1.linodeobjects.com/crepes-main/product/75cdd26d92fa4131938056c525a81c5e/copia-de-dsc_0918-gofre-especial-sku-50572-copia-.jpg'),
('195','Gofre Frutos del Bosque','Gofres','dulce','https://domicilios.crepesywaffles.com/catalogo/gofre-frutos-del-bosque-195/','https://us-mia-1.linodeobjects.com/crepes-main/product/be483fb367f2474d9447325fe6c8badd/copia-de-dsc_0901-gofre-frutosbosque-sku-50568-co.jpg'),
('194','Gofre Mantequilla y Syrup','Gofres','dulce','https://domicilios.crepesywaffles.com/catalogo/gofre-mantequilla-y-syrup-194/','https://us-mia-1.linodeobjects.com/crepes-main/product/2fee8b9ec1af44b2ab04c51482a85c04/dsc_0292-gofre-mant-syrup.jpg'),
('197','Gofre Nutella®','Gofres','dulce','https://domicilios.crepesywaffles.com/catalogo/gofre-nutella-197/','https://us-mia-1.linodeobjects.com/crepes-main/product/3fbf70cfe03b4ee3a84aa0a00e4c18db/dsc_0211-gofre-nutella-sku-50570-copia-2.jpg'),
('285','Granola con Yogurt','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/granola-con-yogurt-285/','https://us-mia-1.linodeobjects.com/crepes-main/product/f27755661dad48c1a4641ba0ec82c642/granola-con-yogurt_767x432px.jpg'),
('341','Helado Arte-Sano 1,5lt','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/helado-arte-sano-15lt-341/','https://us-mia-1.linodeobjects.com/crepes-main/product/51f8314d67bf4d56a8e5efdf4f27248b/artesano_15ml_767x432px.jpg'),
('348','Helado Arte-Sano 1.5lt Vegano','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/helado-arte-sano-15lt-vegano-348/','https://us-mia-1.linodeobjects.com/crepes-main/product/683fc021f0a64abc8f23ac338b99c7be/artesano_15ml_767x432px.jpg'),
('342','Helado Arte-Sano 800 ml','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/helado-arte-sano-800-ml-342/','https://us-mia-1.linodeobjects.com/crepes-main/product/dbbfae93d28f4a3d809ee9f9ba944602/artesano_800ml_767x432px.jpg'),
('349','Helado Arte-Sano 800ml Vegano','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/helado-arte-sano-800ml-vegano-349/','https://us-mia-1.linodeobjects.com/crepes-main/product/bc5d42ee33b544678b4ccce91a2cb578/artesano_800ml_767x432px.jpg'),
('331','Helado Piggy','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/helado-piggy-331/','https://us-mia-1.linodeobjects.com/crepes-main/product/5904fe24f57343a0b6c07662910ab52f/piggy_llevar_767x432px.jpg'),
('637','Helado Samy','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/helado-samy-637/','https://us-mia-1.linodeobjects.com/crepes-main/product/23fdcf171ef94f5ea55e3235a671e7a5/samy_llevar_767x432px.jpg'),
('296','Huevos Australianos','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-australianos-296/','https://us-mia-1.linodeobjects.com/crepes-main/product/c74a21d156964c9eb94c6ffaa2e1ba48/huevos-australianos_767x432px-1.jpg'),
('297','Huevos Benedictine','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-benedictine-297/','https://us-mia-1.linodeobjects.com/crepes-main/product/0cf7559ab4464f509313dd4f42252788/dsc_0258-huevos-benedictine-sku-50388-copia-2.jpg'),
('298','Huevos Benedictine con Espinaca','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-benedictine-con-espinaca-298/','https://us-mia-1.linodeobjects.com/crepes-main/product/ba689ea2d1054b96826be2f82ac3f482/benedictine-con-espinaca_767x432px.jpg'),
('292','Huevos Crepes & Waffles','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-crepes-waffles-292/','https://us-mia-1.linodeobjects.com/crepes-main/product/a529456c65b049ff8a4b7c225a49a084/huevos-crepes-y-waffles_767x432px.jpg'),
('295','Huevos Harissa','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-harissa-295/','https://us-mia-1.linodeobjects.com/crepes-main/product/f8ffa369f04a4e098b16e22584988780/benedictine-con-espinaca_767x432px.jpg'),
('299','Huevos Poche','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-poche-299/','https://us-mia-1.linodeobjects.com/crepes-main/product/a662ec9665654fa5b442726cdd305132/huevos-poche_767x432px.jpg'),
('294','Huevos Rancheros','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-rancheros-294/','https://us-mia-1.linodeobjects.com/crepes-main/product/03705d1b817942d8a3998b3130a5525b/huevos-rancheros_767x432px.jpg'),
('293','Huevos Rosarito','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-rosarito-293/','https://us-mia-1.linodeobjects.com/crepes-main/product/5851ada795c6478688d5b9d67e575691/huevos-rosarito_767x432px.jpg'),
('300','Huevos Tulum','Huevos y Crepes','brunch','https://domicilios.crepesywaffles.com/catalogo/huevos-tulum-300/','https://us-mia-1.linodeobjects.com/crepes-main/product/89225eea779146b481bcc99b01da8221/huevos-tulum_767x432px.jpg'),
('206','Jugo de Durazno','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/jugo-de-durazno-206/','https://us-mia-1.linodeobjects.com/crepes-main/product/580a837340234a5993b5ea174ad0256a/jugo-de-durazno_767x432px.jpg'),
('207','Jugo de Feijoa','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/jugo-de-feijoa-207/','https://us-mia-1.linodeobjects.com/crepes-main/product/65554b012ecd4d31b1fe9c6a023ad838/jugo-de-feijoa_767x432px.jpg'),
('204','Jugo de Frambuesa','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/jugo-de-frambuesa-204/','https://us-mia-1.linodeobjects.com/crepes-main/product/8e3792e0c29e4023bbbb8dd38c142d44/jugo-de-frambuesa_767x432px.jpg'),
('203','Jugo de Fresa','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/jugo-de-fresa-203/','https://us-mia-1.linodeobjects.com/crepes-main/product/c300f50582024ebd80b44ae9763ff34f/jugo-de-fresa_767x432px.jpg'),
('205','Jugo de Guanábana','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/jugo-de-guanabana-205/','https://us-mia-1.linodeobjects.com/crepes-main/product/2970ea49b3cb413aaff94953b099ef3b/jugo-de-guanabana_767x432px.jpg'),
('216','Jugo de Mandarina','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/jugo-de-mandarina-216/','https://us-mia-1.linodeobjects.com/crepes-main/product/c59daef0c9bd4e23b217434dff615f0c/jugo-de-mandarina_767x432px.jpg'),
('202','Jugo de Mango','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/jugo-de-mango-202/','https://us-mia-1.linodeobjects.com/crepes-main/product/53862a46f232409f8d81f18de7e32282/jugo_mango_767x432px.jpg'),
('201','Jugo de Mora','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/jugo-de-mora-201/','https://us-mia-1.linodeobjects.com/crepes-main/product/be09fd4f4ccd4c8b87c379cd0b53d963/jugo-de-mora_767x432px.jpg'),
('212','Limonada Natural','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/limonada-natural-212/','https://us-mia-1.linodeobjects.com/crepes-main/product/62ab4ac3be8d4f8e97613a97fc97cdd7/limonada-natural_767x432px.jpg'),
('213','Limonada de Coco','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/limonada-de-coco-213/','https://us-mia-1.linodeobjects.com/crepes-main/product/55f5f0ae97c6456ca197c0f0bdcf66ac/limonada_coco_767x432px.jpg'),
('214','Limonada de Hierbabuena','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/limonada-de-hierbabuena-214/','https://us-mia-1.linodeobjects.com/crepes-main/product/28e5a283f10d4b4585a22a2fcd6d3be9/limonada-de-hierbabuena_767x432px.jpg'),
('211','Limonada de Mango Biche','Jugos y batidos','bebida','https://domicilios.crepesywaffles.com/catalogo/limonada-de-mango-biche-211/','https://us-mia-1.linodeobjects.com/crepes-main/product/5eb0e22cdd184886854f60d021e95da5/limonada-de-mango-biche_767x432px.jpg'),
('677','Lulado (470 ml)','Helados de Temporada','dulce','https://domicilios.crepesywaffles.com/catalogo/lulado-470-ml-677/','https://us-mia-1.linodeobjects.com/crepes-main/product/6f319abef10749b3a3b887fd014b7f38/pinta-lulado_767x432px.jpg'),
('352','Malteada','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/malteada-352/','https://us-mia-1.linodeobjects.com/crepes-main/product/0cb72820d38b4a36a58827fa6d173ce6/malteada_pistacho-_767x432px.jpg'),
('681','Mango Lassi (470ml)','Helados de Temporada','dulce','https://domicilios.crepesywaffles.com/catalogo/mango-lassi-470ml-681/','https://us-mia-1.linodeobjects.com/crepes-main/product/ab8107f2a233438a96d90be0c72239b9/pinta-mango-lassi_767x432px.jpg'),
('675','Maracuyá  Stracciatella (470 ml)','Helados de Temporada','dulce','https://domicilios.crepesywaffles.com/catalogo/maracuya-stracciatella-470-ml-675/','https://us-mia-1.linodeobjects.com/crepes-main/product/4e68ded865bf4808b68a85a25f073e57/pinta-maracuya-stracciatella_767x432px.jpg'),
('174','Mini Waffle Bomba de Chocolate','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffle-bomba-de-chocolate-174/','https://us-mia-1.linodeobjects.com/crepes-main/product/476daaf0228440fba14e2a6f8d142aea/edch3675_miniwaff_bombadechocolate-copia-2.jpg'),
('182','Mini Waffle D''Yuca','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffle-dyuca-182/','https://us-mia-1.linodeobjects.com/crepes-main/product/c27e01abfa174e6492dac37d59049e72/mini-waffle-de-yuca_767x432px.jpg'),
('586','Mini Waffle D''Yuca','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffle-dyuca-3-586/','https://us-mia-1.linodeobjects.com/crepes-main/product/7a133169d86b48b3b63a66ab76e915a8/dsc_0399-mini-waff-yuca-sku-50399-copia-2-2.jpg'),
('309','Mini Waffle D''Yuca.','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/mini-waffle-dyuca-2-309/','https://us-mia-1.linodeobjects.com/crepes-main/product/24ba6a02989047c4ba7f8ef1bfb1ef08/dsc_0399-mini-waff-yuca-sku-50399-copia-2.jpg'),
('179','Mini Waffle Tradicional','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffle-tradicional-179/','https://us-mia-1.linodeobjects.com/crepes-main/product/28a1561d8d7f4145bd1a63b3aaae9d07/mini-waffle-miel_767x432px.jpg'),
('181','Mini Waffles D''Yuca Doble','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffles-dyuca-doble-181/','https://us-mia-1.linodeobjects.com/crepes-main/product/c59d5c5559054c5e98499421d69fd91e/mini-waffle-de-yuca-doble_767x432px.jpg'),
('310','Mini Waffles D''Yuca Doble.','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/mini-waffles-dyuca-doble-2-310/','https://us-mia-1.linodeobjects.com/crepes-main/product/d59344efa4d249b6800555a826100772/edch4501_d-yuca-doble-copia-2.jpg'),
('175','Mini Waffles de Arequipe','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffles-de-arequipe-175/','https://us-mia-1.linodeobjects.com/crepes-main/product/6371f1eb6492480da181d6b35022b87a/767x432.jpg'),
('178','Mini Waffles de Chocolate','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffles-de-chocolate-178/','https://us-mia-1.linodeobjects.com/crepes-main/product/a938681ded054c739e9882790b8afb97/mini-waffle-chocolate_767x432px.jpg'),
('176','Mini Waffles de Frutos del Bosque','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffles-de-frutos-del-bosque-176/','https://us-mia-1.linodeobjects.com/crepes-main/product/56ec5487a053431e96499f7eafc48f58/mini-waffle-chocolate_767x432px.jpg'),
('180','Mini Waffles de Miel de Abejas','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffles-de-miel-de-abejas-180/','https://us-mia-1.linodeobjects.com/crepes-main/product/12c9cd283bc1427e85db935e1b73a8e3/mini-waffle-miel_767x432px.jpg'),
('177','Mini Waffles de Nutella®','Mini Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/mini-waffles-de-nutella-177/','https://us-mia-1.linodeobjects.com/crepes-main/product/9f3336edad2a44b9ad41627cdd2a9f03/767x432-1.jpg'),
('286','Pan de Banano y Agraz','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/pan-de-banano-y-agraz-286/','https://us-mia-1.linodeobjects.com/crepes-main/product/c7f379584237433399b85836487646d2/pan-banano-y-agraz_767x432px.jpg'),
('287','Pan de Centeno','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/pan-de-centeno-287/','https://us-mia-1.linodeobjects.com/crepes-main/product/2fe463f1599f4d27b96d9a99b00c8fbc/pancenteno_767x432px.jpg'),
('288','Pan de Chocolate','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/pan-de-chocolate-288/','https://us-mia-1.linodeobjects.com/crepes-main/product/1c055c5bb99449e584486b1285a17573/panchocolate_767x432px.jpg'),
('289','Pan de Mora y Nuez','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/pan-de-mora-y-nuez-289/','https://us-mia-1.linodeobjects.com/crepes-main/product/c4ee82c23a034c9b8c509459f61ab3a9/pan-de-mora-y-nuez_767x432px.jpg'),
('311','Pancakes de Ahuyama','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/pancakes-de-ahuyama-311/','https://us-mia-1.linodeobjects.com/crepes-main/product/9b3429bdcb794efe914ed24b03207052/pancakes-de-ahuyama_767x432px.jpg'),
('680','Petalos de Rosa (470ml)','Helados de Temporada','dulce','https://domicilios.crepesywaffles.com/catalogo/petalos-de-rosa-470ml-680/','https://us-mia-1.linodeobjects.com/crepes-main/product/6e0e1009d22f4c9da5e55653165d5722/pinta-petalos-de-rosa_767x432px.jpg'),
('692','Promo Extractos 2x1','Extractos','bebida','https://domicilios.crepesywaffles.com/catalogo/promo-extractos-2x1-692/','https://us-mia-1.linodeobjects.com/crepes-main/product/6a364b14966d40ac9008742d35eaacb1/patilla-verano_767x432px-1.jpg'),
('282','Queso Momposino','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/queso-momposino-282/','https://us-mia-1.linodeobjects.com/crepes-main/product/43ac0e4ea1ed4c8c8d93031dadcaf98b/quesomomposino_767x432px.jpg'),
('451','Schweppes Ginger','Otras bebidas','bebida','https://domicilios.crepesywaffles.com/catalogo/schweppes-ginger-451/','https://us-mia-1.linodeobjects.com/crepes-main/product/b3e08da4d26b48b3acac1f669651792e/ginger-300-ml_767x432px.jpg'),
('227','Schweppes Ginger 300ml','Otras bebidas','bebida','https://domicilios.crepesywaffles.com/catalogo/schweppes-ginger-300ml-227/','https://us-mia-1.linodeobjects.com/crepes-main/product/2597254f43aa401a945bec55d00e3c43/ginger-300-ml_767x432px.jpg'),
('281','Scones','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/scones-281/','https://us-mia-1.linodeobjects.com/crepes-main/product/105c69300612449c9af2fcebb58be626/scones_767x432px.jpg'),
('339','Tarta de Chocolate y Fudge','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/tarta-de-chocolate-y-fudge-339/','https://us-mia-1.linodeobjects.com/crepes-main/product/96e412ceedec4640a816f05a6f0c63aa/tarta_chocolate_fudge_767x432px.jpg'),
('290','Timbal de Frutas Frescas','Bowls y acompañamientos','brunch','https://domicilios.crepesywaffles.com/catalogo/timbal-de-frutas-frescas-290/','https://us-mia-1.linodeobjects.com/crepes-main/product/1df3407cbe804dfaab3bf6606d033b4b/timbaldefrutasfrescas_767x432px.jpg'),
('338','Tiramisú','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/tiramisu-338/','https://us-mia-1.linodeobjects.com/crepes-main/product/1dac379c367c46d9b6ad6faf234173eb/tiramisu_767x432px.jpg'),
('679','Vainilla Chocoalmond (470 ml)','Helados de Temporada','dulce','https://domicilios.crepesywaffles.com/catalogo/vainilla-chocoalmond-470-ml-679/','https://us-mia-1.linodeobjects.com/crepes-main/product/a0ef909857544220b59621bab68b5faf/pinta-vainilla-choco-almond_767x432px.jpg'),
('344','Vaso de Dos Sabores de Helado','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/vaso-de-dos-sabores-de-helado-344/','https://us-mia-1.linodeobjects.com/crepes-main/product/d4131d1786384b84b4b3c4609082f36c/copa-2-bolas_767x432px.jpg'),
('345','Vaso de Tres Sabores de Helado','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/vaso-de-tres-sabores-de-helado-345/','https://us-mia-1.linodeobjects.com/crepes-main/product/8ee96906eb704328a7e052e61d8af96e/copa-3-bolas_767x432px.jpg'),
('343','Vaso de Un Sabor de Helado','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/vaso-de-un-sabor-de-helado-343/','https://us-mia-1.linodeobjects.com/crepes-main/product/44b4ad41940e431fabc2385a27cbef04/bolita-de-helado_767x432px.jpg'),
('351','Vaso de dos sabores de Helado Vegano','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/vaso-de-dos-sabores-de-helado-vegano-351/','https://us-mia-1.linodeobjects.com/crepes-main/product/4795bb7977ee47dda27720bba5c9ae48/copa-2-bolas_767x432px.jpg'),
('350','Vaso de un sabor de Helado Vegano','Helados y copas','dulce','https://domicilios.crepesywaffles.com/catalogo/vaso-de-un-sabor-de-helado-vegano-350/','https://us-mia-1.linodeobjects.com/crepes-main/product/3588a2df768a42e7afe3862391a19bd5/bolita-de-helado_767x432px.jpg'),
('255','Vino Blanco 1/2 Botella - AMORETINTO','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/vino-blanco-12-botella-amoretinto-255/','https://us-mia-1.linodeobjects.com/crepes-main/product/35cd73c9882242fc9456515221aec0e4/amoretinto-blanco-media-botella_767x432px.jpg'),
('252','Vino Blanco Botella- AMORETINTO','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/vino-blanco-botella-amoretinto-252/','https://us-mia-1.linodeobjects.com/crepes-main/product/3632eea4931d4bd69afd122b14c8540d/amoretinto-blanco-botella_767x432px.jpg'),
('256','Vino Prosecco 1/2 Botella','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/vino-prosecco-12-botella-256/','https://us-mia-1.linodeobjects.com/crepes-main/product/55b17bd541b34f909455212dc9a02f21/767x432.jpg'),
('253','Vino Prosecco Botella','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/vino-prosecco-botella-253/','https://us-mia-1.linodeobjects.com/crepes-main/product/8a881bc5bb69451495658e93dad3729f/prosecco-botella_767x432px.jpg'),
('254','Vino Tinto 1/2 botella - AMORETINTO','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/vino-tinto-12-botella-amoretinto-254/','https://us-mia-1.linodeobjects.com/crepes-main/product/55d503ef48e1495f9bd4cf35c61887ba/amoretinto-media-botella_767x432px.jpg'),
('251','Vino Tinto Botella - AMORETINTO','Vinos y cervezas','bebida','https://domicilios.crepesywaffles.com/catalogo/vino-tinto-botella-amoretinto-251/','https://us-mia-1.linodeobjects.com/crepes-main/product/5ddbd3e4510a483a8a9612adccdf6f4d/amoretinto-botella_767x432px.jpg'),
('192','Waffle D Choclo','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-d-choclo-192/','https://us-mia-1.linodeobjects.com/crepes-main/product/c235737ba4e4492aa18ec4b7c5d92306/waffle-choclo_767x432px.jpg'),
('308','Waffle D Choclo.','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/waffle-d-choclo-2-308/','https://us-mia-1.linodeobjects.com/crepes-main/product/c50747de824340c195fa561b82e2dc85/waffle-choclo_767x432px.jpg'),
('185','Waffle Especial','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-especial-185/','https://us-mia-1.linodeobjects.com/crepes-main/product/f4d8e7a06181434ab508cd3100e918f1/waffle-especial_767x432px.jpg'),
('301','Waffle Infantil de Mantequilla y Syrup o Miel de Abejas.','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/waffle-infantil-de-mantequilla-y-syrup-o-miel-de-a-301/','https://us-mia-1.linodeobjects.com/crepes-main/product/66ccc7e6ebdb412aa79024e9addfd038/dsc_0229winf-mantesyrup-sku-50829-copia-2.jpg'),
('303','Waffle Infantil de Mantequilla, Syrup, Huevo y Salchichas','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/waffle-infantil-de-mantequilla-syrup-huevo-y-salch-303/','https://us-mia-1.linodeobjects.com/crepes-main/product/90eb21c8dea14d19a08bb0a1611a17c8/dsc_0239-winf-mansyrsalchfrito-sku-50394-copia-2.jpg'),
('302','Waffle Infantil de Mantequilla, Syrup, Huevo y Tocineta','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/waffle-infantil-de-mantequilla-syrup-huevo-y-tocin-302/','https://us-mia-1.linodeobjects.com/crepes-main/product/d51e767d938b4c01976877e7ddfc28fb/dsc_0231-winf-mansyrtocifrito-sku-50393-copia-2.jpg'),
('188','Waffle de Arequipe','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-de-arequipe-188/','https://us-mia-1.linodeobjects.com/crepes-main/product/efa8e77dd6d1489084fb3cc56ef4f7e8/waffle-arequipe_767x432px-1.jpg'),
('189','Waffle de Arequipe y Banano','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-de-arequipe-y-banano-189/','https://us-mia-1.linodeobjects.com/crepes-main/product/8e6ce03f664248d6a7cc0f0651ae1ae4/dsc_0163-waffel-arequipe-banano-sku-50213-copia-2.jpg'),
('186','Waffle de Frutos del Bosque','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-de-frutos-del-bosque-186/','https://us-mia-1.linodeobjects.com/crepes-main/product/006b3cefe5794aaba08fc7de4aa2f8a7/waffle-frutos-del-bosque_767x432px.jpg'),
('187','Waffle de Mantequilla Syrup','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-de-mantequilla-syrup-187/','https://us-mia-1.linodeobjects.com/crepes-main/product/869b1694bf654ff9b2337d55886a8a29/waffle-mantequilla-y-syrup_767x432px.jpg'),
('304','Waffle de Mantequilla y Syrup con Huevo Frito','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/waffle-de-mantequilla-y-syrup-con-huevo-frito-304/','https://us-mia-1.linodeobjects.com/crepes-main/product/47622589fd854204a89d65a6b0b1cc77/dsc_0290-waffle-mansyrfrito-sku-50395-copia-2.jpg'),
('307','Waffle de Mantequilla y Syrup.','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/waffle-de-mantequilla-y-syrup-307/','https://us-mia-1.linodeobjects.com/crepes-main/product/4b7ce582e14740d9a68cae60e89287a8/dsc_0150-waffel-mant-y-syrup-sku-50211-1-copia-2.jpg'),
('306','Waffle de Mantequilla, Syrup, Huevo Frito y Salchichas','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/waffle-de-mantequilla-syrup-huevo-frito-y-salchich-306/','https://us-mia-1.linodeobjects.com/crepes-main/product/107ee2fee23345a4a8f167bcd1cd02c7/dsc_0252-waffle-mansyrsalchfrito-sku-50397-copia-.jpg'),
('305','Waffle de Mantequilla, Syrup, Huevo Frito y Tocineta','Waffles y Pancakes','brunch','https://domicilios.crepesywaffles.com/catalogo/waffle-de-mantequilla-syrup-huevo-frito-y-tocineta-305/','https://us-mia-1.linodeobjects.com/crepes-main/product/274905f1fcd04806986422a8e89b0685/dsc_0256-waffle-mansyrtocifrito-sku-50396-copia-2.jpg'),
('353','Waffle de Miel de Abejas','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-de-miel-de-abejas-353/','https://us-mia-1.linodeobjects.com/crepes-main/product/b447d7344d6246cba49a9a0fd55c1c0a/waffle-mantequilla-y-syrup_767x432px-1.jpg'),
('190','Waffle de Nutella®','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-de-nutella-190/','https://us-mia-1.linodeobjects.com/crepes-main/product/9ee90b8babc54ce292cdbd7b1321d4f7/waffle-nutella_767x432px.jpg'),
('191','Waffle de Nutella® y Banano','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-de-nutella-y-banano-191/','https://us-mia-1.linodeobjects.com/crepes-main/product/03fff32b77144a9e9336d1e92de25a2b/waffle-nutella-banano-y-fresa_767x432px.jpg'),
('184','Waffle sencillo con Crema Chantilly','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-sencillo-con-crema-chantilly-184/','https://us-mia-1.linodeobjects.com/crepes-main/product/c898c880fb0a46638e0b1c22903f0a2a/waffle-sencillo-con-chantilly_767x432px.jpg'),
('183','Waffle sencillo con Helado','Waffles','dulce','https://domicilios.crepesywaffles.com/catalogo/waffle-sencillo-con-helado-183/','https://us-mia-1.linodeobjects.com/crepes-main/product/2dcbe2c1198044c1b288c05d0e34cbe1/waffle-sencillo-con-helado_767x432px.jpg'),
('678','Yogurt Griego con Amarenas (470 ml)','Helados de Temporada','dulce','https://domicilios.crepesywaffles.com/catalogo/yogurt-griego-con-amarenas-470-ml-678/','https://us-mia-1.linodeobjects.com/crepes-main/product/51587bb78de14e709545d19240ef05f2/pinta-yogurt-griego-con-amarenas_767x432px.jpg'),
('676','Yogurt de Guayaba (470 ml)','Helados de Temporada','dulce','https://domicilios.crepesywaffles.com/catalogo/yogurt-de-guayaba-470-ml-676/','https://us-mia-1.linodeobjects.com/crepes-main/product/65483e31fa2e474181ec4c4bdcaf330d/pinta-yogurt-de-guayaba_767x432px.jpg')
on conflict(id) do update set name=excluded.name,category=excluded.category,kind=excluded.kind,source_url=excluded.source_url,image_url=excluded.image_url;

-- 003_contact.sql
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

-- 004_shared_auth.sql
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
