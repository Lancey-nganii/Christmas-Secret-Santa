-- Track whether a picked gift has been bought privately by the giver.
-- Only the giver can view or toggle bought_at via get_my_picks / set_pick_bought.

alter table app_private.gift_picks
  add column if not exists bought_at timestamptz;

-- Skip realtime broadcasts on shadow gift edits and private pick status toggles
-- (such as bought_at) so relatives stay unaware of personal shopping updates.
create or replace function app_private.broadcast_family_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_row jsonb;
  v_family_id uuid;
  v_member_id uuid;
  v_scope text;
begin
  v_row := coalesce(to_jsonb(new), to_jsonb(old));
  v_family_id := (v_row ->> 'family_id')::uuid;

  if tg_table_name = 'gifts' then
    if tg_op = 'UPDATE'
       and new.name is not distinct from old.name
       and new.note is not distinct from old.note
       and new.store_url is not distinct from old.store_url then
      return null;
    end if;

    v_scope := 'wishlist';
    v_member_id := (v_row ->> 'owner_member_id')::uuid;
  elsif tg_table_name = 'gift_picks' then
    if tg_op = 'UPDATE'
       and new.gift_id is not distinct from old.gift_id
       and new.giver_member_id is not distinct from old.giver_member_id
       and new.recipient_member_id is not distinct from old.recipient_member_id then
      return null;
    end if;

    v_scope := 'wishlist';
    v_member_id := (v_row ->> 'recipient_member_id')::uuid;
  else
    v_scope := 'family';
    v_member_id := (v_row ->> 'id')::uuid;
  end if;

  if v_family_id is not null then
    perform realtime.send(
      jsonb_build_object('scope', v_scope, 'member_id', v_member_id),
      'family_sync',
      'family:' || v_family_id::text,
      true
    );
  end if;

  return null;
end;
$$;

create or replace function public.get_my_picks()
returns jsonb
language plpgsql
stable
security definer
set search_path = app_private, public, pg_temp
as $$
declare
  v_member app_private.family_members%rowtype;
  v_picks jsonb;
begin
  v_member := app_private.require_current_member();

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'pick_id', gp.id,
        'picked_at', gp.picked_at,
        'bought_at', gp.bought_at,
        'recipient_member_id', recipient.id,
        'recipient_display_name', recipient.display_name,
        'gift_id', g.id,
        'gift_name', g.name,
        'gift_note', g.note,
        'store_url', g.store_url
      )
      order by lower(recipient.display_name) asc, gp.picked_at asc, gp.id asc
    ),
    '[]'::jsonb
  )
  into v_picks
  from app_private.gift_picks gp
  join app_private.gifts g
    on g.id = gp.gift_id
    and g.family_id = gp.family_id
  join app_private.family_members recipient
    on recipient.id = gp.recipient_member_id
    and recipient.family_id = gp.family_id
  where gp.family_id = v_member.family_id
    and gp.giver_member_id = v_member.id;

  return jsonb_build_object('picks', v_picks);
end;
$$;

create or replace function public.set_pick_bought(
  pick_id uuid,
  bought boolean
)
returns jsonb
language plpgsql
security definer
set search_path = app_private, public, pg_temp
as $$
declare
  v_member app_private.family_members%rowtype;
  v_pick app_private.gift_picks%rowtype;
begin
  v_member := app_private.require_current_member();

  select gp.*
  into v_pick
  from app_private.gift_picks gp
  where gp.id = set_pick_bought.pick_id
    and gp.family_id = v_member.family_id
  for update;

  if not found then
    raise exception 'PICK_NOT_FOUND: That gift pick was not found.' using errcode = 'P0002';
  end if;

  if v_pick.giver_member_id <> v_member.id then
    raise exception 'NOT_PICK_GIVER: You can only update your own gift picks.' using errcode = '42501';
  end if;

  update app_private.gift_picks gp
  set bought_at = case
    when coalesce(set_pick_bought.bought, false) then coalesce(gp.bought_at, now())
    else null
  end
  where gp.id = v_pick.id
  returning * into v_pick;

  return jsonb_build_object(
    'pick_id', v_pick.id,
    'bought_at', v_pick.bought_at
  );
end;
$$;

revoke all on function public.get_my_picks() from public, anon;
grant execute on function public.get_my_picks() to authenticated;

revoke all on function public.set_pick_bought(uuid, boolean) from public, anon;
grant execute on function public.set_pick_bought(uuid, boolean) to authenticated;
