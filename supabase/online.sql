-- Shufflevale Online: what the test app needs on Supabase. Run once, whole, in the project's SQL Editor.
-- Anonymous sign-ins must be on too (Authentication > Sign In / Providers).
--
-- Nobody reads or writes these tables directly (row level security is on, with no policies): everything goes through
-- the functions below, which check that the player is in the room.

create table public.online_rooms (
  id uuid primary key default gen_random_uuid(),
  code text not null unique,
  rev bigint not null default 0,
  made_by uuid not null references auth.users (id) on delete cascade,
  made_at timestamptz not null default now()
);
create table public.online_players (
  room uuid not null references public.online_rooms (id) on delete cascade,
  player uuid not null references auth.users (id) on delete cascade,
  seat int not null check (seat between 0 and 3),
  primary key (room, player),
  unique (room, seat)
);
create table public.online_items (
  room uuid not null references public.online_rooms (id) on delete cascade,
  key text not null check (length(key) < 80),
  value jsonb not null,
  rev bigint not null,
  primary key (room, key)
);
create index online_items_rev on public.online_items (room, rev);

alter table public.online_rooms enable row level security;
alter table public.online_players enable row level security;
alter table public.online_items enable row level security;
revoke all on public.online_rooms, public.online_players, public.online_items from anon, authenticated;

-- Whether the player is in a room (given as text: a channel's or folder's name, which may not be a room at all).
create function public.online_in_room(room_id text) returns boolean
language sql stable security definer set search_path = '' as $$
  select exists (
    select 1 from public.online_players p where p.room::text = room_id and p.player = (select auth.uid())
  );
$$;

-- A new room: its id, code and the maker's seat. Codes leave out letters and numbers easily mistaken for one another.
create function public.online_create() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  letters constant text := 'ABCDEFGHJKMNPQRSTUVWXYZ23456789';
  new_code text;
  new_id uuid;
begin
  if me is null then raise exception 'not signed in'; end if;
  if (select count(*) from public.online_rooms where made_by = me) >= 50 then raise exception 'too many rooms'; end if;
  loop
    select string_agg(substr(letters, 1 + (get_byte(uuid_send(gen_random_uuid()), 0) % length(letters)), 1), '')
      into new_code from generate_series(1, 6);
    insert into public.online_rooms (code, made_by) values (new_code, me)
      on conflict (code) do nothing returning id into new_id;
    exit when new_id is not null;
  end loop;
  insert into public.online_players (room, player, seat) values (new_id, me, 0);
  return jsonb_build_object('id', new_id, 'code', new_code, 'seat', 0);
end $$;

-- Joins a room by its code (again, if already in it): its id, code and the player's seat; null if there's no such room.
create function public.online_join(room_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  me uuid := auth.uid();
  r public.online_rooms;
  my_seat int;
begin
  if me is null then raise exception 'not signed in'; end if;
  select * into r from public.online_rooms where code = upper(trim(room_code)) for update;
  if r.id is null then return null; end if;
  select seat into my_seat from public.online_players where room = r.id and player = me;
  if my_seat is null then
    select min(s) into my_seat from generate_series(0, 3) s
      where not exists (select 1 from public.online_players where room = r.id and seat = s);
    if my_seat is null then return jsonb_build_object('full', true); end if;
    insert into public.online_players (room, player, seat) values (r.id, me, my_seat);
  end if;
  return jsonb_build_object('id', r.id, 'code', r.code, 'seat', my_seat);
end $$;

-- Makes changes to a room's items, all or none: the new revision, or null if any was changed since its base.
create function public.online_push(room_id uuid, changes jsonb) returns bigint
language plpgsql security definer set search_path = '' as $$
declare
  next_rev bigint;
  change jsonb;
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
  for change in select * from jsonb_array_elements(changes) loop
    insert into public.online_items (room, key, value, rev)
      values (room_id, change ->> 'key', coalesce(change -> 'value', 'null'::jsonb), next_rev)
      on conflict (room, key) do update set value = excluded.value, rev = excluded.rev;
  end loop;
  if (select count(*) from public.online_items where room = room_id) > 20000 then raise exception 'room is full'; end if;
  update public.online_rooms set rev = next_rev where id = room_id;
  -- Tells everyone in the room there's something new (they ask for what it is).
  perform realtime.send(jsonb_build_object('rev', next_rev), 'changed', 'online:' || room_id::text, true);
  return next_rev;
end $$;

-- Everything changed in a room after a revision.
create function public.online_pull(room_id uuid, since bigint) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
  if not public.online_in_room(room_id::text) then raise exception 'not in this room'; end if;
  return jsonb_build_object(
    'rev', (select rev from public.online_rooms where id = room_id),
    'items', coalesce(
      (select jsonb_agg(jsonb_build_object('key', key, 'value', value, 'rev', rev))
         from public.online_items where room = room_id and rev > since), '[]'::jsonb));
end $$;

revoke execute on function public.online_in_room(text), public.online_create(), public.online_join(text),
  public.online_push(uuid, jsonb), public.online_pull(uuid, bigint) from public, anon;
grant execute on function public.online_in_room(text), public.online_create(), public.online_join(text),
  public.online_push(uuid, jsonb), public.online_pull(uuid, bigint) to authenticated;

-- Only a room's players hear its news.
create policy "online players hear their room" on realtime.messages for select to authenticated
  using (public.online_in_room(substr((select realtime.topic()), 8)) and extension = 'broadcast');

-- Pictures: in a folder per room, seen and added to by its players only.
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
  values ('online', 'online', false, 10485760, array['image/jpeg', 'image/png', 'image/webp']);
create policy "online players see their room's pictures" on storage.objects for select to authenticated
  using (bucket_id = 'online' and public.online_in_room(split_part(name, '/', 1)));
create policy "online players add their room's pictures" on storage.objects for insert to authenticated
  with check (bucket_id = 'online' and public.online_in_room(split_part(name, '/', 1)));
