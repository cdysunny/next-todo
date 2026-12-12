create schema offline;
grant usage on schema offline to authenticated;
create table offline.receipts (
  owner_id uuid references auth.users(id) on delete cascade,
  op uuid, accepted boolean not null, primary key(owner_id,op)
);
alter table offline.receipts enable row level security;
revoke all on offline.receipts from public,anon,authenticated;

create function offline.apply_task(account uuid, operation uuid, task uuid, base jsonb, patch jsonb)
returns boolean language plpgsql security definer set search_path='' as $$
declare
  uid uuid := auth.uid();
  original public.tasks;
  current_row public.tasks;
  desired public.tasks;
  ok boolean;
begin
  if uid is null or account is distinct from uid then
    raise insufficient_privilege;
  end if;
  perform pg_advisory_xact_lock(hashtextextended(uid::text,0));
  select accepted into ok from offline.receipts where owner_id=uid and op=operation;
  if found then return ok; end if;
  if base is null then
    desired := jsonb_populate_record(null::public.tasks,patch);
    insert into public.tasks(id,user_id,title,notes,is_important,due_at,completed_at)
      values(task,uid,desired.title,desired.notes,coalesce(desired.is_important,false),desired.due_at,desired.completed_at)
      on conflict do nothing;
    ok := found;
  else
    original := jsonb_populate_record(null::public.tasks,base);
    select * into current_row from public.tasks where id=task and user_id=uid for update;
    ok := found and
      (patch is not null and not (patch ? 'title') or current_row.title is not distinct from original.title) and
      (patch is not null and not (patch ? 'notes') or current_row.notes is not distinct from original.notes) and
      (patch is not null and not (patch ? 'due_at') or current_row.due_at is not distinct from original.due_at) and
      (patch is not null and not (patch ? 'completed_at') or current_row.completed_at is not distinct from original.completed_at) and
      (patch is not null and not (patch ? 'is_important') or current_row.is_important is not distinct from original.is_important);
    if ok and patch is null then
      delete from public.tasks where user_id=uid and id=task;
    elsif ok then
      desired := jsonb_populate_record(current_row,patch);
      update public.tasks set title=desired.title,notes=desired.notes,is_important=desired.is_important,
        due_at=desired.due_at,completed_at=desired.completed_at where user_id=uid and id=task;
    end if;
  end if;
  insert into offline.receipts values(uid,operation,ok);
  return ok;
end;
$$;
create function public.sync_task(account uuid, operation uuid, task uuid, base jsonb, patch jsonb)
returns boolean language sql security invoker set search_path='' as $$
  select offline.apply_task($1,$2,$3,$4,$5)
$$;
revoke all on function offline.apply_task(uuid,uuid,uuid,jsonb,jsonb), public.sync_task(uuid,uuid,uuid,jsonb,jsonb) from public,anon,authenticated;
grant execute on function offline.apply_task(uuid,uuid,uuid,jsonb,jsonb), public.sync_task(uuid,uuid,uuid,jsonb,jsonb) to authenticated;
