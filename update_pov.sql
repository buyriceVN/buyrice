-- Shadowing POV: học sinh gửi điểm luyện của từng bài để giáo viên xem (docs col 'povp').
create or replace function public.student_pov_save(p_code text, p_lesson text, p_data jsonb) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text; num jsonb := '{}'::jsonb; k text;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return false; end if;
  if p_lesson !~ '^[A-Za-z0-9_-]{1,64}$' or p_data is null or jsonb_typeof(p_data) <> 'object' or length(p_data::text) > 4000 then return false; end if;
  if not exists (select 1 from public.docs where col = 'wordsets' and id = p_lesson and data->>'kind' = 'pov') then return false; end if;
  foreach k in array array['perf','best','said','mine','tries','time'] loop
    if jsonb_typeof(p_data->k) = 'number' then num := num || jsonb_build_object(k, greatest(0, least((p_data->>k)::numeric, 1000000))); end if;
  end loop;
  insert into public.docs(col, id, data, updated_at)
  values ('povp', sid || '__' || p_lesson, num || jsonb_build_object('studentId', sid, 'lessonId', p_lesson, 'updatedAt', now()), now())
  on conflict (col, id) do update set data = excluded.data, updated_at = now();
  return true;
end $$;
grant execute on function public.student_pov_save(text, text, jsonb) to anon, authenticated;
