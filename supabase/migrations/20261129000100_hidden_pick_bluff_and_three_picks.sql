-- Hidden-pick "bluff" wishlist updates + up to 3 picks per relative.
--
-- Rules:
-- 1. Gift owners never see pick status on their own wishlist. If an owner edits or
--    removes a gift that someone already picked, the change is saved strictly in
--    owner_shadow_* columns visible only to the owner, while relatives and
--    Gifts Picked continue seeing the canonical gift and pick state.
-- 2. If the giver later undoes that pick, any pending owner shadow state is
--    reconciled for real (shadow remove deletes the gift; shadow edit promotes
--    into the canonical fields so others can pick the updated wish).
-- 3. Any family member can pick up to 3 gifts per relative.

alter table app_private.gifts
  add column if not exists owner_shadow_edited boolean not null default false,
  add column if not exists owner_shadow_name text
    constraint gifts_owner_shadow_name_length
      check (owner_shadow_name is null or char_length(btrim(owner_shadow_name)) between 1 and 160),
  add column if not exists owner_shadow_note text
    constraint gifts_owner_shadow_note_length
      check (owner_shadow_note is null or char_length(btrim(owner_shadow_note)) between 1 and 500),
  add column if not exists owner_shadow_store_url text
    constraint gifts_owner_shadow_store_url_valid
      check (
        owner_shadow_store_url is null
        or (char_length(owner_shadow_store_url) <= 2048 and owner_shadow_store_url ~* '^https?://[^\s]+$')
      ),
  add column if not exists owner_shadow_removed boolean not null default false;

create index if not exists gift_picks_family_giver_recipient_idx
  on app_private.gift_picks (family_id, giver_member_id, recipient_member_id);

alter table app_private.gift_picks
  drop constraint if exists gift_picks_one_per_giver_recipient;

-- Skip realtime broadcasts for shadow-only updates so relatives do not receive
-- invalidation pings when an owner edits/removes an already-picked gift.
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

create or replace function public.get_family()
returns jsonb
language plpgsql
stable
security definer
set search_path = app_private, public, pg_temp
as $$
declare
  v_member app_private.family_members%rowtype;
  v_family app_private.families%rowtype;
  v_viewer_gift_count integer;
  v_viewer_pick_count integer;
  v_relatives jsonb;
begin
  v_member := app_private.require_current_member();

  select f.*
  into v_family
  from app_private.families f
  where f.id = v_member.family_id;

  -- Owner count reflects only items visible on the viewer's own wishlist.
  select count(*)::int
  into v_viewer_gift_count
  from app_private.gifts g
  where g.owner_member_id = v_member.id
    and not g.owner_shadow_removed;

  select count(*)::int
  into v_viewer_pick_count
  from app_private.gift_picks gp
  where gp.family_id = v_member.family_id
    and gp.giver_member_id = v_member.id;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'member_id', fm.id,
        'display_name', fm.display_name,
        'gift_count', coalesce(gc.gift_count, 0),
        'has_wishlist', coalesce(gc.gift_count, 0) > 0,
        'picked_by_viewer', coalesce(vp.pick_count, 0) > 0,
        'viewer_pick_count', coalesce(vp.pick_count, 0)
      )
      order by lower(fm.display_name) asc, fm.id asc
    ),
    '[]'::jsonb
  )
  into v_relatives
  from app_private.family_members fm
  left join lateral (
    select count(*)::int as gift_count
    from app_private.gifts g
    where g.owner_member_id = fm.id
  ) gc on true
  left join lateral (
    select count(*)::int as pick_count
    from app_private.gift_picks gp
    where gp.family_id = v_member.family_id
      and gp.giver_member_id = v_member.id
      and gp.recipient_member_id = fm.id
  ) vp on true
  where fm.family_id = v_member.family_id
    and fm.id <> v_member.id;

  return jsonb_build_object(
    'family', jsonb_build_object(
      'id', v_family.id,
      'name', v_family.name
    ),
    'viewer', jsonb_build_object(
      'member_id', v_member.id,
      'display_name', v_member.display_name,
      'username', v_member.username,
      'is_organizer', v_member.is_organizer,
      'gift_count', v_viewer_gift_count,
      'pick_count', v_viewer_pick_count
    ),
    'relatives', v_relatives
  );
end;
$$;

create or replace function public.get_wishlist(member_id uuid)
returns jsonb
language plpgsql
stable
security definer
set search_path = app_private, public, pg_temp
as $$
declare
  c_max_picks_per_recipient constant integer := 3;
  v_member app_private.family_members%rowtype;
  v_target app_private.family_members%rowtype;
  v_is_own boolean;
  v_viewer_pick_count integer := 0;
  v_viewer_picked_gift_id uuid := null;
  v_gifts jsonb;
begin
  v_member := app_private.require_current_member();

  select fm.*
  into v_target
  from app_private.family_members fm
  where fm.id = get_wishlist.member_id
    and fm.family_id = v_member.family_id;

  if not found then
    raise exception 'MEMBER_NOT_FOUND: Relative was not found in your family.' using errcode = 'P0002';
  end if;

  v_is_own := (v_target.id = v_member.id);

  if not v_is_own then
    select
      count(*)::int,
      (array_agg(gp.gift_id order by gp.picked_at asc, gp.id asc))[1]
    into v_viewer_pick_count, v_viewer_picked_gift_id
    from app_private.gift_picks gp
    where gp.family_id = v_member.family_id
      and gp.giver_member_id = v_member.id
      and gp.recipient_member_id = v_target.id;
  end if;

  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        'id', g.id,
        'name', case
          when v_is_own and g.owner_shadow_edited then coalesce(g.owner_shadow_name, g.name)
          else g.name
        end,
        'note', case
          when v_is_own and g.owner_shadow_edited then g.owner_shadow_note
          else g.note
        end,
        'store_url', case
          when v_is_own and g.owner_shadow_edited then g.owner_shadow_store_url
          else g.store_url
        end,
        'created_at', g.created_at,
        'updated_at', g.updated_at,
        'status', case
          when v_is_own then 'available'
          when gp.id is null then 'available'
          when gp.giver_member_id = v_member.id then 'picked_by_you'
          else 'already_picked'
        end,
        'can_pick', (not v_is_own) and gp.id is null and v_viewer_pick_count < c_max_picks_per_recipient,
        'can_edit', v_is_own,
        'pick_id', case
          when (not v_is_own) and gp.giver_member_id = v_member.id then gp.id
          else null
        end
      )
      order by g.created_at asc, g.id asc
    ),
    '[]'::jsonb
  )
  into v_gifts
  from app_private.gifts g
  left join app_private.gift_picks gp
    on gp.gift_id = g.id
  where g.owner_member_id = v_target.id
    and g.family_id = v_member.family_id
    and (not v_is_own or not g.owner_shadow_removed);

  return jsonb_build_object(
    'member_id', v_target.id,
    'display_name', v_target.display_name,
    'is_own_wishlist', v_is_own,
    'viewer_picked_gift_id', v_viewer_picked_gift_id,
    'viewer_pick_count', v_viewer_pick_count,
    'max_picks_per_recipient', c_max_picks_per_recipient,
    'gifts', v_gifts
  );
end;
$$;

create or replace function public.update_gift(
  gift_id uuid,
  name text,
  note text default null,
  store_url text default null
)
returns jsonb
language plpgsql
security definer
set search_path = app_private, public, pg_temp
as $$
declare
  v_member app_private.family_members%rowtype;
  v_gift app_private.gifts%rowtype;
  v_clean_name text;
  v_clean_note text;
  v_clean_store_url text;
  v_is_picked boolean;
begin
  v_member := app_private.require_current_member();

  select g.*
  into v_gift
  from app_private.gifts g
  where g.id = update_gift.gift_id
    and g.family_id = v_member.family_id
  for update;

  if not found or v_gift.owner_shadow_removed then
    raise exception 'GIFT_NOT_FOUND: Gift was not found.' using errcode = 'P0002';
  end if;

  if v_gift.owner_member_id <> v_member.id then
    raise exception 'NOT_GIFT_OWNER: You can only edit gifts on your own wishlist.' using errcode = '42501';
  end if;

  select f.clean_name, f.clean_note, f.clean_store_url
  into v_clean_name, v_clean_note, v_clean_store_url
  from app_private.normalize_gift_fields(update_gift.name, update_gift.note, update_gift.store_url) f;

  v_is_picked := exists (
    select 1
    from app_private.gift_picks gp
    where gp.gift_id = v_gift.id
  );

  if v_is_picked then
    update app_private.gifts g
    set owner_shadow_edited = true,
        owner_shadow_name = v_clean_name,
        owner_shadow_note = v_clean_note,
        owner_shadow_store_url = v_clean_store_url,
        owner_shadow_removed = false,
        updated_at = now()
    where g.id = v_gift.id
    returning * into v_gift;
  else
    update app_private.gifts g
    set name = v_clean_name,
        note = v_clean_note,
        store_url = v_clean_store_url,
        owner_shadow_edited = false,
        owner_shadow_name = null,
        owner_shadow_note = null,
        owner_shadow_store_url = null,
        owner_shadow_removed = false,
        updated_at = now()
    where g.id = v_gift.id
    returning * into v_gift;
  end if;

  return jsonb_build_object(
    'gift', jsonb_build_object(
      'id', v_gift.id,
      'name', case
        when v_gift.owner_shadow_edited then coalesce(v_gift.owner_shadow_name, v_gift.name)
        else v_gift.name
      end,
      'note', case
        when v_gift.owner_shadow_edited then v_gift.owner_shadow_note
        else v_gift.note
      end,
      'store_url', case
        when v_gift.owner_shadow_edited then v_gift.owner_shadow_store_url
        else v_gift.store_url
      end,
      'created_at', v_gift.created_at,
      'updated_at', v_gift.updated_at,
      'status', 'available',
      'can_pick', false,
      'can_edit', true,
      'pick_id', null
    )
  );
end;
$$;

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

create or replace function public.pick_gift(gift_id uuid)
returns jsonb
language plpgsql
security definer
set search_path = app_private, public, pg_temp
as $$
declare
  c_max_picks_per_recipient constant integer := 3;
  v_member app_private.family_members%rowtype;
  v_recipient_id uuid;
  v_gift app_private.gifts%rowtype;
  v_existing app_private.gift_picks%rowtype;
  v_pick_count integer;
  v_first_pick_id uuid;
  v_first_gift_id uuid;
  v_new_pick_id uuid;
  v_constraint text;
begin
  v_member := app_private.require_current_member();

  select g.owner_member_id
  into v_recipient_id
  from app_private.gifts g
  where g.id = pick_gift.gift_id
    and g.family_id = v_member.family_id;

  if not found then
    raise exception 'GIFT_NOT_FOUND: Gift was not found.' using errcode = 'P0002';
  end if;

  if v_recipient_id = v_member.id then
    raise exception 'CANNOT_PICK_OWN_GIFT: You cannot pick a gift from your own wishlist.' using errcode = '42501';
  end if;

  -- Serialize concurrent picks for the same (giver, recipient) pair before locking the gift row.
  perform pg_advisory_xact_lock(
    hashtext('pick_limit:' || v_member.family_id::text || ':' || v_member.id::text || ':' || v_recipient_id::text)
  );

  select g.*
  into v_gift
  from app_private.gifts g
  where g.id = pick_gift.gift_id
    and g.family_id = v_member.family_id
  for update;

  if not found then
    raise exception 'GIFT_NOT_FOUND: Gift was not found.' using errcode = 'P0002';
  end if;

  select gp.*
  into v_existing
  from app_private.gift_picks gp
  where gp.gift_id = v_gift.id;

  if found then
    if v_existing.giver_member_id = v_member.id then
      return jsonb_build_object(
        'outcome', 'picked',
        'idempotent', true,
        'pick_id', v_existing.id,
        'gift_id', v_gift.id,
        'recipient_member_id', v_gift.owner_member_id
      );
    end if;

    return jsonb_build_object(
      'outcome', 'already_picked',
      'gift_id', v_gift.id,
      'recipient_member_id', v_gift.owner_member_id
    );
  end if;

  if v_gift.owner_shadow_removed then
    raise exception 'GIFT_NOT_FOUND: Gift was not found.' using errcode = 'P0002';
  end if;

  select
    count(*)::int,
    (array_agg(gp.id order by gp.picked_at asc, gp.id asc))[1],
    (array_agg(gp.gift_id order by gp.picked_at asc, gp.id asc))[1]
  into v_pick_count, v_first_pick_id, v_first_gift_id
  from app_private.gift_picks gp
  where gp.family_id = v_member.family_id
    and gp.giver_member_id = v_member.id
    and gp.recipient_member_id = v_gift.owner_member_id;

  if v_pick_count >= c_max_picks_per_recipient then
    return jsonb_build_object(
      'outcome', 'recipient_limit',
      'gift_id', v_gift.id,
      'recipient_member_id', v_gift.owner_member_id,
      'existing_pick_id', v_first_pick_id,
      'existing_gift_id', v_first_gift_id,
      'max_picks_per_recipient', c_max_picks_per_recipient
    );
  end if;

  begin
    insert into app_private.gift_picks (family_id, gift_id, giver_member_id, recipient_member_id)
    values (v_member.family_id, v_gift.id, v_member.id, v_gift.owner_member_id)
    returning id into v_new_pick_id;
  exception
    when unique_violation then
      get stacked diagnostics v_constraint = constraint_name;
      if v_constraint = 'gift_picks_one_active_per_gift' then
        select gp.*
        into v_existing
        from app_private.gift_picks gp
        where gp.gift_id = v_gift.id;

        if found and v_existing.giver_member_id = v_member.id then
          return jsonb_build_object(
            'outcome', 'picked',
            'idempotent', true,
            'pick_id', v_existing.id,
            'gift_id', v_gift.id,
            'recipient_member_id', v_gift.owner_member_id
          );
        end if;

        return jsonb_build_object(
          'outcome', 'already_picked',
          'gift_id', v_gift.id,
          'recipient_member_id', v_gift.owner_member_id
        );
      else
        raise;
      end if;
  end;

  return jsonb_build_object(
    'outcome', 'picked',
    'idempotent', false,
    'pick_id', v_new_pick_id,
    'gift_id', v_gift.id,
    'recipient_member_id', v_gift.owner_member_id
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

revoke all on function public.get_family() from public, anon;
revoke all on function public.get_wishlist(uuid) from public, anon;
revoke all on function public.update_gift(uuid, text, text, text) from public, anon;
revoke all on function public.remove_gift(uuid) from public, anon;
revoke all on function public.pick_gift(uuid) from public, anon;
revoke all on function public.undo_pick(uuid) from public, anon;

grant execute on function public.get_family() to authenticated;
grant execute on function public.get_wishlist(uuid) to authenticated;
grant execute on function public.update_gift(uuid, text, text, text) to authenticated;
grant execute on function public.remove_gift(uuid) to authenticated;
grant execute on function public.pick_gift(uuid) to authenticated;
grant execute on function public.undo_pick(uuid) to authenticated;
