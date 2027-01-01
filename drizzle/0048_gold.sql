-- The Costco gold board is an independent service. Only the Clerk identity is shared.
create table if not exists gold_subscriptions (
  id text primary key,
  user_id text not null references users(id) on delete cascade,
  customer text not null,
  status text not null,
  usd int not null check (usd in (10)),
  next_usd int check (next_usd=10),
  until_at timestamptz not null,
  canceling boolean not null default false,
  event_at bigint not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists gold_subscriptions_member on gold_subscriptions(user_id,until_at desc);
create table if not exists gold_checkouts (
  user_id text primary key references users(id) on delete cascade,
  token text unique not null,
  session_id text unique,
  usd int not null check (usd in (10)),
  rules jsonb not null,
  expires_at timestamptz not null,
  activated text,
  created_at timestamptz not null default now()
);
create table if not exists gold_settings (
  user_id text primary key references users(id) on delete cascade,
  rules jsonb not null,
  email_on boolean not null default true,
  push_on boolean not null default false,
  paused boolean not null default false,
  updated_at timestamptz not null default now()
);

-- The public rows are the worker's own readings, released five minutes late. A web page never reads gold_live.
create table if not exists gold_live (
  id text primary key,
  offer text not null,
  route text not null,
  store text not null,
  data jsonb not null,
  checked bigint not null,
  valid boolean not null
);
create table if not exists gold_public (like gold_live including all);
create index if not exists gold_public_store on gold_public(store,offer);
create table if not exists gold_history (
  id text not null,
  offer text not null,
  route text not null,
  store text not null,
  started bigint not null,
  data jsonb not null,
  primary key(id,started)
);
create index if not exists gold_history_time on gold_history(store,started desc);
create index if not exists gold_history_offer on gold_history(offer,route,store,started desc);
-- Consecutive observations with the same state and price form one public interval.
-- An interval is never stretched across two hours without a reading.
create or replace function gold_public_change() returns trigger language plpgsql as $$
begin
  if new.valid and (
    tg_op='INSERT' or not old.valid or
    (new.data->>'state') is distinct from (old.data->>'state') or
    (new.data->>'price') is distinct from (old.data->>'price') or
    new.checked - old.checked > 7200000
  ) then
    insert into gold_history(id,offer,route,store,started,data)
      values(new.id,new.offer,new.route,new.store,new.checked,new.data)
      on conflict do nothing;
  end if;
  return null;
end $$;
drop trigger if exists gold_public_observed on gold_public;
create trigger gold_public_observed after insert or update on gold_public
  for each row execute function gold_public_change();

create table if not exists gold_delivery (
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
create index if not exists gold_pending on gold_delivery(retry_at) where finished_at is null;
create table if not exists gold_control (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
