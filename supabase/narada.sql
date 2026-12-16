-- ============================================================================
--  NARADA — notatka z cotygodniowej narady Działu Realizacji (zamiast pliku
--  „NOTATKA ABYARD PREF.docx” na SharePoint).
--  Uruchom całość w Supabase: SQL Editor -> New query -> wklej -> Run.
--  Skrypt jest idempotentny (można go puszczać wielokrotnie).
--
--  Wymaga wcześniejszego `wplywy.sql` (funkcje jest_adminem(), ma_uprawnienia()).
--
--  Model:
--   1. narada_karty    — karta inwestycji na naradę (jedna na projekt): segment
--                        B2C/B2B, opis, inwestor, kontrakt, kontrakt MAB/Abyard,
--                        opiekun klienta, stan, kontraktowanie, uwagi.
--                        Nazwa, PM, terminy, % zaawansowania i wpływy NIE są tu
--                        przechowywane — aplikacja bierze je z generatora
--                        (projekty, przypisania, raporty, wplywy_*).
--   2. narada_wpisy    — datowane wpisy „Zaawansowanie / stan” dopisywane przez
--                        PM przed naradą (dziennik; nowe od ostatniej narady są
--                        w notatce pogrubione).
--   3. narady          — nagłówek narady: numer/rok, data, uczestnicy, do
--                        wiadomości, akwizycja. Zamknięcie narady zapisuje
--                        migawkę notatki (jsonb), z której zawsze da się odtworzyć PDF.
--   4. narada_historia — audyt każdej zmiany kart i wpisów (trigger).
--
--  Uprawnienia:
--   - admin  — wszystko (także nagłówek narady, segment i kolejność kart),
--   - pm     — czyta całość; edytuje karty inwestycji, do których jest przypisany
--              (tabela `przypisania`), dodaje do nich wpisy; własne wpisy poprawia
--              i usuwa do zamknięcia narady, w której się pojawiły,
--   - ksiegowosc / oczekuje — brak dostępu.
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 1. Funkcje pomocnicze (SECURITY DEFINER — czytają tabele mimo ich RLS)
-- ----------------------------------------------------------------------------
create or replace function public.moze_naradzac()
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.uzytkownicy where id = auth.uid() and rola in ('admin', 'pm'));
$$;

create or replace function public.jest_pm_projektu(pid uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.przypisania p where p.projekt_id = pid and p.uzytkownik = auth.uid());
$$;

-- ----------------------------------------------------------------------------
-- 2. Tabele
-- ----------------------------------------------------------------------------
create table if not exists public.narada_karty (
  projekt_id      uuid primary key references public.projekty(id) on delete cascade,
  segment         text check (segment in ('B2C', 'B2B', 'POMIN')),  -- null = nieprzydzielona
  kolejnosc       integer,
  opis            text,
  inwestor        text,
  kontrakt        text,      -- np. „Podpisano umowę na Plus – 15.07.2026”
  kontrakt_mab    text,      -- „Kontrakt MAB/Abyard”
  opiekun         text,      -- opiekun klienta (Dział Handlowy)
  stan            text,      -- krótko: „W trakcie realizacji”, „W trakcie przygotowania”
  terminy         text,      -- uwagi PM do terminów (przesunięcia i ich powody); same daty bierzemy z raportów
  kontraktowanie  text,
  uwagi           text,
  utworzono       timestamptz not null default now(),
  zaktualizowano  timestamptz not null default now(),
  zaktualizowal   uuid
);

create table if not exists public.narada_wpisy (
  id              uuid primary key default gen_random_uuid(),
  projekt_id      uuid not null references public.projekty(id) on delete cascade,
  lp              bigint generated always as identity,   -- kolejność dopisania
  data            date,                                   -- data zdarzenia (może być pusta w imporcie)
  tresc           text not null check (length(trim(tresc)) > 0),
  autor           uuid,
  utworzono       timestamptz not null default now(),
  zaktualizowano  timestamptz not null default now(),
  zaktualizowal   uuid
);
create index if not exists narada_wpisy_projekt_idx on public.narada_wpisy (projekt_id, lp);

create table if not exists public.narady (
  id              uuid primary key default gen_random_uuid(),
  rok             integer not null,
  numer           integer not null,
  data            date not null,
  uczestnicy      text,
  do_wiadomosci   text,
  akwizycja       text,
  zamknieta       boolean not null default false,
  zamknieto       timestamptz,
  migawka         jsonb,          -- pełna treść notatki w chwili zamknięcia
  utworzono       timestamptz not null default now(),
  zaktualizowano  timestamptz not null default now(),
  zaktualizowal   uuid,
  unique (rok, numer)
);
-- Najwyżej jedna otwarta narada naraz.
create unique index if not exists narady_jedna_otwarta on public.narady ((true)) where not zamknieta;

create table if not exists public.narada_historia (
  id         bigint generated always as identity primary key,
  tabela     text not null,
  rekord_id  text not null,
  projekt_id uuid,
  operacja   text not null,
  kto        uuid,
  kiedy      timestamptz not null default now(),
  stare      jsonb,
  nowe       jsonb
);
create index if not exists narada_historia_projekt_idx on public.narada_historia (projekt_id, kiedy desc);

-- Chwila zamknięcia ostatniej narady: granica „nowe od ostatniej narady”
-- i koniec okna poprawek wpisów PM.
create or replace function public.narada_ostatnie_zamkniecie()
returns timestamptz language sql security definer set search_path = public stable as $$
  select coalesce(max(zamknieto), '-infinity'::timestamptz) from public.narady where zamknieta;
$$;

-- ----------------------------------------------------------------------------
-- 3. Triggery: znacznik zmiany, strażnicy kolumn, audyt
-- ----------------------------------------------------------------------------
create or replace function public.narada_znacznik()
returns trigger language plpgsql as $$
begin
  new.zaktualizowano := now();
  new.zaktualizowal  := auth.uid();
  return new;
end $$;

drop trigger if exists narada_karty_znacznik on public.narada_karty;
create trigger narada_karty_znacznik before insert or update on public.narada_karty
  for each row execute function public.narada_znacznik();
drop trigger if exists narada_wpisy_znacznik on public.narada_wpisy;
create trigger narada_wpisy_znacznik before insert or update on public.narada_wpisy
  for each row execute function public.narada_znacznik();
drop trigger if exists narady_znacznik on public.narady;
create trigger narady_znacznik before insert or update on public.narady
  for each row execute function public.narada_znacznik();

-- Karta: segment i kolejność ustala admin (PM ich nie zmienia).
create or replace function public.narada_karty_straznik()
returns trigger language plpgsql as $$
begin
  if auth.uid() is null or public.jest_adminem() then return new; end if;
  if tg_op = 'INSERT' then
    new.segment := null; new.kolejnosc := null;
  elsif new.segment is distinct from old.segment or new.kolejnosc is distinct from old.kolejnosc then
    raise exception 'Segment i kolejność na naradzie ustala administrator' using errcode = '42501';
  end if;
  return new;
end $$;
drop trigger if exists narada_karty_straznik on public.narada_karty;
create trigger narada_karty_straznik before insert or update on public.narada_karty
  for each row execute function public.narada_karty_straznik();

-- Wpis: autor = zalogowany; nie przenosi się wpisu do innej inwestycji ani nie zmienia autora.
create or replace function public.narada_wpisy_straznik()
returns trigger language plpgsql as $$
begin
  if auth.uid() is null then return new; end if;   -- SQL Editor / import
  if tg_op = 'INSERT' then
    new.autor := auth.uid();
    new.utworzono := now();
  else
    if new.projekt_id is distinct from old.projekt_id then
      raise exception 'Nie można przenieść wpisu do innej inwestycji' using errcode = '42501';
    end if;
    new.autor := old.autor;
    new.utworzono := old.utworzono;
  end if;
  return new;
end $$;
drop trigger if exists narada_wpisy_straznik on public.narada_wpisy;
create trigger narada_wpisy_straznik before insert or update on public.narada_wpisy
  for each row execute function public.narada_wpisy_straznik();

-- Audyt (SECURITY DEFINER — użytkownicy nie mają prawa zapisu do historii).
create or replace function public.narada_audyt()
returns trigger language plpgsql security definer set search_path = public as $$
declare r jsonb := to_jsonb(coalesce(new, old));
begin
  insert into public.narada_historia (tabela, rekord_id, projekt_id, operacja, kto, stare, nowe)
  values (
    tg_table_name,
    coalesce(r->>'id', r->>'projekt_id'),
    (r->>'projekt_id')::uuid,
    tg_op,
    auth.uid(),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end $$;
drop trigger if exists narada_karty_audyt on public.narada_karty;
create trigger narada_karty_audyt after insert or update or delete on public.narada_karty
  for each row execute function public.narada_audyt();
drop trigger if exists narada_wpisy_audyt on public.narada_wpisy;
create trigger narada_wpisy_audyt after insert or update or delete on public.narada_wpisy
  for each row execute function public.narada_audyt();

-- ----------------------------------------------------------------------------
-- 4. RLS
-- ----------------------------------------------------------------------------
alter table public.narada_karty    enable row level security;
alter table public.narada_wpisy    enable row level security;
alter table public.narady          enable row level security;
alter table public.narada_historia enable row level security;

-- Karty: odczyt admin/PM; zapis admin albo PM przypisany do inwestycji.
drop policy if exists nk_select on public.narada_karty;
create policy nk_select on public.narada_karty for select to authenticated using (public.moze_naradzac());
drop policy if exists nk_insert on public.narada_karty;
create policy nk_insert on public.narada_karty for insert to authenticated
  with check (public.jest_adminem() or (public.moze_naradzac() and public.jest_pm_projektu(projekt_id)));
drop policy if exists nk_update on public.narada_karty;
create policy nk_update on public.narada_karty for update to authenticated
  using (public.jest_adminem() or (public.moze_naradzac() and public.jest_pm_projektu(projekt_id)))
  with check (public.jest_adminem() or (public.moze_naradzac() and public.jest_pm_projektu(projekt_id)));
drop policy if exists nk_delete on public.narada_karty;
create policy nk_delete on public.narada_karty for delete to authenticated using (public.jest_adminem());

-- Wpisy: dodaje admin albo PM inwestycji; PM poprawia/usuwa TYLKO własne wpisy
-- dodane po zamknięciu ostatniej narady (wcześniejsze są już w rozesłanej notatce).
drop policy if exists nw_select on public.narada_wpisy;
create policy nw_select on public.narada_wpisy for select to authenticated using (public.moze_naradzac());
drop policy if exists nw_insert on public.narada_wpisy;
create policy nw_insert on public.narada_wpisy for insert to authenticated
  with check (public.jest_adminem() or (public.moze_naradzac() and public.jest_pm_projektu(projekt_id)));
drop policy if exists nw_update on public.narada_wpisy;
create policy nw_update on public.narada_wpisy for update to authenticated
  using (public.jest_adminem()
         or (autor = auth.uid() and public.jest_pm_projektu(projekt_id)
             and utworzono > public.narada_ostatnie_zamkniecie()))
  with check (public.jest_adminem()
         or (autor = auth.uid() and public.jest_pm_projektu(projekt_id)));
drop policy if exists nw_delete on public.narada_wpisy;
create policy nw_delete on public.narada_wpisy for delete to authenticated
  using (public.jest_adminem()
         or (autor = auth.uid() and public.jest_pm_projektu(projekt_id)
             and utworzono > public.narada_ostatnie_zamkniecie()));

-- Narady (nagłówek, zamknięcie): odczyt admin/PM, zapis admin.
drop policy if exists nn_select on public.narady;
create policy nn_select on public.narady for select to authenticated using (public.moze_naradzac());
drop policy if exists nn_zapis on public.narady;
create policy nn_zapis on public.narady for all to authenticated
  using (public.jest_adminem()) with check (public.jest_adminem());

-- Historia: odczyt admin/PM (kto i kiedy co zmienił), zapis tylko trigger.
drop policy if exists nh_select on public.narada_historia;
create policy nh_select on public.narada_historia for select to authenticated using (public.moze_naradzac());

-- Kolumny dodane po pierwszej wersji skryptu (idempotentnie).
alter table public.narada_karty add column if not exists terminy text;

-- Stały search_path dla funkcji wyzwalaczy (linter Supabase 0011).
alter function public.narada_znacznik() set search_path = public;
alter function public.narada_karty_straznik() set search_path = public;
alter function public.narada_wpisy_straznik() set search_path = public;

-- Pilne do zapłaty – warunkuje dalszą realizację prac (PM, karta inwestycji).
alter table public.narada_karty add column if not exists pilne_zaplata text;

-- ----------------------------------------------------------------------------
-- 5. Ustalenia w trakcie narady (pod „Pilne do zapłaty”)
--    Wpis: kto ustalił co, z kim i do kiedy. Na kolejnej naradzie rozliczany:
--    „Wykonano” (archiwum) albo „Nie wykonano” (+ opcjonalnie przyczyna / nowe
--    ustalenia; zostaje aktywne do rozliczenia na kolejnej naradzie).
--    Treść poprawia admin zawsze, autor do zamknięcia narady. Rozlicza admin,
--    PM inwestycji albo autor. Każda zmiana w narada_historia.
-- ----------------------------------------------------------------------------
create table if not exists public.narada_ustalenia (
  id              uuid primary key default gen_random_uuid(),
  projekt_id      uuid not null references public.projekty(id) on delete cascade,
  tresc           text not null check (length(trim(tresc)) > 0),
  autor           uuid,
  status          text not null default 'otwarte' check (status in ('otwarte', 'wykonane', 'niewykonane')),
  przyczyna       text,          -- przy „nie wykonano”: przyczyna / nowe ustalenia (opcjonalnie)
  rozliczono      timestamptz,
  rozliczyl       uuid,
  utworzono       timestamptz not null default now(),
  zaktualizowano  timestamptz not null default now(),
  zaktualizowal   uuid
);
create index if not exists narada_ustalenia_projekt_idx on public.narada_ustalenia (projekt_id, utworzono);

drop trigger if exists narada_ustalenia_znacznik on public.narada_ustalenia;
create trigger narada_ustalenia_znacznik before insert or update on public.narada_ustalenia
  for each row execute function public.narada_znacznik();

create or replace function public.narada_ustalenia_straznik()
returns trigger language plpgsql set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    if auth.uid() is not null then new.autor := auth.uid(); end if;
    new.utworzono := now();
    new.status := 'otwarte'; new.przyczyna := null; new.rozliczono := null; new.rozliczyl := null;
    return new;
  end if;
  if new.projekt_id is distinct from old.projekt_id then
    raise exception 'Nie można przenieść ustalenia do innej inwestycji' using errcode = '42501';
  end if;
  new.autor := old.autor;
  new.utworzono := old.utworzono;
  if auth.uid() is null or public.jest_adminem() then null;
  elsif new.tresc is distinct from old.tresc
        and not (old.autor = auth.uid() and old.utworzono > public.narada_ostatnie_zamkniecie()) then
    raise exception 'Treść ustalenia poprawia autor do zamknięcia narady albo administrator' using errcode = '42501';
  end if;
  if new.status is distinct from old.status or new.przyczyna is distinct from old.przyczyna then
    -- Rozlicza admin; PM inwestycji tylko własne ustalenia (ustalenia admina — tylko admin).
    if auth.uid() is not null and not public.jest_adminem()
       and not (old.autor = auth.uid() and public.jest_pm_projektu(old.projekt_id)) then
      raise exception 'Ustalenie rozlicza administrator albo PM inwestycji, który je wpisał' using errcode = '42501';
    end if;
    if new.status = 'otwarte' then
      new.przyczyna := null; new.rozliczono := null; new.rozliczyl := null;
    else
      new.rozliczono := now(); new.rozliczyl := auth.uid();
    end if;
  end if;
  return new;
end $$;
drop trigger if exists narada_ustalenia_straznik on public.narada_ustalenia;
create trigger narada_ustalenia_straznik before insert or update on public.narada_ustalenia
  for each row execute function public.narada_ustalenia_straznik();

drop trigger if exists narada_ustalenia_audyt on public.narada_ustalenia;
create trigger narada_ustalenia_audyt after insert or update or delete on public.narada_ustalenia
  for each row execute function public.narada_audyt();

alter table public.narada_ustalenia enable row level security;
drop policy if exists nu_select on public.narada_ustalenia;
create policy nu_select on public.narada_ustalenia for select to authenticated using (public.moze_naradzac());
drop policy if exists nu_insert on public.narada_ustalenia;
create policy nu_insert on public.narada_ustalenia for insert to authenticated
  with check (public.jest_adminem() or (public.moze_naradzac() and public.jest_pm_projektu(projekt_id)));
drop policy if exists nu_update on public.narada_ustalenia;
create policy nu_update on public.narada_ustalenia for update to authenticated
  using (public.jest_adminem() or (public.moze_naradzac() and (public.jest_pm_projektu(projekt_id) or autor = auth.uid())))
  with check (public.jest_adminem() or (public.moze_naradzac() and (public.jest_pm_projektu(projekt_id) or autor = auth.uid())));
drop policy if exists nu_delete on public.narada_ustalenia;
create policy nu_delete on public.narada_ustalenia for delete to authenticated
  using (public.jest_adminem() or (autor = auth.uid() and utworzono > public.narada_ostatnie_zamkniecie()));
revoke all on function public.narada_ustalenia_straznik() from public, anon, authenticated;

-- ---------------------------------------------------------------------------
-- 6. Lista obecności (admin, otwarta narada). obecni = zaznaczeni (null =
--    obecność niesprawdzona); dopisani = osoby dopisane tylko do tej narady
--    (nie przechodzą na kolejną — ta kopiuje wyłącznie `uczestnicy`).
-- ---------------------------------------------------------------------------
alter table public.narady add column if not exists obecni text[];
alter table public.narady add column if not exists dopisani text[] not null default '{}';

-- ---------------------------------------------------------------------------
-- 7. Odświeżanie na żywo (Supabase Realtime) — zakładka Narada nasłuchuje zmian
--    w tych tabelach (RLS obowiązuje także dla zdarzeń).
-- ---------------------------------------------------------------------------
do $$
declare t text;
begin
  if not exists (select 1 from pg_publication where pubname = 'supabase_realtime') then
    create publication supabase_realtime;
  end if;
  foreach t in array array['narady','narada_karty','narada_wpisy','narada_ustalenia','wplywy_kontrakty','wplywy_pozycje'] loop
    if not exists (select 1 from pg_publication_tables where pubname='supabase_realtime' and schemaname='public' and tablename=t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
