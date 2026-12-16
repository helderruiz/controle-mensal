begin;

alter table public.profiles
  add column if not exists blocked_at timestamptz;

-- Extend the admin-only user listing with the timestamps needed by follow-up lists.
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
  plan_expires_at timestamptz,
  blocked_at timestamptz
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
    p.plan_expires_at,
    p.blocked_at
  from auth.users u
  left join public.profiles p on p.id = u.id
  order by u.created_at desc;
end;
$$;

create or replace function public.admin_set_user_status(target_user_id uuid, new_status text)
returns void
security definer
set search_path = ''
language plpgsql
as $$
begin
  if not public.is_admin_user() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if new_status not in ('Ativo', 'Bloqueado') then
    raise exception 'Invalid status' using errcode = '22023';
  end if;

  update public.profiles
  set status = new_status,
      blocked_at = case when new_status = 'Bloqueado' then now() else null end
  where id = target_user_id;

  if not found then
    insert into public.profiles (id, status, blocked_at)
    values (
      target_user_id,
      new_status,
      case when new_status = 'Bloqueado' then now() else null end
    );
  end if;
end;
$$;

revoke all on function public.get_admin_users() from public, anon;
revoke all on function public.admin_set_user_status(uuid, text) from public, anon;
grant execute on function public.get_admin_users() to authenticated;
grant execute on function public.admin_set_user_status(uuid, text) to authenticated;

commit;
