-- Shufflevale Online, part 3 (run once, whole, after online-2.sql): a room can be closed, so nobody new can join it.

alter table public.online_rooms add column if not exists closed boolean not null default false;

-- As before, but nobody new joins a closed room (those in it already come back as they like).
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
    if r.closed then return jsonb_build_object('closed', true); end if;
    select min(s) into my_seat from generate_series(0, 3) s
      where not exists (select 1 from public.online_players where room = r.id and seat = s);
    if my_seat is null then return jsonb_build_object('full', true); end if;
    insert into public.online_players (room, player, seat) values (r.id, me, my_seat);
  end if;
  return jsonb_build_object('id', r.id, 'code', r.code, 'seat', my_seat, 'host', r.made_by = me);
end $$;

-- Closes a room to anyone new, or opens it again. (Anyone in it may ask: the app only lets the host, and those like them.)
create or replace function public.online_close(room_id uuid, shut boolean) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if not public.online_in_room(room_id::text) then raise exception 'not in this room'; end if;
  update public.online_rooms set closed = shut where id = room_id;
end $$;

revoke execute on function public.online_close(uuid, boolean) from public, anon;
grant execute on function public.online_close(uuid, boolean) to authenticated;
