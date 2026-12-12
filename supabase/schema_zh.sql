-- ============================================================================
-- 笔记 · Bǐjì — Chinese Learning Notebook Schema for Supabase (Postgres)
-- Shares the same Supabase project & auth account as Cuaderno (Spanish),
-- cleanly isolated in public.zh_* tables with strict RLS policies.
-- ============================================================================

grant usage on schema public to authenticated;

-- 1. Hanzi Characters (汉语一级字 & [c] Character Recognition)
create table if not exists public.zh_characters (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  character text not null,
  word text not null default '',
  pinyin text not null default '',
  meaning text not null default '',
  tag text not null default 'c', -- 'c' (know spoken, learn char) | 'r' (review) | 'n' (new)
  source text not null default '',
  notes text not null default '',
  status text not null default 'new', -- 'new' | 'learning' | 'mastered'
  srs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_zh_characters_user_created
  on public.zh_characters (user_id, created_at desc);

alter table public.zh_characters enable row level security;
grant select, insert, update, delete on public.zh_characters to authenticated;

drop policy if exists "zh_characters_select_own" on public.zh_characters;
create policy "zh_characters_select_own" on public.zh_characters for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "zh_characters_insert_own" on public.zh_characters;
create policy "zh_characters_insert_own" on public.zh_characters for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "zh_characters_update_own" on public.zh_characters;
create policy "zh_characters_update_own" on public.zh_characters for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "zh_characters_delete_own" on public.zh_characters;
create policy "zh_characters_delete_own" on public.zh_characters for delete to authenticated using ((select auth.uid()) = user_id);

-- 2. Chinese Vocabulary (词汇)
create table if not exists public.zh_vocab (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  word text not null,
  pinyin text not null default '',
  meaning text not null default '',
  tag text not null default 'n', -- 'c' | 'r' | 'n'
  example text not null default '',
  source text not null default '',
  notes text not null default '',
  status text not null default 'new', -- 'new' | 'learning' | 'mastered'
  srs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_zh_vocab_user_created
  on public.zh_vocab (user_id, created_at desc);

alter table public.zh_vocab enable row level security;
grant select, insert, update, delete on public.zh_vocab to authenticated;

drop policy if exists "zh_vocab_select_own" on public.zh_vocab;
create policy "zh_vocab_select_own" on public.zh_vocab for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "zh_vocab_insert_own" on public.zh_vocab;
create policy "zh_vocab_insert_own" on public.zh_vocab for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "zh_vocab_update_own" on public.zh_vocab;
create policy "zh_vocab_update_own" on public.zh_vocab for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "zh_vocab_delete_own" on public.zh_vocab;
create policy "zh_vocab_delete_own" on public.zh_vocab for delete to authenticated using ((select auth.uid()) = user_id);

-- 3. Chengyu (成语)
create table if not exists public.zh_chengyu (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  chengyu text not null,
  pinyin text not null default '',
  meaning text not null default '',
  literal_note text not null default '',
  example text not null default '',
  source text not null default '',
  notes text not null default '',
  status text not null default 'new',
  srs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_zh_chengyu_user_created
  on public.zh_chengyu (user_id, created_at desc);

alter table public.zh_chengyu enable row level security;
grant select, insert, update, delete on public.zh_chengyu to authenticated;

drop policy if exists "zh_chengyu_select_own" on public.zh_chengyu;
create policy "zh_chengyu_select_own" on public.zh_chengyu for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "zh_chengyu_insert_own" on public.zh_chengyu;
create policy "zh_chengyu_insert_own" on public.zh_chengyu for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "zh_chengyu_update_own" on public.zh_chengyu;
create policy "zh_chengyu_update_own" on public.zh_chengyu for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "zh_chengyu_delete_own" on public.zh_chengyu;
create policy "zh_chengyu_delete_own" on public.zh_chengyu for delete to authenticated using ((select auth.uid()) = user_id);

-- 4. Colloquial & Internet Slang (口语 / 梗)
create table if not exists public.zh_colloquial (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  phrase text not null,
  pinyin text not null default '',
  meaning text not null default '',
  category text not null default 'Colloquial', -- 'Colloquial' | 'Internet / 梗' | 'Spoken Idiom' | 'Regional'
  example text not null default '',
  source text not null default '',
  notes text not null default '',
  status text not null default 'new',
  srs jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_zh_colloquial_user_created
  on public.zh_colloquial (user_id, created_at desc);

alter table public.zh_colloquial enable row level security;
grant select, insert, update, delete on public.zh_colloquial to authenticated;

drop policy if exists "zh_colloquial_select_own" on public.zh_colloquial;
create policy "zh_colloquial_select_own" on public.zh_colloquial for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "zh_colloquial_insert_own" on public.zh_colloquial;
create policy "zh_colloquial_insert_own" on public.zh_colloquial for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "zh_colloquial_update_own" on public.zh_colloquial;
create policy "zh_colloquial_update_own" on public.zh_colloquial for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "zh_colloquial_delete_own" on public.zh_colloquial;
create policy "zh_colloquial_delete_own" on public.zh_colloquial for delete to authenticated using ((select auth.uid()) = user_id);

-- 5. Notes from Media (YouTube, RedNote/小红书, TV Shows, Podcasts, Articles & Wiki, Comments)
create table if not exists public.zh_media_notes (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  media_type text not null default 'youtube',
  source_title text not null default '',
  date_label text not null default '',
  quote text not null,
  notes text not null default '',
  timestamp_label text not null default '',
  url text not null default '',
  focus_words text[] not null default '{}',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_zh_media_notes_user_created
  on public.zh_media_notes (user_id, created_at desc);

alter table public.zh_media_notes enable row level security;
grant select, insert, update, delete on public.zh_media_notes to authenticated;

drop policy if exists "zh_media_notes_select_own" on public.zh_media_notes;
create policy "zh_media_notes_select_own" on public.zh_media_notes for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "zh_media_notes_insert_own" on public.zh_media_notes;
create policy "zh_media_notes_insert_own" on public.zh_media_notes for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "zh_media_notes_update_own" on public.zh_media_notes;
create policy "zh_media_notes_update_own" on public.zh_media_notes for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "zh_media_notes_delete_own" on public.zh_media_notes;
create policy "zh_media_notes_delete_own" on public.zh_media_notes for delete to authenticated using ((select auth.uid()) = user_id);

-- 6. Daily Life & Family Notes (日常 / 家人)
create table if not exists public.zh_daily_notes (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  speaker text not null default 'Daily',
  date_label text not null default '',
  quote text not null,
  notes text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_zh_daily_notes_user_created
  on public.zh_daily_notes (user_id, created_at desc);

alter table public.zh_daily_notes enable row level security;
grant select, insert, update, delete on public.zh_daily_notes to authenticated;

drop policy if exists "zh_daily_notes_select_own" on public.zh_daily_notes;
create policy "zh_daily_notes_select_own" on public.zh_daily_notes for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "zh_daily_notes_insert_own" on public.zh_daily_notes;
create policy "zh_daily_notes_insert_own" on public.zh_daily_notes for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "zh_daily_notes_update_own" on public.zh_daily_notes;
create policy "zh_daily_notes_update_own" on public.zh_daily_notes for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "zh_daily_notes_delete_own" on public.zh_daily_notes;
create policy "zh_daily_notes_delete_own" on public.zh_daily_notes for delete to authenticated using ((select auth.uid()) = user_id);

-- 7. Chinese Scratchpad (Apple-Notes-style persistent freeform notes)
create table if not exists public.zh_scratchpad (
  user_id uuid not null references auth.users (id) on delete cascade,
  id text not null,
  title text not null default '随手记 Scratchpad',
  content text not null default '',
  filed_chunks jsonb not null default '[]'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id)
);

create index if not exists idx_zh_scratchpad_user_updated
  on public.zh_scratchpad (user_id, updated_at desc);

alter table public.zh_scratchpad enable row level security;
grant select, insert, update, delete on public.zh_scratchpad to authenticated;

drop policy if exists "zh_scratchpad_select_own" on public.zh_scratchpad;
create policy "zh_scratchpad_select_own" on public.zh_scratchpad for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "zh_scratchpad_insert_own" on public.zh_scratchpad;
create policy "zh_scratchpad_insert_own" on public.zh_scratchpad for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "zh_scratchpad_update_own" on public.zh_scratchpad;
create policy "zh_scratchpad_update_own" on public.zh_scratchpad for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "zh_scratchpad_delete_own" on public.zh_scratchpad;
create policy "zh_scratchpad_delete_own" on public.zh_scratchpad for delete to authenticated using ((select auth.uid()) = user_id);

-- 8. Chinese Study Settings & Streak
create table if not exists public.zh_settings (
  user_id uuid primary key references auth.users (id) on delete cascade,
  daily_review_goal integer not null default 10,
  reminder_days_threshold integer not null default 7,
  streak_days integer not null default 0,
  last_study_date bigint,
  reviewed_today_count integer not null default 0,
  updated_at timestamptz not null default now()
);

alter table public.zh_settings enable row level security;
grant select, insert, update, delete on public.zh_settings to authenticated;

drop policy if exists "zh_settings_select_own" on public.zh_settings;
create policy "zh_settings_select_own" on public.zh_settings for select to authenticated using ((select auth.uid()) = user_id);
drop policy if exists "zh_settings_insert_own" on public.zh_settings;
create policy "zh_settings_insert_own" on public.zh_settings for insert to authenticated with check ((select auth.uid()) = user_id);
drop policy if exists "zh_settings_update_own" on public.zh_settings;
create policy "zh_settings_update_own" on public.zh_settings for update to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id);
drop policy if exists "zh_settings_delete_own" on public.zh_settings;
create policy "zh_settings_delete_own" on public.zh_settings for delete to authenticated using ((select auth.uid()) = user_id);
