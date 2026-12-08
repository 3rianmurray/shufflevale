-- Shufflevale Online, part 5 (run once, whole, after online-4.sql): who changed each thing, and when each move was made;
-- and telling a player it's their turn, by a notification.

create extension if not exists pg_net;

alter table public.online_moves add column if not exists at timestamptz not null default now();
alter table public.online_items add column if not exists seat int;

-- Where each player's notifications go (as Expo's push service knows their phone), if they've allowed them.
create table if not exists public.online_devices (
  player uuid primary key references auth.users (id) on delete cascade,
  token text not null unique
);
alter table public.online_devices enable row level security;
revoke all on public.online_devices from anon, authenticated;

-- This player's notifications go to this phone (and nobody else's do any more).
create or replace function public.online_device(device_token text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
begin
  if me is null then raise exception 'not signed in'; end if;
  if device_token !~ '^Expo(nent)?PushToken\[[A-Za-z0-9_-]{1,100}\]$' then raise exception 'not a device'; end if;
  delete from public.online_devices where token = device_token and player <> me;
  insert into public.online_devices (player, token) values (me, device_token)
    on conflict (player) do update set token = excluded.token;
end $$;

-- Tells the player in a seat it's their turn. (Only for online_push, below. It's sent once the move's been saved.)
create or replace function public.online_tell_turn(room_id uuid, turn_seat int) returns void
language plpgsql security definer set search_path = '' as $$
declare
  device text;
  table_name text;
begin
  if not exists (
    select 1 from public.online_items i where i.room = room_id and i.key = 'm:rules' and i.value ->> 'turns' = 'true'
  ) then return; end if;
  select d.token into device from public.online_players p join public.online_devices d on d.player = p.player
    where p.room = room_id and p.seat = turn_seat and p.player <> auth.uid();
  if device is null then return; end if;
  select left(i.value #>> '{}', 60) into table_name from public.online_items i where i.room = room_id and i.key = 'm:name';
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    headers := '{"Content-Type": "application/json"}'::jsonb,
    body := jsonb_build_object(
      'to', device, 'title', coalesce(nullif(table_name, ''), 'Shufflevale Online'), 'body', 'It’s your turn', 'sound', 'default',
      'collapseId', room_id::text, 'data', jsonb_build_object('room', room_id::text)));
end $$;

-- As before, and keeps whose each change was, and tells the next player when it's their turn.
create or replace function public.online_push(room_id uuid, changes jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  next_rev bigint;
  change jsonb;
  was jsonb;
  my_seat int;
  moves jsonb := '[]'::jsonb;
  keep boolean;
  turn_seat int;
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
  select p.seat into my_seat from public.online_players p where p.room = room_id and p.player = auth.uid();
  keep := jsonb_array_length(changes) <= 200;
  for change in select * from jsonb_array_elements(changes) loop
    was := null;
    select i.value into was from public.online_items i where i.room = room_id and i.key = change ->> 'key';
    if keep and change ->> 'key' <> 'by' and change ->> 'key' not like 'd:%' then
      moves := moves || jsonb_build_array(jsonb_build_object('key', change ->> 'key', 'was', was, 'now', change -> 'value'));
    end if;
    if change ->> 'key' = 'm:turnOf' and was is distinct from change -> 'value' and change ->> 'value' ~ '^[0-3]$' then
      turn_seat := (change ->> 'value')::int;
    end if;
    insert into public.online_items (room, key, value, rev, seat)
      values (room_id, change ->> 'key', coalesce(change -> 'value', 'null'::jsonb), next_rev, my_seat)
      on conflict (room, key) do update set value = excluded.value, rev = excluded.rev, seat = excluded.seat;
  end loop;
  if (select count(*) from public.online_items where room = room_id) > 20000 then raise exception 'room is full'; end if;
  update public.online_rooms set rev = next_rev where id = room_id;
  if jsonb_array_length(moves) > 0 and octet_length(moves::text) < 500000 then
    insert into public.online_moves (room, rev, seat, changes) values (room_id, next_rev, my_seat, moves);
  end if;
  delete from public.online_moves m where m.room = room_id and m.rev <= next_rev - 200;
  if turn_seat is not null then
    -- (A move's never lost for want of a notification.)
    begin
      perform public.online_tell_turn(room_id, turn_seat);
    exception when others then
      raise warning 'could not tell whose turn it is: %', sqlerrm;
    end;
  end if;
  -- Tells everyone in the room there's something new (they ask for what it is).
  perform realtime.send(jsonb_build_object('rev', next_rev), 'changed', 'online:' || room_id::text, true);
  return next_rev;
end $$;

-- As before, and whose each change was.
create or replace function public.online_pull(room_id uuid, since bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.online_in_room(room_id::text) then raise exception 'not in this room'; end if;
  return jsonb_build_object(
    'rev', (select rev from public.online_rooms where id = room_id),
    'items', coalesce(
      (select jsonb_agg(jsonb_build_object('key', key, 'value', value, 'rev', rev, 'seat', seat))
         from public.online_items where room = room_id and rev > since), '[]'::jsonb));
end $$;

-- As before, and when each was made (in milliseconds).
create or replace function public.online_history(room_id uuid, since bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.online_in_room(room_id::text) then raise exception 'not in this room'; end if;
  return coalesce(
    (select jsonb_agg(jsonb_build_object('rev', rev, 'seat', seat, 'changes', changes, 'at', floor(extract(epoch from at) * 1000)) order by rev)
       from public.online_moves where room = room_id and rev > since), '[]'::jsonb);
end $$;

revoke execute on function public.online_device(text), public.online_tell_turn(uuid, int) from public, anon, authenticated;
grant execute on function public.online_device(text) to authenticated;
