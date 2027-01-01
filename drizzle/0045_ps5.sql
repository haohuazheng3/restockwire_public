-- PS5 is an independent service. Only the Clerk identity is shared.
create table if not exists ps5_subscriptions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  customer text not null,
  status text not null,
  usd int not null check (usd in (5,8)),
  next_usd int check (next_usd=5),
  until_at timestamptz not null,
  canceling boolean not null default false,
  event_at bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists ps5_subscriptions_member on ps5_subscriptions(user_id,until_at desc);
create table if not exists ps5_checkouts (
  user_id text primary key references users(id) on delete cascade,
  token text unique not null,
  session_id text unique,
  usd int not null check (usd in (5,8)),
  rules jsonb not null,
  expires_at timestamptz not null,
  activated text,
  created_at timestamptz not null default now()
);
create table if not exists ps5_settings (
  user_id text primary key references users(id) on delete cascade,
  rules jsonb not null,
  email_on boolean not null default true,
  push_on boolean not null default false,
  paused boolean not null default false,
  updated_at timestamptz not null default now()
);

-- Public samples have their own cadence. A web page never reads ps5_live.
create table if not exists ps5_live (
  id text primary key,
  offer text not null,
  route text not null,
  store text not null,
  data jsonb not null,
  checked bigint not null,
  valid boolean not null
);
create table if not exists ps5_public (like ps5_live including all);
create index if not exists ps5_public_store on ps5_public(store,offer);
create table if not exists ps5_history (
  id text not null,
  offer text not null,
  route text not null,
  store text not null,
  started bigint not null,
  data jsonb not null,
  primary key(id,started)
);
create index if not exists ps5_history_time on ps5_history(store,started desc);
create index if not exists ps5_history_offer on ps5_history(offer,route,store,started desc);
-- Consecutive observations at the same price form one public interval. A
-- stale interval is never stretched across downtime or an indeterminate read.
create or replace function ps5_public_change() returns trigger language plpgsql as $$
begin
  if new.valid and (
    tg_op='INSERT' or not old.valid or
    (new.data-'observed') is distinct from (old.data-'observed') or
    new.checked - old.checked > case new.route when 'in-store' then 1800000 when 'pickup' then 18000000 else 180000 end
  ) then
    insert into ps5_history(id,offer,route,store,started,data)
      values(new.id,new.offer,new.route,new.store,new.checked,new.data)
      on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists ps5_public_observed on ps5_public;
create trigger ps5_public_observed after insert or update on ps5_public
  for each row execute function ps5_public_change();

create table if not exists ps5_delivery (
  id text not null,
  user_id text not null references users(id) on delete cascade,
  channel text not null check (channel in ('push','email')),
  data jsonb not null,
  appeared bigint not null,
  until_at timestamptz not null,
  attempts int not null default 0,
  retry_at timestamptz not null default now(),
  finished_at timestamptz,
  primary key(user_id,id,channel,appeared)
);
create index if not exists ps5_pending on ps5_delivery(retry_at) where finished_at is null;
create table if not exists ps5_control (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
