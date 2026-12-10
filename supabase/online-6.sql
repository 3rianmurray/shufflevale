-- Shufflevale Online, step 6: each room keeps its last 500 moves (it was 200), for going back through them with the
-- slider. Run once in the Supabase dashboard's SQL editor, after online-5.sql. (Its permissions stay as they were.)

-- As before, but keeps 500 moves.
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
  delete from public.online_moves m where m.room = room_id and m.rev <= next_rev - 500;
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
