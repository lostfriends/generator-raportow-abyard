-- ============================================================================
--  POWIADOMIENIA PUSH (PWA) — „wpłynęła płatność”
--  Uruchom całość w Supabase: SQL Editor -> New query -> wklej -> Run.
--  Skrypt jest idempotentny.
--
--  Przepływ:
--   1. Użytkownik (PM / admin) w aplikacji klika „🔔 Powiadomienia” — przeglądarka
--      tworzy subskrypcję Web Push, aplikacja zapisuje ją w `push_subskrypcje`.
--   2. Księgowość ustawia transzę na „Zapłacono: TAK” (wplywy_pozycje.status_zaplaty).
--   3. Trigger `wplywy_push_zaplata` woła (pg_net, asynchronicznie) Edge Function
--      `powiadomienia-push` z samym id transzy.
--   4. Funkcja (service_role) sprawdza w bazie, że transza naprawdę jest zapłacona
--      i nie było już o niej powiadomienia (`push_wyslane`), ustala odbiorców
--      (PM kontraktu: wplywy_kontrakty.pm_id + przypisania inwestycji, oraz admini;
--      bez osoby, która oznaczyła zapłatę) i wysyła push na ich urządzenia.
--
--  Klucze VAPID generuje sama funkcja przy pierwszym wywołaniu i trzyma w
--  `push_klucze` (RLS bez polityk = dostęp tylko service_role). Aplikacja pobiera
--  wyłącznie klucz publiczny (GET ?klucz=1).
--
--  Import danych (SQL Editor / skrypty, auth.uid() = null) nie wysyła powiadomień.
-- ============================================================================

create extension if not exists pg_net;

create table if not exists public.push_subskrypcje (
  id          uuid primary key default gen_random_uuid(),
  uzytkownik  uuid not null default auth.uid() references public.uzytkownicy(id) on delete cascade,
  endpoint    text not null unique,
  p256dh      text not null,
  auth        text not null,
  urzadzenie  text,
  utworzono   timestamptz not null default now()
);
create index if not exists push_subskrypcje_uzytkownik_idx on public.push_subskrypcje (uzytkownik);
alter table public.push_subskrypcje enable row level security;

-- Każdy widzi i zmienia tylko swoje subskrypcje.
drop policy if exists push_sub_select on public.push_subskrypcje;
create policy push_sub_select on public.push_subskrypcje for select to authenticated using (uzytkownik = auth.uid());
drop policy if exists push_sub_insert on public.push_subskrypcje;
create policy push_sub_insert on public.push_subskrypcje for insert to authenticated with check (uzytkownik = auth.uid());
drop policy if exists push_sub_update on public.push_subskrypcje;
create policy push_sub_update on public.push_subskrypcje for update to authenticated using (uzytkownik = auth.uid()) with check (uzytkownik = auth.uid());
drop policy if exists push_sub_delete on public.push_subskrypcje;
create policy push_sub_delete on public.push_subskrypcje for delete to authenticated using (uzytkownik = auth.uid());

-- Ten sam endpoint (np. po przelogowaniu na innym koncie w tej samej przeglądarce)
-- przejmuje zalogowany użytkownik — zwykły upsert blokowałaby RLS.
create or replace function public.push_zapisz_subskrypcje(p_endpoint text, p_p256dh text, p_auth text, p_urzadzenie text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then raise exception 'Brak sesji' using errcode = '42501'; end if;
  insert into public.push_subskrypcje (uzytkownik, endpoint, p256dh, auth, urzadzenie)
  values (auth.uid(), p_endpoint, p_p256dh, p_auth, p_urzadzenie)
  on conflict (endpoint) do update
    set uzytkownik = auth.uid(), p256dh = excluded.p256dh, auth = excluded.auth,
        urzadzenie = excluded.urzadzenie, utworzono = now();
end $$;
revoke all on function public.push_zapisz_subskrypcje(text, text, text, text) from public, anon;
grant execute on function public.push_zapisz_subskrypcje(text, text, text, text) to authenticated;

-- Klucze VAPID (jeden wiersz). Brak polityk = tylko service_role.
create table if not exists public.push_klucze (
  id          integer primary key default 1 check (id = 1),
  publiczny   text not null,
  prywatny    text not null,
  utworzono   timestamptz not null default now()
);
alter table public.push_klucze enable row level security;

-- O których transzach już powiadomiono (jedno powiadomienie na transzę).
create table if not exists public.push_wyslane (
  pozycja_id  uuid primary key references public.wplywy_pozycje(id) on delete cascade,
  wyslano     timestamptz not null default now(),
  odbiorcy    integer,
  urzadzenia  integer
);
alter table public.push_wyslane enable row level security;

-- Trigger: zmiana na „Zapłacono: TAK” zrobiona w aplikacji -> wywołanie funkcji.
create or replace function public.wplywy_push_zaplata()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null then return null; end if;              -- import / SQL Editor
  if new.status_zaplaty <> 'TAK' then return null; end if;
  if tg_op = 'UPDATE' and old.status_zaplaty = 'TAK' then return null; end if;
  begin
    perform net.http_post(
      url     := 'https://fkhdahzreannrunlsphr.supabase.co/functions/v1/powiadomienia-push',
      body    := jsonb_build_object('pozycja_id', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  exception when others then
    raise warning 'push: %', sqlerrm;   -- powiadomienie nigdy nie blokuje zapisu zapłaty
  end;
  return null;
end $$;

drop trigger if exists wplywy_push_zaplata on public.wplywy_pozycje;
create trigger wplywy_push_zaplata after insert or update of status_zaplaty on public.wplywy_pozycje
  for each row execute function public.wplywy_push_zaplata();
revoke all on function public.wplywy_push_zaplata() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- Nowe konto (rejestracja → profil „oczekuje”) → powiadomienie do adminów.
-- push_nowe_konta: jedno powiadomienie na konto (rezerwacja w Edge Function).
-- ---------------------------------------------------------------------------
create table if not exists public.push_nowe_konta (
  uzytkownik  uuid primary key references public.uzytkownicy(id) on delete cascade,
  wyslano     timestamptz not null default now(),
  odbiorcy    integer,
  urzadzenia  integer
);
alter table public.push_nowe_konta enable row level security;

create or replace function public.uzytkownicy_push_nowe_konto()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rola <> 'oczekuje' then return null; end if;
  begin
    perform net.http_post(
      url     := 'https://fkhdahzreannrunlsphr.supabase.co/functions/v1/powiadomienia-push',
      body    := jsonb_build_object('nowe_konto', new.id),
      headers := '{"Content-Type": "application/json"}'::jsonb
    );
  exception when others then
    raise warning 'push nowe konto: %', sqlerrm;   -- powiadomienie nigdy nie blokuje rejestracji
  end;
  return null;
end $$;
drop trigger if exists uzytkownicy_push_nowe_konto on public.uzytkownicy;
create trigger uzytkownicy_push_nowe_konto after insert on public.uzytkownicy
  for each row execute function public.uzytkownicy_push_nowe_konto();
revoke all on function public.uzytkownicy_push_nowe_konto() from public, anon, authenticated;
