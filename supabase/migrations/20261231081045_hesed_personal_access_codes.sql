begin;
create extension if not exists pgcrypto with schema extensions;
create table if not exists public.hesed_personal_access_codes (
  user_id uuid primary key references auth.users(id) on delete cascade,
  code_hash text not null,
  failed_attempts integer not null default 0 check (failed_attempts between 0 and 5),
  locked_until timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
alter table public.hesed_personal_access_codes enable row level security;
revoke all on table public.hesed_personal_access_codes from anon, authenticated, public;

create or replace function public.hesed_personal_access_code_action(p_user_id uuid,p_action text,p_code text default null,p_new_code text default null)
returns jsonb language plpgsql security definer set search_path=pg_catalog,public,extensions as $$
declare r public.hesed_personal_access_codes%rowtype;
begin
  if p_user_id is null or p_action not in ('set','verify','change') then raise exception 'INVALID_REQUEST'; end if;
  if p_action in ('set','change') and (p_new_code is null or p_new_code !~ '^[0-9]{6,8}$') then raise exception 'CODE_FORMAT'; end if;
  select * into r from public.hesed_personal_access_codes where user_id=p_user_id for update;
  if p_action='set' then
    if found then raise exception 'CODE_ALREADY_EXISTS'; end if;
    insert into public.hesed_personal_access_codes(user_id,code_hash) values(p_user_id,extensions.crypt(p_new_code,extensions.gen_salt('bf',12)));
    return jsonb_build_object('ok',true);
  end if;
  if not found then return jsonb_build_object('valid',false,'setup_required',true); end if;
  if r.locked_until is not null and r.locked_until>now() then return jsonb_build_object('valid',false,'locked',true,'retry_after',ceil(extract(epoch from (r.locked_until-now())))); end if;
  if p_code is null or p_code !~ '^[0-9]{6,8}$' or r.code_hash<>extensions.crypt(p_code,r.code_hash) then
    update public.hesed_personal_access_codes set failed_attempts=least(failed_attempts+1,5),locked_until=case when failed_attempts+1>=5 then now()+interval '15 minutes' else null end,updated_at=now() where user_id=p_user_id;
    return jsonb_build_object('valid',false,'locked',r.failed_attempts+1>=5);
  end if;
  if p_action='change' then
    update public.hesed_personal_access_codes set code_hash=extensions.crypt(p_new_code,extensions.gen_salt('bf',12)),failed_attempts=0,locked_until=null,updated_at=now() where user_id=p_user_id;
  else
    update public.hesed_personal_access_codes set failed_attempts=0,locked_until=null,updated_at=now() where user_id=p_user_id;
  end if;
  return jsonb_build_object('valid',true);
end; $$;
revoke all on function public.hesed_personal_access_code_action(uuid,text,text,text) from public,anon,authenticated;
grant execute on function public.hesed_personal_access_code_action(uuid,text,text,text) to service_role;
commit;
