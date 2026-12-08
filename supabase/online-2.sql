-- Shufflevale Online, part 2 (run once, whole, after online.sql): the last moves made in each room, to play back; and
-- the host (whoever made the room), who alone can remove players and end it.

create table public.online_moves (
  room uuid not null references public.online_rooms (id) on delete cascade,
  rev bigint not null,
  seat int not null,
  changes jsonb not null,
  primary key (room, rev)
);
alter table public.online_moves enable row level security;
revoke all on public.online_moves from anon, authenticated;

-- Players the host has removed: they can't join again.
alter table public.online_rooms add column removed uuid[] not null default '{}';

-- As before, and keeps what each item was and became (but decks, and a whole table being put online).
create or replace function public.online_push(room_id uuid, changes jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  next_rev bigint;
  change jsonb;
  was jsonb;
  my_seat int;
  moves jsonb := '[]'::jsonb;
  keep boolean;
begin
  if not public.online_in_room(room_id::text) then raise exception 'not in this room'; end if;
  if jsonb_typeof(changes) <> 'array' or octet_length(changes::text) > 4000000 then raise exception 'too big'; end if;
  -- One at a time per room.
  select rev + 1 into next_rev from public.online_rooms where id = room_id for update;
  if exists (
    select 1 from jsonb_array_elements(changes) c
    left join public.online_items i on i.room = room_id and i.key = c ->> 'key'
    where c ? 'base' and (c ->> 'base')::bigint <> coalesce(i.rev, 0)
  ) then return null; end if;
  keep := jsonb_array_length(changes) <= 200;
  for change in select * from jsonb_array_elements(changes) loop
    if keep and change ->> 'key' <> 'by' and change ->> 'key' not like 'd:%' then
      was := null;
      select i.value into was from public.online_items i where i.room = room_id and i.key = change ->> 'key';
      moves := moves || jsonb_build_array(jsonb_build_object('key', change ->> 'key', 'was', was, 'now', change -> 'value'));
    end if;
    insert into public.online_items (room, key, value, rev)
      values (room_id, change ->> 'key', coalesce(change -> 'value', 'null'::jsonb), next_rev)
      on conflict (room, key) do update set value = excluded.value, rev = excluded.rev;
  end loop;
  if (select count(*) from public.online_items where room = room_id) > 20000 then raise exception 'room is full'; end if;
  update public.online_rooms set rev = next_rev where id = room_id;
  if jsonb_array_length(moves) > 0 and octet_length(moves::text) < 500000 then
    select p.seat into my_seat from public.online_players p where p.room = room_id and p.player = auth.uid();
    insert into public.online_moves (room, rev, seat, changes) values (room_id, next_rev, my_seat, moves);
  end if;
  delete from public.online_moves m where m.room = room_id and m.rev <= next_rev - 200;
  -- Tells everyone in the room there's something new (they ask for what it is).
  perform realtime.send(jsonb_build_object('rev', next_rev), 'changed', 'online:' || room_id::text, true);
  return next_rev;
end $$;

-- The moves made in a room after a revision, oldest first.
create function public.online_history(room_id uuid, since bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.online_in_room(room_id::text) then raise exception 'not in this room'; end if;
  return coalesce(
    (select jsonb_agg(jsonb_build_object('rev', rev, 'seat', seat, 'changes', changes) order by rev)
       from public.online_moves where room = room_id and rev > since), '[]'::jsonb);
end $$;

-- As before, and whether the player's the host.
create or replace function public.online_join(room_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.online_rooms;
  my_seat int;
begin
  if me is null then raise exception 'not signed in'; end if;
  select * into r from public.online_rooms where code = upper(trim(room_code)) for update;
  if r.id is null then return null; end if;
  if me = any (r.removed) then return jsonb_build_object('removed', true); end if;
  select seat into my_seat from public.online_players where room = r.id and player = me;
  if my_seat is null then
    select min(s) into my_seat from generate_series(0, 3) s
      where not exists (select 1 from public.online_players where room = r.id and seat = s);
    if my_seat is null then return jsonb_build_object('full', true); end if;
    insert into public.online_players (room, player, seat) values (r.id, me, my_seat);
  end if;
  return jsonb_build_object('id', r.id, 'code', r.code, 'seat', my_seat, 'host', r.made_by = me);
end $$;

create function public.online_is_host(room_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.online_rooms r where r.id::text = room_id and r.made_by = (select auth.uid())
  );
$$;

-- The seats taken in a room.
create function public.online_seats(room_id uuid) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.online_in_room(room_id::text) then raise exception 'not in this room'; end if;
  return coalesce((select jsonb_agg(seat order by seat) from public.online_players where room = room_id), '[]'::jsonb);
end $$;

-- A guest leaves: their seat's free (their hand stays in it). The host doesn't leave: they end it.
create function public.online_leave(room_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if public.online_is_host(room_id::text) then raise exception 'the host ends it'; end if;
  delete from public.online_players where room = room_id and player = auth.uid();
end $$;

-- The host removes a player, for good.
create function public.online_remove(room_id uuid, gone_seat int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  gone uuid;
begin
  if not public.online_is_host(room_id::text) then raise exception 'not the host'; end if;
  select player into gone from public.online_players where room = room_id and seat = gone_seat;
  if gone is null or gone = auth.uid() then return; end if;
  delete from public.online_players where room = room_id and player = gone;
  update public.online_rooms set removed = array_append(removed, gone) where id = room_id;
end $$;

-- The host ends a room, for everyone. (Its pictures are deleted by the app first.)
create function public.online_end(room_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.online_is_host(room_id::text) then raise exception 'not the host'; end if;
  delete from public.online_rooms where id = room_id;
end $$;

revoke execute on function public.online_history(uuid, bigint), public.online_is_host(text), public.online_seats(uuid),
  public.online_leave(uuid), public.online_remove(uuid, int), public.online_end(uuid) from public, anon;
grant execute on function public.online_history(uuid, bigint), public.online_is_host(text), public.online_seats(uuid),
  public.online_leave(uuid), public.online_remove(uuid, int), public.online_end(uuid) to authenticated;

create policy "online hosts delete their room's pictures" on storage.objects for delete to authenticated
  using (bucket_id = 'online' and public.online_is_host(split_part(name, '/', 1)));
