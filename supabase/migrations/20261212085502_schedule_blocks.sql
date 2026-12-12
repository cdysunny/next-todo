alter table public.schedule_terms add column blocks jsonb
  check (blocks is null or (jsonb_typeof(blocks) = 'array'
    and jsonb_array_length(blocks) between 1 and 30 and octet_length(blocks::text) <= 2048));

-- Keep three-argument callers working; an old client replacing a term clears stale blocks.
drop function public.replace_schedule(text,date,jsonb);
create function public.replace_schedule(p_term text, p_monday date, p_courses jsonb, p_blocks jsonb default null) returns void
language plpgsql security definer set search_path = '' as $$
declare owner_id uuid := auth.uid();
begin
  if owner_id is null or jsonb_typeof(p_courses) is distinct from 'array' or jsonb_array_length(p_courses) > 1000 then
    raise exception 'Invalid schedule';
  end if;
  insert into public.schedule_terms(user_id, term, monday, blocks) values(owner_id, p_term, p_monday, p_blocks)
  on conflict (user_id, term) do update set monday = excluded.monday, blocks = excluded.blocks;
  delete from public.schedule_classes where user_id = owner_id and term = p_term;
  insert into public.schedule_classes(user_id, term, week, day, periods, title, teacher, place, starts_at)
    select distinct owner_id, p_term, c.week, c.day, c.periods, c.title, c.teacher, c.place,
      ((p_monday + ((c.week - 1) * 7 + c.day - 1)) + c.time) at time zone 'Asia/Shanghai'
    from jsonb_to_recordset(p_courses) as c(week int, day int, periods text, title text, teacher text, place text, time time);
end;
$$;
revoke all on function public.replace_schedule(text,date,jsonb,jsonb) from public, anon, authenticated;
grant execute on function public.replace_schedule(text,date,jsonb,jsonb) to authenticated;
