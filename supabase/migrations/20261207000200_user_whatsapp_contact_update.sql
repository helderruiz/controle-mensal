begin;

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

commit;

notify pgrst, 'reload schema';
