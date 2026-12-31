-- Chemboard-Community. Tabellen liegen in einem eigenen Schema, das die öffentliche API nicht zeigt.
-- Nur die Edge Function (service_role) darf die Funktionen unten aufrufen.
create schema if not exists community;
revoke all on schema community from public, anon, authenticated;

create table community.sounds (
  id text primary key check (id ~ '^[a-f0-9]{16}$'),
  name text not null check (char_length(name) between 1 and 40),
  cat text not null, author text not null check (char_length(author) between 1 and 24),
  dur real not null default 0, ext text not null, size int not null check (size between 16 and 4194304),
  hash text not null unique, key_hash text not null, gets int not null default 0,
  status text not null default 'wartet' check (status in ('wartet', 'ok', 'gemeldet')),
  at timestamptz not null default now()
);
create index sounds_neu on community.sounds (status, at desc);
create table community.likes (sound text references community.sounds on delete cascade, client text, primary key (sound, client));
create table community.reports (sound text references community.sounds on delete cascade, who text, primary key (sound, who));
create table community.hits (who text not null, kind text not null, at timestamptz not null default now());
create index hits_who on community.hits (who, kind, at);
create index hits_at on community.hits (at);
create table community.admins (hash text primary key, at timestamptz not null default now());
create table community.claims (hash text primary key, expires timestamptz not null);
alter table community.sounds enable row level security;
alter table community.likes enable row level security;
alter table community.reports enable row level security;
alter table community.hits enable row level security;
alter table community.admins enable row level security;
alter table community.claims enable row level security;

create function community.view(s community.sounds, p_client text, p_admin boolean) returns jsonb
language sql stable set search_path = '' as $$
  select jsonb_build_object('id', s.id, 'name', s.name, 'cat', s.cat, 'by', s.author, 'dur', s.dur, 'ext', s.ext, 'size', s.size,
    'at', (extract(epoch from s.at) * 1000)::bigint, 'gets', s.gets, 'status', s.status,
    'likes', (select count(*) from community.likes l where l.sound = s.id),
    'liked', exists (select 1 from community.likes l where l.sound = s.id and l.client = p_client))
    || case when p_admin then jsonb_build_object('reports', (select count(*) from community.reports r where r.sound = s.id)) else '{}'::jsonb end
$$;

create function public.cb_list(p_q text, p_cat text, p_sort text, p_page int, p_pending boolean, p_client text, p_admin boolean) returns jsonb
language sql stable security definer set search_path = '' as $$
  with hit as (
    select s, count(*) over () as total, (select count(*) from community.likes l where l.sound = s.id) * 3 + s.gets as score, s.at as at_
    from community.sounds s
    where (case when p_pending then s.status <> 'ok' else s.status = 'ok' end)
      and (coalesce(p_q, '') = '' or position(lower(p_q) in lower(s.name || ' ' || s.author)) > 0)
      and (coalesce(p_cat, '') = '' or s.cat = p_cat)
    order by case when p_sort = 'top' then (select count(*) from community.likes l where l.sound = s.id) * 3 + s.gets end desc nulls last, s.at desc
    limit 60 offset least(greatest(p_page, 0), 1000) * 60)
  select jsonb_build_object('total', coalesce((select max(total) from hit), 0),
    'sounds', coalesce((select jsonb_agg(community.view(h.s, p_client, p_admin) order by case when p_sort = 'top' then h.score end desc nulls last, h.at_ desc) from hit h), '[]'::jsonb))
$$;

create function public.cb_count() returns int language sql stable security definer set search_path = '' as $$ select count(*)::int from community.sounds where status = 'ok' $$;

create function public.cb_get(p_id text) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('id', id, 'ext', ext, 'size', size, 'status', status, 'key_hash', key_hash) from community.sounds where id = p_id
$$;

create function public.cb_view(p_id text, p_client text, p_admin boolean) returns jsonb language sql stable security definer set search_path = '' as $$
  select community.view(s, p_client, p_admin) from community.sounds s where s.id = p_id
$$;

-- Bremse gegen Massenanfragen. Anschlüsse stehen hier nur als Hash und höchstens einen Tag lang.
create function public.cb_hit(p_who text, p_kind text, p_max int) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from community.hits where at < now() - interval '1 day';
  if (select count(*) from community.hits where who = p_who and kind = p_kind and at > now() - interval '1 hour') >= p_max then return false; end if;
  insert into community.hits (who, kind) values (p_who, p_kind); return true;
end $$;

create function public.cb_add(p jsonb, p_client text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s community.sounds;
begin
  if (select count(*) >= 20000 or coalesce(sum(size), 0) > 900000000 from community.sounds) then return jsonb_build_object('error', 'Die Bibliothek ist voll.', 'code', 507); end if;
  insert into community.sounds (id, name, cat, author, dur, ext, size, hash, key_hash, status)
  values (p->>'id', p->>'name', p->>'cat', p->>'by', (p->>'dur')::real, p->>'ext', (p->>'size')::int, p->>'hash', p->>'key_hash', p->>'status') returning * into s;
  return community.view(s, p_client, false);
exception when unique_violation then return jsonb_build_object('error', 'Diesen Sound gibt es hier schon.', 'code', 409);
end $$;

create function public.cb_like(p_id text, p_client text) returns jsonb language plpgsql security definer set search_path = '' as $$
declare s community.sounds;
begin
  select * into s from community.sounds where id = p_id;
  delete from community.likes where sound = p_id and client = p_client;
  if not found then insert into community.likes values (p_id, p_client) on conflict do nothing; end if;
  return community.view(s, p_client, false);
end $$;

create function public.cb_report(p_id text, p_who text) returns void language plpgsql security definer set search_path = '' as $$
begin
  insert into community.reports values (p_id, p_who) on conflict do nothing;
  update community.sounds set status = 'gemeldet' where id = p_id and status = 'ok' and (select count(*) from community.reports where sound = p_id) >= 3;
end $$;

create function public.cb_approve(p_id text) returns void language plpgsql security definer set search_path = '' as $$
begin update community.sounds set status = 'ok' where id = p_id; delete from community.reports where sound = p_id; end $$;
create function public.cb_delete(p_id text) returns void language sql security definer set search_path = '' as $$ delete from community.sounds where id = p_id $$;
create function public.cb_got(p_id text) returns void language sql security definer set search_path = '' as $$ update community.sounds set gets = gets + 1 where id = p_id $$;
create function public.cb_admin(p_hash text) returns boolean language sql stable security definer set search_path = '' as $$ select exists (select 1 from community.admins where hash = p_hash) $$;

-- Ein Einmal-Code macht genau ein Chemboard zum Moderator und ist danach verbraucht.
create function public.cb_claim(p_code text, p_admin text) returns boolean language plpgsql security definer set search_path = '' as $$
begin
  delete from community.claims where hash = p_code and expires > now();
  if not found then return false; end if;
  insert into community.admins (hash) values (p_admin) on conflict do nothing; return true;
end $$;

do $$ declare f regprocedure; begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace where (n.nspname = 'public' and p.proname like 'cb\_%') or n.nspname = 'community' loop
    execute format('revoke all on function %s from public, anon, authenticated', f);
    execute format('grant execute on function %s to service_role', f);
  end loop;
end $$;

insert into storage.buckets (id, name, public, file_size_limit) values ('sounds', 'sounds', false, 4194304) on conflict (id) do nothing;
