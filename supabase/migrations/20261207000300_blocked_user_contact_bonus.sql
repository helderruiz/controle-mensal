begin;

alter table public.profiles
  add column if not exists blocked_contact_bonus_claimed_at timestamptz;

create or replace function public.claim_blocked_contact_bonus(p_phone text, p_marketing_consent boolean)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_user_id uuid := auth.uid();
  profile_status text;
  profile_plan text;
  profile_expires_at timestamptz;
  profile_created_at timestamptz;
  bonus_claimed_at timestamptz;
  block_active boolean := true;
  block_start_date date := date '2026-12-01';
  is_blocked boolean := false;
  new_expires_at timestamptz;
begin
  if current_user_id is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  -- Save the contact preferences independently of whether the bonus is available.
  perform public.save_own_whatsapp_contact(p_phone, p_marketing_consent);

  select status, plan, plan_expires_at, created_at, blocked_contact_bonus_claimed_at
  into profile_status, profile_plan, profile_expires_at, profile_created_at, bonus_claimed_at
  from public.profiles
  where id = current_user_id
  for update;

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  if public.is_admin_user() then
    return false;
  end if;

  is_blocked := lower(coalesce(profile_status, '')) = 'bloqueado';

  if not is_blocked then
    if profile_plan = 'MENSAL_4_99'
      and (profile_expires_at is null or profile_expires_at > now()) then
      return false;
    end if;

    if profile_plan = 'TRIAL'
      and profile_expires_at is not null
      and profile_expires_at > now() then
      return false;
    end if;

    if exists (
      select 1
      from public.subscriptions s
      where s.user_id = current_user_id
        and lower(s.status) in ('ativa', 'active')
        and s.current_period_end > now()
    ) then
      return false;
    end if;

    if profile_created_at + interval '30 days' > now() then
      return false;
    end if;

    select coalesce((value->>'block_active')::boolean, true),
           coalesce(nullif(value->>'block_start_date', '')::date, date '2026-12-01')
    into block_active, block_start_date
    from public.system_settings
    where key = 'subscription_config';

    if not found then
      block_active := true;
      block_start_date := date '2026-12-01';
    end if;

    is_blocked := block_active
      and now() >= (block_start_date::timestamp at time zone 'America/Sao_Paulo');
  end if;

  if not is_blocked or nullif(btrim(p_phone), '') is null or bonus_claimed_at is not null then
    return false;
  end if;

  new_expires_at := greatest(coalesce(profile_expires_at, now()), now()) + interval '7 days';

  update public.profiles
  set status = 'Ativo',
      plan = case when profile_plan = 'MENSAL_4_99' then 'MENSAL_4_99' else 'TRIAL' end,
      plan_expires_at = new_expires_at,
      blocked_contact_bonus_claimed_at = now()
  where id = current_user_id;

  if profile_plan = 'MENSAL_4_99' then
    update public.subscriptions
    set current_period_end = greatest(coalesce(current_period_end, now()), now()) + interval '7 days'
    where id = (
      select s.id
      from public.subscriptions s
      where s.user_id = current_user_id
        and lower(s.status) in ('ativa', 'active')
      order by s.created_at desc
      limit 1
    );
  end if;

  return true;
end;
$$;

revoke all on function public.claim_blocked_contact_bonus(text, boolean) from public, anon;
grant execute on function public.claim_blocked_contact_bonus(text, boolean) to authenticated;

commit;

notify pgrst, 'reload schema';
