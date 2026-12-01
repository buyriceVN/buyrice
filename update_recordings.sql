-- 🎙️ Học sinh ghi âm bài nói ngay trên web và nộp kèm bài tập.
-- Chạy MỘT LẦN trong Supabase → SQL Editor → New query → dán toàn bộ file → Run.
-- Bản ghi lưu trong bảng docs, col = 'srec' (giáo viên đọc được nhờ quyền giáo viên sẵn có; học sinh chỉ thao tác qua các hàm dưới đây).

create or replace function public.student_rec_save(p_code text, p_id text, p_task text, p_src text, p_dur int) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text; n int;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return false; end if;
  if p_id !~ '^[A-Za-z0-9_-]{1,64}$' then return false; end if;
  if not exists (select 1 from public.docs where col = 'tasks' and id = p_task and data->>'studentId' = sid) then return false; end if;
  if length(p_src) > 4000000 or left(p_src, 40) !~ '^data:audio/(webm|mp4|ogg|mpeg|aac|x-m4a|wav)[;,]' then return false; end if;
  if (select count(*) from public.docs where col = 'srec' and data->>'studentId' = sid) >= 400 then return false; end if;
  insert into public.docs(col, id, data, updated_at)
  values ('srec', p_id, jsonb_build_object('studentId', sid, 'taskId', p_task, 'src', p_src, 'dur', greatest(0, least(coalesce(p_dur, 0), 3600)),
          'createdAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), now())
  on conflict (col, id) do nothing;
  select count(*) into n from public.docs where col = 'srec' and data->>'taskId' = p_task and data->>'studentId' = sid;
  insert into public.docs(col, id, data, updated_at)
  values ('subs', p_task, jsonb_build_object('text', '', 'score', null, 'source', 'student', 'recs', n,
          'submittedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), now())
  on conflict (col, id) do update set data = public.docs.data || jsonb_build_object('recs', n,
          'submittedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), updated_at = now();
  return true;
end $$;

create or replace function public.student_rec_list(p_code text, p_task text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'src', data->>'src', 'dur', data->'dur', 'createdAt', data->>'createdAt') order by data->>'createdAt')
    from public.docs where col = 'srec' and data->>'taskId' = p_task and data->>'studentId' = sid), '[]'::jsonb);
end $$;

-- Học sinh xoá bản ghi của mình (khi bài chưa được chấm)
create or replace function public.student_rec_delete(p_code text, p_id text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text; tk text; n int;
begin
  sid := public._student_id(p_code);
  if sid is null then return false; end if;
  select data->>'taskId' into tk from public.docs where col = 'srec' and id = p_id and data->>'studentId' = sid;
  if tk is null then return false; end if;
  if exists (select 1 from public.docs where col = 'tasks' and id = tk and coalesce(data->>'reviewedAt', '') <> '') then return false; end if;
  delete from public.docs where col = 'srec' and id = p_id and data->>'studentId' = sid;
  select count(*) into n from public.docs where col = 'srec' and data->>'taskId' = tk and data->>'studentId' = sid;
  update public.docs set data = data || jsonb_build_object('recs', n), updated_at = now() where col = 'subs' and id = tk;
  return true;
end $$;

grant execute on function public.student_rec_save(text, text, text, text, int) to anon, authenticated;
grant execute on function public.student_rec_list(text, text) to anon, authenticated;
grant execute on function public.student_rec_delete(text, text) to anon, authenticated;

-- Nộp bài chữ không làm mất số bản ghi âm đã gửi
create or replace function public.student_submit(p_code text, p_task text, p_text text, p_score int) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return false; end if;
  if not exists (select 1 from public.docs where col = 'tasks' and id = p_task and data->>'studentId' = sid) then return false; end if;
  if length(coalesce(p_text, '')) > 50000 then return false; end if;
  insert into public.docs(col, id, data, updated_at)
  values ('subs', p_task, jsonb_build_object('text', coalesce(p_text, ''), 'score', p_score,
          'submittedAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"'), 'source', 'student'), now())
  on conflict (col, id) do update set data = excluded.data || jsonb_strip_nulls(jsonb_build_object('recs', public.docs.data->'recs')), updated_at = now();
  return true;
end $$;
