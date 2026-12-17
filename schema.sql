-- Sổ Lộ Trình Học Sinh – Supabase schema (chạy một lần trong SQL Editor)
create table if not exists public.docs (
  col text not null,
  id text not null,
  data jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now(),
  primary key (col, id)
);
create index if not exists docs_student_idx on public.docs ((data->>'studentId'));
create table if not exists public.teachers (
  uid uuid primary key references auth.users(id) on delete cascade,
  created_at timestamptz not null default now()
);
alter table public.docs enable row level security;
alter table public.teachers enable row level security;

create or replace function public.is_teacher() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.teachers where uid = auth.uid());
$$;

drop policy if exists "teacher full access" on public.docs;
create policy "teacher full access" on public.docs for all to authenticated
  using (public.is_teacher()) with check (public.is_teacher());
drop policy if exists "teacher reads self" on public.teachers;
create policy "teacher reads self" on public.teachers for select to authenticated using (uid = auth.uid());

-- Tài khoản đăng nhập đầu tiên gọi hàm này sẽ thành giáo viên; sau đó không ai khác nhận được quyền.
create or replace function public.claim_teacher() returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return false; end if;
  if exists (select 1 from public.teachers where uid = auth.uid()) then return true; end if;
  if exists (select 1 from public.teachers) then return false; end if;
  insert into public.teachers(uid) values (auth.uid());
  return true;
end $$;

-- ===== Học sinh: chỉ truy cập qua mã, thông qua các hàm dưới đây =====
create or replace function public._student_id(p_code text) returns text
language sql stable security definer set search_path = public as $$
  select id from public.docs
  where col = 'students' and upper(data->>'code') = upper(trim(coalesce(p_code, '')))
    and coalesce((data->>'archived')::boolean, false) = false
  limit 1;
$$;

create or replace function public._lesson_visible(d jsonb, sid text) returns boolean
language sql immutable as $$
  select case when jsonb_typeof(d->'studentIds') = 'array' and jsonb_array_length(d->'studentIds') > 0
              then (d->'studentIds') ? sid else true end
$$;

create or replace function public.student_bundle(p_code text) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return null; end if;
  return jsonb_build_object(
    'students', (select jsonb_object_agg(id, data - 'note') from public.docs where col = 'students' and id = sid),
    'tasks',    coalesce((select jsonb_object_agg(id, data) from public.docs where col = 'tasks' and data->>'studentId' = sid), '{}'::jsonb),
    'sessions', coalesce((select jsonb_object_agg(id, data - 'note') from public.docs where col = 'sessions' and data->>'studentId' = sid), '{}'::jsonb),
    'notes',    coalesce((select jsonb_object_agg(id, data) from public.docs where col = 'notes' and data->>'studentId' = sid), '{}'::jsonb),
    'subs',     coalesce((select jsonb_object_agg(s.id, s.data) from public.docs s
                  join public.docs t on t.col = 'tasks' and t.id = s.id and t.data->>'studentId' = sid
                  where s.col = 'subs'), '{}'::jsonb),
    'weekly',   coalesce((select jsonb_object_agg(id, data) from public.docs
                  where col = 'weekly' and data->>'weekStart' <= to_char((now() at time zone 'Asia/Bangkok')::date, 'YYYY-MM-DD')), '{}'::jsonb),
    'lessons',  coalesce((select jsonb_object_agg(id, (data - 'pages') || jsonb_build_object('pageCount', case when jsonb_typeof(data->'pages') = 'array' then jsonb_array_length(data->'pages') else 0 end))
                  from public.docs where col = 'lessons' and public._lesson_visible(data, sid)), '{}'::jsonb),
    'wordsets', coalesce((select jsonb_object_agg(id, data) from public.docs where col = 'wordsets'), '{}'::jsonb),
    'rpgsounds', coalesce((select jsonb_object_agg(id, data) from public.docs where col = 'rpgsounds'), '{}'::jsonb)
  );
end $$;

create or replace function public.student_lesson(p_code text, p_id text, p_since timestamptz default null) returns jsonb
language plpgsql volatile security definer set search_path = public as $$
declare sid text; r record;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return null; end if;
  select data, updated_at into r from public.docs where col = 'lessons' and id = p_id and public._lesson_visible(data, sid);
  if not found then return null; end if;
  if p_since is not null and r.updated_at <= p_since then return jsonb_build_object('u', r.updated_at); end if;
  return jsonb_build_object('u', r.updated_at, 'data', r.data);
end $$;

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
  on conflict (col, id) do update set data = excluded.data, updated_at = now();
  return true;
end $$;

create or replace function public.student_note_save(p_code text, p_id text, p_data jsonb) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text; existing jsonb;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return false; end if;
  if p_id !~ '^[A-Za-z0-9_-]{1,64}$' or length(p_data::text) > 100000 then return false; end if;
  select data into existing from public.docs where col = 'notes' and id = p_id;
  if existing is not null and existing->>'studentId' is distinct from sid then return false; end if;
  insert into public.docs(col, id, data, updated_at)
  values ('notes', p_id, jsonb_strip_nulls(jsonb_build_object(
      'studentId', sid,
      'date', p_data->>'date', 'title', coalesce(p_data->>'title', ''), 'body', coalesce(p_data->>'body', ''),
      'skill', coalesce(p_data->>'skill', ''), 'by', coalesce(existing->>'by', 'student'),
      'lessonId', p_data->>'lessonId',
      'images', case when jsonb_typeof(p_data->'images') = 'array' then p_data->'images' end,
      'createdAt', coalesce(existing->>'createdAt', p_data->>'createdAt'), 'updatedAt', p_data->>'updatedAt')), now())
  on conflict (col, id) do update set data = excluded.data, updated_at = now();
  return true;
end $$;

create or replace function public.student_note_delete(p_code text, p_id text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then return false; end if;
  delete from public.docs where col = 'notes' and id = p_id and data->>'studentId' = sid;
  delete from public.docs where col = 'nimg' and data->>'noteId' = p_id and data->>'studentId' = sid;
  return true;
end $$;

create or replace function public.student_image_save(p_code text, p_id text, p_note text, p_src text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text; owner text;
begin
  sid := public._student_id(p_code);
  if sid is null then perform pg_sleep(0.6); return false; end if;
  if p_id !~ '^[A-Za-z0-9_-]{1,64}$' or p_note !~ '^[A-Za-z0-9_-]{1,64}$' then return false; end if;
  if length(p_src) > 1500000 or left(p_src, 40) !~ '^data:image/(jpeg|png|webp);base64,' then return false; end if;
  select data->>'studentId' into owner from public.docs where col = 'nimg' and id = p_id;
  if owner is not null and owner <> sid then return false; end if;
  if owner is null and (select count(*) from public.docs where col = 'nimg' and data->>'studentId' = sid) >= 600 then return false; end if;
  insert into public.docs(col, id, data, updated_at)
  values ('nimg', p_id, jsonb_build_object('studentId', sid, 'noteId', p_note, 'src', p_src, 'createdAt', now()), now())
  on conflict (col, id) do update set data = excluded.data, updated_at = now();
  return true;
end $$;

create or replace function public.student_image_get(p_code text, p_ids text[]) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then return null; end if;
  return coalesce((select jsonb_object_agg(id, data->>'src') from public.docs
    where col = 'nimg' and id = any(p_ids[1:40]) and data->>'studentId' = sid), '{}'::jsonb);
end $$;

create or replace function public.student_image_delete(p_code text, p_id text) returns boolean
language plpgsql volatile security definer set search_path = public as $$
declare sid text;
begin
  sid := public._student_id(p_code);
  if sid is null then return false; end if;
  delete from public.docs where col = 'nimg' and id = p_id and data->>'studentId' = sid;
  return true;
end $$;

revoke all on function public._student_id(text) from public, anon, authenticated;
revoke all on function public.is_teacher() from public, anon;
grant execute on function public.is_teacher() to authenticated;
grant execute on function public.claim_teacher() to authenticated;
grant execute on function public.student_bundle(text) to anon, authenticated;
grant execute on function public.student_lesson(text, text, timestamptz) to anon, authenticated;
grant execute on function public.student_submit(text, text, text, int) to anon, authenticated;
grant execute on function public.student_note_save(text, text, jsonb) to anon, authenticated;
grant execute on function public.student_note_delete(text, text) to anon, authenticated;
grant execute on function public.student_image_save(text, text, text, text) to anon, authenticated;
grant execute on function public.student_image_get(text, text[]) to anon, authenticated;
grant execute on function public.student_image_delete(text, text) to anon, authenticated;

-- Realtime cho trang giáo viên
do $$ begin
  alter publication supabase_realtime add table public.docs;
exception when duplicate_object then null; end $$;

-- File nghe / video (public đọc, chỉ giáo viên tải lên)
insert into storage.buckets (id, name, public, file_size_limit)
values ('media', 'media', true, 52428800)
on conflict (id) do nothing;
drop policy if exists "teacher uploads media" on storage.objects;
create policy "teacher uploads media" on storage.objects for insert to authenticated
  with check (bucket_id = 'media' and public.is_teacher());
drop policy if exists "teacher updates media" on storage.objects;
create policy "teacher updates media" on storage.objects for update to authenticated
  using (bucket_id = 'media' and public.is_teacher());
drop policy if exists "teacher deletes media" on storage.objects;
create policy "teacher deletes media" on storage.objects for delete to authenticated
  using (bucket_id = 'media' and public.is_teacher());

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
