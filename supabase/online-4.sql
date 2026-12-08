-- Shufflevale Online, part 4 (run once, whole, after online-3.sql): players in a room can tell one another, live, what
-- they're doing (dragging, pointing, reacting), and who's there. None of it's kept.

drop policy if exists "online players hear their room" on realtime.messages;
create policy "online players hear their room" on realtime.messages for select to authenticated
  using (public.online_in_room(substr((select realtime.topic()), 8)) and extension in ('broadcast', 'presence'));

drop policy if exists "online players speak in their room" on realtime.messages;
create policy "online players speak in their room" on realtime.messages for insert to authenticated
  with check (public.online_in_room(substr((select realtime.topic()), 8)) and extension in ('broadcast', 'presence'));
