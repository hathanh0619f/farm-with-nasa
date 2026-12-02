-- Farm with NASA (Team SIRIUS) — Optional Global Leaderboard Table for Supabase
-- Run this script once in Supabase Dashboard -> SQL Editor -> New Query -> Run.

create table if not exists public.leaderboard (
  id bigint generated always as identity primary key,
  player_name text not null check (char_length(trim(player_name)) between 1 and 28),
  region_id text not null,
  region_name text not null,
  mode text not null default 'sandbox' check (mode in ('demo', 'campaign', 'sandbox', 'dynasty')),
  score integer not null check (score between 0 and 100),
  streak_years integer not null default 1 check (streak_years between 1 and 20),
  created_at timestamptz not null default now()
);

create index if not exists idx_leaderboard_score_streak
  on public.leaderboard (score desc, streak_years desc, created_at desc);

alter table public.leaderboard enable row level security;

-- Allow anyone playing the public web game to read Top scores
drop policy if exists "Public read leaderboard" on public.leaderboard;
create policy "Public read leaderboard"
  on public.leaderboard
  for select
  to anon, authenticated
  using (true);

-- Allow players to submit scores without requiring account login
drop policy if exists "Public insert leaderboard" on public.leaderboard;
create policy "Public insert leaderboard"
  on public.leaderboard
  for insert
  to anon, authenticated
  with check (score between 0 and 100 and streak_years between 1 and 20);
