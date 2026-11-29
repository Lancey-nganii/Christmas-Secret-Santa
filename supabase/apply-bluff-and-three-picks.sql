-- Run this one-time script in the Supabase Dashboard -> SQL Editor
-- to finish applying the 3-picks-per-relative constraint removal and
-- the hidden-pick remove_gift / undo_pick RPCs.
-- (The non-destructive shadow columns, indexes, and remaining RPCs were
-- already applied.)

alter table app_private.gift_picks
  drop constraint if exists gift_picks_one_per_giver_recipient;

create or replace function public.remove_gift(gift_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = app_private, public, pg_temp
as $$
declare
  v_member app_private.family_members%rowtype;
  v_gift app_private.gifts%rowtype;
  v_is_picked boolean;
begin
  v_member := app_private.require_current_member();

  select g.*
  into v_gift
  from app_private.gifts g
  where g.id = remove_gift.gift_id
    and g.family_id = v_member.family_id
  for update;

  if not found or v_gift.owner_shadow_removed then
    raise exception 'GIFT_NOT_FOUND: Gift was not found.' using errcode = 'P0002';
  end if;

  if v_gift.owner_member_id <> v_member.id then
    raise exception 'NOT_GIFT_OWNER: You can only remove gifts from your own wishlist.' using errcode = '42501';
  end if;

  v_is_picked := exists (
    select 1
    from app_private.gift_picks gp
    where gp.gift_id = v_gift.id
  );

  if v_is_picked then
    update app_private.gifts g
    set owner_shadow_removed = true,
        owner_shadow_edited = false,
        owner_shadow_name = null,
        owner_shadow_note = null,
        owner_shadow_store_url = null,
        updated_at = now()
    where g.id = v_gift.id;
  else
    delete from app_private.gifts g
    where g.id = v_gift.id;
  end if;

  return jsonb_build_object(
    'removed', true,
    'gift_id', v_gift.id
  );
end;
$$;

create or replace function public.undo_pick(pick_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = app_private, public, pg_temp
as $$
declare
  v_member app_private.family_members%rowtype;
  v_pick app_private.gift_picks%rowtype;
  v_gift app_private.gifts%rowtype;
  v_has_gift boolean := false;
begin
  v_member := app_private.require_current_member();

  select gp.*
  into v_pick
  from app_private.gift_picks gp
  where gp.id = undo_pick.pick_id
    and gp.family_id = v_member.family_id
  for update;

  if not found then
    return jsonb_build_object(
      'outcome', 'already_undone',
      'pick_id', undo_pick.pick_id
    );
  end if;

  if v_pick.giver_member_id <> v_member.id then
    raise exception 'NOT_PICK_GIVER: You can only undo your own gift pick.' using errcode = '42501';
  end if;

  select g.*
  into v_gift
  from app_private.gifts g
  where g.id = v_pick.gift_id
    and g.family_id = v_pick.family_id
  for update;

  if found then
    v_has_gift := true;
  end if;

  delete from app_private.gift_picks gp
  where gp.id = v_pick.id;

  if v_has_gift then
    if v_gift.owner_shadow_removed then
      delete from app_private.gifts g
      where g.id = v_gift.id;
    elsif v_gift.owner_shadow_edited then
      update app_private.gifts g
      set name = coalesce(v_gift.owner_shadow_name, v_gift.name),
          note = v_gift.owner_shadow_note,
          store_url = v_gift.owner_shadow_store_url,
          owner_shadow_edited = false,
          owner_shadow_name = null,
          owner_shadow_note = null,
          owner_shadow_store_url = null,
          owner_shadow_removed = false,
          updated_at = now()
      where g.id = v_gift.id;
    end if;
  end if;

  return jsonb_build_object(
    'outcome', 'undone',
    'pick_id', v_pick.id,
    'gift_id', v_pick.gift_id,
    'recipient_member_id', v_pick.recipient_member_id
  );
end;
$$;

revoke all on function public.remove_gift(uuid) from public, anon;
revoke all on function public.undo_pick(uuid) from public, anon;

grant execute on function public.remove_gift(uuid) to authenticated;
grant execute on function public.undo_pick(uuid) to authenticated;
