-- 📅 Lịch học: học sinh tự đăng ký buổi học theo tuần (giờ Việt Nam, UTC+7)
-- Chạy MỘT LẦN trong Supabase → SQL Editor → New query → dán toàn bộ file này → Run.
--
-- Dữ liệu nằm trong bảng docs, col = 'sched':
--   id 'config'          cài đặt: giờ bắt đầu/kết thúc, độ dài buổi, ngày dạy, số buổi tối đa/tuần, giờ chốt tối Chủ nhật, lịch bận cố định
--   id 'x_YYYY-MM-DD'    lịch bận riêng của một tuần (ngày thứ Hai đầu tuần), chỉ giáo viên sửa
--   id 'w_YYYY-MM-DD'    các buổi học sinh đã đăng ký trong tuần đó (chỉ ghi qua các hàm dưới đây để không ghi đè lẫn nhau)

create or replace function public._sched_cfg() returns jsonb
language sql stable security definer set search_path = public as $$
  select jsonb_build_object('start', '08:00', 'end', '22:00', 'len', 60, 'days', jsonb_build_array(1, 2, 3, 4, 5, 6, 7),
                            'perWeek', 2, 'deadlineHour', 21, 'busy', '{}'::jsonb, 'showNames', false)
         || coalesce((select data from public.docs where col = 'sched' and id = 'config'), '{}'::jsonb);
$$;

-- Tuần đang mở đăng ký: tuần sau; sau giờ chốt tối Chủ nhật thì chuyển sang tuần sau nữa.
create or replace function public._sched_open_week() returns date
language plpgsql stable security definer set search_path = public as $$
declare
  cfg jsonb := public._sched_cfg();
  n timestamp := now() at time zone 'Asia/Ho_Chi_Minh';
  m date;
begin
  m := n::date + (8 - extract(isodow from n::date)::int);
  if n >= (m - 1)::timestamp + make_interval(hours => coalesce((cfg->>'deadlineHour')::int, 21)) then m := m + 7; end if;
  return m;
end $$;

-- Học sinh xem lịch: tuần này, tuần sau và tuần đang mở. Buổi của bạn khác chỉ hiện “đã có người” (trừ khi giáo viên bật hiện tên).
create or replace function public.student_sched(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  sid text; cfg jsonb; ow date; cw date; wk date; wid text; wd jsonb; ov jsonb; shown jsonb; e record; names boolean;
  weeks jsonb := '{}'::jsonb; n timestamp := now() at time zone 'Asia/Ho_Chi_Minh';
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return null; end if;
  cfg := public._sched_cfg(); names := coalesce((cfg->>'showNames')::boolean, false);
  ow := public._sched_open_week();
  cw := n::date - (extract(isodow from n::date)::int - 1);
  foreach wk in array array[cw, cw + 7, cw + 14] loop
    if wk > ow then continue; end if;
    wid := to_char(wk, 'YYYY-MM-DD');
    select data into wd from public.docs where col = 'sched' and id = 'w_' || wid;
    select data->'busy' into ov from public.docs where col = 'sched' and id = 'x_' || wid;
    shown := '{}'::jsonb;
    for e in select key, value from jsonb_each(coalesce(wd->'book', '{}'::jsonb)) loop
      if e.value->>'sid' = sid then shown := shown || jsonb_build_object(e.key, jsonb_build_object('me', true, 'name', e.value->>'name'));
      else shown := shown || jsonb_build_object(e.key, case when names then jsonb_build_object('taken', true, 'name', e.value->>'name') else jsonb_build_object('taken', true) end);
      end if;
    end loop;
    weeks := weeks || jsonb_build_object(wid, jsonb_build_object('book', shown, 'busy', coalesce(ov, '{}'::jsonb)));
  end loop;
  return jsonb_build_object('now', to_char(n, 'YYYY-MM-DD"T"HH24:MI:SS'), 'open', to_char(ow, 'YYYY-MM-DD'),
                            'config', cfg - 'showNames', 'weeks', weeks, 'me', sid);
end $$;

-- Học sinh chọn (p_on = true) hoặc bỏ chọn (p_on = false) một buổi. p_slot dạng 'YYYY-MM-DD HH:MM' (giờ Việt Nam).
create or replace function public.student_book(p_code text, p_slot text, p_on boolean) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare
  sid text; cfg jsonb; ow date; d date; t text; dow int; tm int; st int; en int; ln int; wk date; wid text;
  wd jsonb; cur jsonb; cnt int; lim int; ov text; sname text;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return jsonb_build_object('ok', false, 'msg', 'Mã học sinh không đúng.'); end if;
  if p_slot is null or p_slot !~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$' then return jsonb_build_object('ok', false, 'msg', 'Giờ học không hợp lệ.'); end if;
  cfg := public._sched_cfg(); ow := public._sched_open_week();
  d := substr(p_slot, 1, 10)::date; t := substr(p_slot, 12, 5); dow := extract(isodow from d)::int;
  wk := d - (dow - 1);
  if wk <> ow then
    return jsonb_build_object('ok', false, 'msg', 'Đã quá hạn đăng ký cho tuần này. Em đang đăng ký được cho tuần bắt đầu ' || to_char(ow, 'DD/MM') || '.', 'sched', public.student_sched(p_code));
  end if;
  if p_on then
    if not ((cfg->'days') @> to_jsonb(dow)) then return jsonb_build_object('ok', false, 'msg', 'Ngày này không có lịch học.', 'sched', public.student_sched(p_code)); end if;
    tm := split_part(t, ':', 1)::int * 60 + split_part(t, ':', 2)::int;
    st := split_part(cfg->>'start', ':', 1)::int * 60 + split_part(cfg->>'start', ':', 2)::int;
    en := split_part(cfg->>'end', ':', 1)::int * 60 + split_part(cfg->>'end', ':', 2)::int;
    ln := greatest(15, coalesce((cfg->>'len')::int, 60));
    if tm < st or tm + ln > en or (tm - st) % ln <> 0 then return jsonb_build_object('ok', false, 'msg', 'Giờ này không có trong lịch.', 'sched', public.student_sched(p_code)); end if;
    select data->'busy'->>p_slot into ov from public.docs where col = 'sched' and id = 'x_' || to_char(wk, 'YYYY-MM-DD');
    if coalesce(ov, cfg->'busy'->>(dow || '-' || t), 'false') = 'true' then
      return jsonb_build_object('ok', false, 'msg', 'Giờ này giáo viên bận, em chọn giờ khác nhé.', 'sched', public.student_sched(p_code));
    end if;
  end if;
  wid := 'w_' || to_char(wk, 'YYYY-MM-DD');
  insert into public.docs(col, id, data) values ('sched', wid, jsonb_build_object('week', to_char(wk, 'YYYY-MM-DD'), 'book', '{}'::jsonb))
    on conflict (col, id) do nothing;
  select data into wd from public.docs where col = 'sched' and id = wid for update;
  cur := wd->'book'->p_slot;
  if p_on then
    if cur is not null then
      if cur->>'sid' = sid then return jsonb_build_object('ok', true, 'sched', public.student_sched(p_code)); end if;
      return jsonb_build_object('ok', false, 'msg', 'Giờ này vừa có bạn khác đăng ký mất rồi, em chọn giờ khác nhé.', 'sched', public.student_sched(p_code));
    end if;
    select count(*) into cnt from jsonb_each(coalesce(wd->'book', '{}'::jsonb)) x where x.value->>'sid' = sid;
    lim := coalesce((cfg->>'perWeek')::int, 2);
    if cnt >= lim then
      return jsonb_build_object('ok', false, 'msg', 'Em đã chọn đủ ' || lim || ' buổi cho tuần này. Muốn đổi giờ thì bỏ chọn một buổi trước nhé.', 'sched', public.student_sched(p_code));
    end if;
    select data->>'name' into sname from public.docs where col = 'students' and id = sid;
    wd := jsonb_set(wd, '{book}', coalesce(wd->'book', '{}'::jsonb) || jsonb_build_object(p_slot, jsonb_build_object('sid', sid, 'name', coalesce(sname, ''), 'at', now())));
  else
    if cur is null then return jsonb_build_object('ok', true, 'sched', public.student_sched(p_code)); end if;
    if cur->>'sid' <> sid then return jsonb_build_object('ok', false, 'msg', 'Đây không phải buổi của em.', 'sched', public.student_sched(p_code)); end if;
    wd := jsonb_set(wd, '{book}', (wd->'book') - p_slot);
  end if;
  update public.docs set data = wd, updated_at = now() where col = 'sched' and id = wid;
  return jsonb_build_object('ok', true, 'sched', public.student_sched(p_code));
end $$;

-- Giáo viên xếp / huỷ buổi cho học sinh (không giới hạn số buổi, không cần hạn chót). p_sid rỗng = huỷ buổi.
create or replace function public.sched_admin_book(p_slot text, p_sid text) returns jsonb
language plpgsql volatile security invoker set search_path = public as $$
declare d date; wk date; wid text; wd jsonb; sname text;
begin
  if not public.is_teacher() then raise exception 'denied' using errcode = '42501'; end if;
  if p_slot is null or p_slot !~ '^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$' then raise exception 'bad slot'; end if;
  d := substr(p_slot, 1, 10)::date; wk := d - (extract(isodow from d)::int - 1); wid := 'w_' || to_char(wk, 'YYYY-MM-DD');
  insert into public.docs(col, id, data) values ('sched', wid, jsonb_build_object('week', to_char(wk, 'YYYY-MM-DD'), 'book', '{}'::jsonb))
    on conflict (col, id) do nothing;
  select data into wd from public.docs where col = 'sched' and id = wid for update;
  if coalesce(p_sid, '') = '' then
    wd := jsonb_set(wd, '{book}', coalesce(wd->'book', '{}'::jsonb) - p_slot);
  else
    select data->>'name' into sname from public.docs where col = 'students' and id = p_sid;
    wd := jsonb_set(wd, '{book}', coalesce(wd->'book', '{}'::jsonb) || jsonb_build_object(p_slot, jsonb_build_object('sid', p_sid, 'name', coalesce(sname, ''), 'at', now(), 'by', 'teacher')));
  end if;
  update public.docs set data = wd, updated_at = now() where col = 'sched' and id = wid;
  return wd;
end $$;

grant execute on function public.student_sched(text) to anon, authenticated;
grant execute on function public.student_book(text, text, boolean) to anon, authenticated;
grant execute on function public.sched_admin_book(text, text) to authenticated;
