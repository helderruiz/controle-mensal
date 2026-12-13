create table if not exists public.user_dashboard_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  preferences jsonb not null default '{"browserAccess":true,"dailyStreak":true,"spendingInsight":true,"monthlyGoal":true}'::jsonb,
  updated_at timestamptz not null default now(),
  constraint user_dashboard_preferences_is_object check (jsonb_typeof(preferences) = 'object')
);

alter table public.user_dashboard_preferences enable row level security;
revoke all on public.user_dashboard_preferences from anon, authenticated;
grant select, insert, update on public.user_dashboard_preferences to authenticated;

drop policy if exists "Users can read own dashboard preferences"
  on public.user_dashboard_preferences;
create policy "Users can read own dashboard preferences"
  on public.user_dashboard_preferences for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own dashboard preferences"
  on public.user_dashboard_preferences;
create policy "Users can insert own dashboard preferences"
  on public.user_dashboard_preferences for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own dashboard preferences"
  on public.user_dashboard_preferences;
create policy "Users can update own dashboard preferences"
  on public.user_dashboard_preferences for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);
