-- 🎙️ Weekly Reading: học sinh ghi âm đọc to cả bài và gửi cho giáo viên.
-- Chạy MỘT LẦN trong Supabase → SQL Editor → New query → dán toàn bộ file → Run.
-- Bản ghi lưu trong bảng docs, col = 'rrec' (giáo viên đọc được nhờ quyền giáo viên sẵn có; học sinh chỉ thao tác qua các hàm dưới đây).

create or replace function public.student_rrec_save(p_code text, p_id text, p_reading text, p_src text, p_dur int) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return false; end if;
  if p_id !~ '^[A-Za-z0-9_-]{1,64}$' then return false; end if;
  if not exists (select 1 from public.docs where col = 'weekly' and id = p_reading and data->>'kind' = 'reading') then return false; end if;
  if length(p_src) > 5000000 or left(p_src, 40) !~ '^data:audio/(webm|mp4|ogg|mpeg|aac|x-m4a|wav)[;,]' then return false; end if;
  if (select count(*) from public.docs where col = 'rrec' and data->>'studentId' = sid) >= 300 then return false; end if;
  insert into public.docs(col, id, data, updated_at)
  values ('rrec', p_id, jsonb_build_object('studentId', sid, 'readingId', p_reading, 'src', p_src, 'dur', greatest(0, least(coalesce(p_dur, 0), 3600)),
          'createdAt', to_char(now() at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')), now())
  on conflict (col, id) do nothing;
  return true;
end $$;

create or replace function public.student_rrec_list(p_code text, p_reading text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then return null; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id', id, 'src', data->>'src', 'dur', data->'dur', 'createdAt', data->>'createdAt') order by data->>'createdAt')
    from public.docs where col = 'rrec' and data->>'readingId' = p_reading and data->>'studentId' = sid), '[]'::jsonb);
end $$;

create or replace function public.student_rrec_delete(p_code text, p_id text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then return false; end if;
  delete from public.docs where col = 'rrec' and id = p_id and data->>'studentId' = sid;
  return found;
end $$;

grant execute on function public.student_rrec_save(text, text, text, text, int) to anon, authenticated;
grant execute on function public.student_rrec_list(text, text) to anon, authenticated;
grant execute on function public.student_rrec_delete(text, text) to anon, authenticated;
