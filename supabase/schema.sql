-- Redesign Lab storage (roadmap step 6). Run once in the Supabase SQL editor.
-- The API server talks to these tables with the service-role key from .env (server only).
-- RLS is enabled with no policies, so the anon/public key can read or write nothing.

create table if not exists products (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  data jsonb not null,                 -- the Product inputs
  created_at timestamptz not null default now()
);

create table if not exists runs (
  id uuid primary key default gen_random_uuid(),
  product_id uuid not null references products(id) on delete cascade,
  name text not null,
  segment_id text not null,
  settings jsonb not null,             -- PvSettings
  ai_ideas jsonb not null default '[]',-- raw brainstormed ideas (re-validated on load)
  summary jsonb not null,              -- single score, climate per wear, recommended bundle, PV
  created_at timestamptz not null default now()
);

create table if not exists critique_logs (
  id uuid primary key default gen_random_uuid(),
  run_id uuid not null references runs(id) on delete cascade,
  log jsonb not null,                  -- loopLog() output
  created_at timestamptz not null default now()
);

create index if not exists runs_created_at on runs (created_at desc);
create index if not exists critique_logs_run on critique_logs (run_id);

alter table products enable row level security;
alter table runs enable row level security;
alter table critique_logs enable row level security;
