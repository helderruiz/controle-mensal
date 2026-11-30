begin;

create or replace function public.admin_delete_user(target_user_id uuid)
returns boolean
security definer
set search_path = ''
language plpgsql
as $$
declare
  deleted_count integer;
begin
  if not public.is_admin_user() then
    raise exception 'Forbidden' using errcode = '42501';
  end if;

  if target_user_id is null or target_user_id = auth.uid() then
    raise exception 'Cannot delete the current admin user' using errcode = '22023';
  end if;

  if exists (
    select 1
    from public.admin_identity
    where user_id = target_user_id
  ) then
    raise exception 'Cannot delete the configured admin user' using errcode = '22023';
  end if;

  delete from auth.users
  where id = target_user_id;

  get diagnostics deleted_count = row_count;
  return deleted_count = 1;
end;
$$;

revoke all on function public.admin_delete_user(uuid) from public, anon;
grant execute on function public.admin_delete_user(uuid) to authenticated;

commit;
