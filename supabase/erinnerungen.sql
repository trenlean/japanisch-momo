-- Momo Japanisch: tägliche Lern-Erinnerungen per Push.
-- Einmal im Supabase SQL Editor ausführen. Die Platzhalter unten (PROJEKT_URL, ANON_KEY) sind schon ausgefüllt.

create extension if not exists pg_cron;
create extension if not exists pg_net;

create table if not exists public.momo_subs(
  endpoint    text primary key,
  p256dh      text not null,
  auth        text not null,
  remind_min  int  not null default 1140 check (remind_min between 360 and 1425), -- Minuten nach Mitternacht (06:00–23:45)
  tz          text not null default 'Europe/Berlin',
  learned_day date,          -- letzter Tag, an dem gelernt wurde (App-Tag, beginnt 4 Uhr)
  due         int  not null default 0,
  streak      int  not null default 0,
  sent_day    date,
  updated_at  timestamptz not null default now()
);
alter table public.momo_subs enable row level security;
revoke all on public.momo_subs from anon, authenticated;

-- Gerät anmelden oder Uhrzeit ändern
create or replace function public.momo_save(p_endpoint text, p_p256dh text, p_auth text, p_min int, p_tz text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if p_endpoint !~ '^https://' or length(p_endpoint) > 1000 or length(p_p256dh) > 200 or length(p_auth) > 100 then
    raise exception 'ungültig';
  end if;
  if not exists (select 1 from pg_timezone_names where name = p_tz) then p_tz := 'Europe/Berlin'; end if;
  insert into momo_subs(endpoint, p256dh, auth, remind_min, tz)
  values (p_endpoint, p_p256dh, p_auth, greatest(360, least(1425, p_min)), p_tz)
  on conflict (endpoint) do update set p256dh = excluded.p256dh, auth = excluded.auth,
    remind_min = excluded.remind_min, tz = excluded.tz, updated_at = now();
end $$;

-- Lernstand melden (damit keine Erinnerung kommt, wenn heute schon gelernt wurde)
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

-- Für die Sende-Funktion: holt alle fälligen Erinnerungen und markiert sie als verschickt
create or replace function public.momo_claim()
returns setof public.momo_subs language sql security definer set search_path = public as $$
  update momo_subs s set sent_day = x.d
  from (
    select endpoint, ((now() at time zone tz) - interval '4 hours')::date as d,
           (now() at time zone tz) as lt, remind_min
    from momo_subs
  ) x
  where s.endpoint = x.endpoint
    and extract(hour from x.lt) * 60 + extract(minute from x.lt) >= x.remind_min
    and x.lt::date = x.d                                  -- nicht nach Mitternacht nachholen
    and (s.sent_day is null or s.sent_day < x.d)
    and (s.learned_day is null or s.learned_day < x.d)
  returning s.*;
$$;

revoke all on function public.momo_save(text,text,text,int,text), public.momo_state(text,date,int,int),
  public.momo_drop(text), public.momo_claim() from public, anon, authenticated;
grant execute on function public.momo_save(text,text,text,int,text), public.momo_state(text,date,int,int),
  public.momo_drop(text) to anon, authenticated;
grant execute on function public.momo_claim() to service_role;

-- Alle 15 Minuten nachsehen, wer erinnert werden muss
select cron.unschedule('momo-remind') where exists (select 1 from cron.job where jobname = 'momo-remind');
select cron.schedule('momo-remind', '*/15 * * * *', $$
  select net.http_post(
    url := 'https://klexxrnvaglqywzblyna.supabase.co/functions/v1/momo-remind',
    headers := '{"Content-Type":"application/json","apikey":"sb_publishable_BtJWWYyWVOsswrgyqX0J0w_pj771FJy"}'::jsonb,
    body := '{}'::jsonb)
$$);
