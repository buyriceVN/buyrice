-- Shadowing POV: học sinh đọc lại điểm luyện của mình (để xem tiến độ trên mọi thiết bị).
create or replace function public.student_pov_list(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return null; end if;
  return coalesce((select jsonb_object_agg(data->>'lessonId', data) from public.docs where col = 'povp' and data->>'studentId' = sid), '{}'::jsonb);
end $$;
grant execute on function public.student_pov_list(text) to anon, authenticated;
