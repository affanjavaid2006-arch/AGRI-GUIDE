-- Run once in the Supabase SQL editor. Use the service_role key as SUPABASE_KEY
-- (server-side only); it bypasses row-level security.

create table if not exists analyses (
  id                 uuid primary key,
  session_id         text not null,
  lat                double precision not null,
  lon                double precision not null,
  crop_id            text not null,
  likelihood_pct     integer not null,
  hint_level         text not null,
  telemetry_snapshot jsonb not null,
  created_at         timestamptz not null default now()
);
create index if not exists analyses_session_idx on analyses (session_id, created_at desc);

create table if not exists chat_messages (
  id          bigint generated always as identity primary key,
  analysis_id uuid not null,
  session_id  text not null,
  language    text not null,
  question    text not null,
  answer      text not null,
  source      text not null,
  created_at  timestamptz not null default now()
);
create index if not exists chat_messages_analysis_idx on chat_messages (analysis_id, created_at);
