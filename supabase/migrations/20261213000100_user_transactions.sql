-- Lançamentos financeiros privados por usuário autenticado.
create table if not exists public.user_transactions (
  user_id uuid not null references auth.users(id) on delete cascade,
  id text not null,
  transaction_data jsonb not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  primary key (user_id, id),
  constraint user_transactions_data_is_object check (jsonb_typeof(transaction_data) = 'object')
);

alter table public.user_transactions enable row level security;
revoke all on public.user_transactions from anon, authenticated;
grant select, insert, update, delete on public.user_transactions to authenticated;

drop policy if exists "Users can read own transactions" on public.user_transactions;
create policy "Users can read own transactions"
  on public.user_transactions for select to authenticated
  using ((select auth.uid()) = user_id);

drop policy if exists "Users can insert own transactions" on public.user_transactions;
create policy "Users can insert own transactions"
  on public.user_transactions for insert to authenticated
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can update own transactions" on public.user_transactions;
create policy "Users can update own transactions"
  on public.user_transactions for update to authenticated
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users can delete own transactions" on public.user_transactions;
create policy "Users can delete own transactions"
  on public.user_transactions for delete to authenticated
  using ((select auth.uid()) = user_id);

create index if not exists user_transactions_user_updated_idx
  on public.user_transactions (user_id, updated_at desc);
