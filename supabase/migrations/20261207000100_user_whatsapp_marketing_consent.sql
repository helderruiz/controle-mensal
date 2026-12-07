begin;

alter table public.profiles
  add column if not exists phone text,
  add column if not exists whatsapp_marketing_consent boolean not null default false,
  add column if not exists whatsapp_marketing_consent_at timestamptz,
  add column if not exists whatsapp_marketing_revoked_at timestamptz;

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  wants_whatsapp_marketing boolean := lower(coalesce(new.raw_user_meta_data->>'whatsapp_marketing_consent', 'false')) = 'true';
begin
  insert into public.profiles (
    id, email, full_name, role, status, plan, created_at,
    phone, whatsapp_marketing_consent, whatsapp_marketing_consent_at,
    whatsapp_marketing_revoked_at
  )
  values (
    new.id,
    new.email,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    case when lower(new.email) = 'helder.ruiz.marcelino@gmail.com' then 'ADMIN' else 'CLIENT' end,
    'Ativo',
    'GRATUITO',
    now(),
    nullif(new.raw_user_meta_data->>'phone', ''),
    wants_whatsapp_marketing,
    case when wants_whatsapp_marketing then now() else null end,
    null
  )
  on conflict (id) do nothing;

  return new;
end;
$$;

drop function if exists public.get_admin_users();

create function public.get_admin_users()
returns table (
  id uuid,
  email text,
  full_name text,
  role text,
  status text,
  plan text,
  created_at timestamptz,
  phone text,
  whatsapp_marketing_consent boolean
)
security definer
set search_path = ''
language plpgsql
as $$
begin
  if not public.is_admin_user() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  return query
  select
    u.id,
    u.email::text,
    coalesce(p.full_name, u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1))::text,
    coalesce(p.role, case when lower(u.email) = 'helder.ruiz.marcelino@gmail.com' then 'ADMIN' else 'CLIENT' end)::text,
    coalesce(p.status, 'Ativo')::text,
    coalesce(p.plan, 'GRATUITO')::text,
    u.created_at,
    p.phone,
    coalesce(p.whatsapp_marketing_consent, false)
  from auth.users u
  left join public.profiles p on p.id = u.id
  order by u.created_at desc;
end;
$$;

revoke all on function public.get_admin_users() from public, anon;
grant execute on function public.get_admin_users() to authenticated;

create or replace function public.save_own_whatsapp_contact(p_phone text, p_marketing_consent boolean)
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  current_consent boolean;
  current_consent_at timestamptz;
  current_revoked_at timestamptz;
  clean_phone text := nullif(btrim(p_phone), '');
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  if clean_phone is not null and clean_phone !~ '^\+[1-9][0-9]{7,14}$' then
    raise exception 'Invalid phone number' using errcode = '22023';
  end if;

  if coalesce(p_marketing_consent, false) and clean_phone is null then
    raise exception 'Phone is required for marketing consent' using errcode = '22023';
  end if;

  select whatsapp_marketing_consent, whatsapp_marketing_consent_at, whatsapp_marketing_revoked_at
  into current_consent, current_consent_at, current_revoked_at
  from public.profiles
  where id = auth.uid();

  if not found then
    raise exception 'Profile not found' using errcode = 'P0002';
  end if;

  update public.profiles
  set phone = clean_phone,
      whatsapp_marketing_consent = coalesce(p_marketing_consent, false),
      whatsapp_marketing_consent_at = case
        when coalesce(p_marketing_consent, false)
          then coalesce(case when current_consent then current_consent_at end, now())
        else current_consent_at
      end,
      whatsapp_marketing_revoked_at = case
        when coalesce(p_marketing_consent, false) then null
        when coalesce(current_consent, false) then now()
        else current_revoked_at
      end
  where id = auth.uid();
end;
$$;

revoke all on function public.save_own_whatsapp_contact(text, boolean) from public, anon;
grant execute on function public.save_own_whatsapp_contact(text, boolean) to authenticated;

create or replace function public.revoke_own_whatsapp_marketing_consent()
returns void
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode = '42501';
  end if;

  update public.profiles
  set whatsapp_marketing_consent = false,
      whatsapp_marketing_revoked_at = now()
  where id = auth.uid();
end;
$$;

revoke all on function public.revoke_own_whatsapp_marketing_consent() from public, anon;
grant execute on function public.revoke_own_whatsapp_marketing_consent() to authenticated;

commit;

notify pgrst, 'reload schema';
