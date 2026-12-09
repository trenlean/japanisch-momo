-- Momo Japanisch: automatische Lern-Erinnerungen per Push, über den Tag verteilt (wie bei Duolingo).
-- Im Supabase SQL Editor ausführen. Kann gefahrlos mehrmals ausgeführt werden (auch über eine ältere Version).

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.momo_subs(
  endpoint    text primary key,
  p256dh      text not null,
  auth        text not null,
  tz          text not null default 'Europe/Berlin',
  learned_day date,          -- letzter Tag mit Lernen (App-Tag, beginnt 4 Uhr)
  due         int  not null default 0,
  streak      int  not null default 0,
  sent_day    date,
  updated_at  timestamptz not null default now()
);
alter table public.momo_subs add column if not exists mode   int not null default 4;  -- 4 = bis zu 4× am Tag, 1 = einmal abends
alter table public.momo_subs add column if not exists sent_n int not null default 0;  -- heute schon verschickte Erinnerungen
alter table public.momo_subs drop column if exists remind_min;
alter table public.momo_subs enable row level security;
revoke all on public.momo_subs from anon, authenticated;

drop function if exists public.momo_save(text,text,text,int,text);
drop function if exists public.momo_claim();

-- Gerät anmelden oder Häufigkeit ändern
create function public.momo_save(p_endpoint text, p_p256dh text, p_auth text, p_mode int, p_tz text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'ungültig';
  end if;
  if not exists (select 1 from pg_timezone_names where name = p_tz) then p_tz := 'Europe/Berlin'; end if;
  insert into momo_subs(endpoint, p256dh, auth, mode, tz)
  values (p_endpoint, p_p256dh, p_auth, case when p_mode = 1 then 1 else 4 end, p_tz)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth,
    mode = excluded.mode, tz = excluded.tz, updated_at = now();
end $$;

-- Lernstand melden (nach dem Lernen kommt an dem Tag keine Erinnerung mehr)
create or replace function public.momo_state(p_endpoint text, p_learned date, p_due int, p_streak int)
returns void language sql security definer set search_path = public as $$
  update momo_subs set learned_day = p_learned, due = greatest(0, least(p_due, 100000)),
    streak = greatest(0, least(p_streak, 100000)), updated_at = now()
  where endpoint = p_endpoint;
$$;

-- Erinnerungen ausschalten
create or replace function public.momo_drop(p_endpoint text)
returns void language sql security definer set search_path = public as $$
  delete from momo_subs where endpoint = p_endpoint;
$$;

-- Für die Sende-Funktion: wer bekommt jetzt eine Erinnerung? Markiert sie gleich als verschickt.
-- Zeitfenster (Ortszeit, jeden Tag um bis zu 40 Minuten zufällig verschoben):
--   aktiv (zuletzt vor ≤ 2 Tagen gelernt): 9:00, 13:00, 18:00, 21:30
--   Pause 3–7 Tage: 12:30, 18:30 · länger als 7 Tage: 18:30 · Einstellung „1× am Tag“: 18:30
-- hr = aktuelle Stunde beim Empfänger (für den passenden Text), gap = Tage seit dem letzten Lernen
create function public.momo_claim()
returns table(endpoint text, p256dh text, auth text, due int, streak int, hr int, gap int)
language plpgsql security definer set search_path = public as $$
declare
  s momo_subs; lt timestamp; d date; lmin int; g int; slots int[]; n int; k int; i int;
begin
  for s in select * from momo_subs for update skip locked loop
    lt := now() at time zone s.tz;
    d := (lt - interval '4 hours')::date;
    if lt::date <> d then continue; end if;                       -- zwischen Mitternacht und 4 Uhr nichts
    if s.learned_day is not null and s.learned_day >= d then continue; end if;   -- heute schon gelernt
    lmin := extract(hour from lt)::int * 60 + extract(minute from lt)::int;
    g := coalesce(d - s.learned_day, 1);
    if s.mode = 1 or g > 7 then slots := array[1110];
    elsif g >= 3 then slots := array[750, 1110];
    else slots := array[540, 780, 1080, 1290];
    end if;
    n := case when s.sent_day = d then s.sent_n else 0 end;
    k := 0;
    for i in 1..array_length(slots, 1) loop
      if lmin >= slots[i] + abs(hashtext(s.endpoint || d::text || i::text)) % 40 then k := i; end if;
    end loop;
    if k > n then
      update momo_subs m set sent_day = d, sent_n = k where m.endpoint = s.endpoint;
      endpoint := s.endpoint; p256dh := s.p256dh; auth := s.auth; due := s.due; streak := s.streak;
      hr := extract(hour from lt)::int; gap := g;
      return next;
    end if;
  end loop;
end $$;

revoke all on function public.momo_save(text,text,text,int,text), public.momo_state(text,date,int,int),
  public.momo_drop(text), public.momo_claim() from public, anon, authenticated;
grant execute on function public.momo_save(text,text,text,int,text), public.momo_state(text,date,int,int),
  public.momo_drop(text) to anon, authenticated;
grant execute on function public.momo_claim() to service_role;

-- Alle 10 Minuten nachsehen, wer erinnert werden muss
select cron.unschedule('momo-remind') where exists (select 1 from cron.job where jobname = 'momo-remind');
select cron.schedule('momo-remind', '*/10 * * * *', $$
  select net.http_post(
    url := 'https://klexxrnvaglqywzblyna.supabase.co/functions/v1/momo-remind',
    headers := '{"Content-Type":"application/json","apikey":"sb_publishable_BtJWWYyWVOsswrgyqX0J0w_pj771FJy"}'::jsonb,
    body := '{}'::jsonb)
$$);

-- API sofort über die neuen Funktionen informieren
notify pgrst, 'reload schema';
