-- ============================================================================
--  WPŁYWY OD KONTRAHENTÓW + ROLA „KSIĘGOWOŚĆ” — instalacja / aktualizacja
--  Uruchom całość w Supabase: SQL Editor -> New query -> wklej -> Run.
--  Skrypt jest idempotentny (można go puszczać wielokrotnie).
--
--  NOMENKLATURA (nie mylić!):
--   - „Harmonogram finansowy” (dawny „cashflow” w raportach) = wartość umowy
--     rozłożona w czasie wg harmonogramu robót z raportów PM. Tu go NIE MA.
--   - „Wpływy od kontrahentów” (ten skrypt) = faktury wystawione kontrahentom
--     i faktyczne zapłaty + prognozy wpływów wpisywane przez PM.
--
--  Role (`uzytkownicy.rola`):
--   - admin       — wszystko,
--   - pm          — widzi wszystkie kontrakty; na kontraktach swoich inwestycji
--                   (tabela `przypisania`) lub gdzie jest wpisany jako PM
--                   dodaje/zmienia/usuwa WYŁĄCZNIE transze bez numeru FV
--                   i niezapłacone (prognozy: data płatności + kwota netto),
--   - ksiegowosc  — prowadzi kontrakty, faktury i wpływy; NIE MA dostępu do
--                   raportów, archiwum ani udostępnień (polityki RESTRICTIVE),
--   - oczekuje    — nowe konto po rejestracji; brak dostępu do czegokolwiek,
--                   dopóki admin nie nada roli (aplikacja pokazuje ekran
--                   „Oczekiwanie na nadanie uprawnień”).
--
--  Tabele:
--   1. wplywy_kontrakty — kontrakt (nagłówek z pliku „CASH FLOW WPŁYWY Z FV”),
--   2. wplywy_pozycje   — transza „jak w Excelu”: jedna data płatności + kwota;
--                         pusty nr FV = prognoza PM, nr FV = faktura (Księgowość),
--                         Zapłacono TAK/NIE (TAK: data płatności = data wpływu),
--   3. wplywy_historia  — audyt każdej zmiany (trigger).
-- ============================================================================

-- ----------------------------------------------------------------------------
-- 0. Role 'ksiegowosc' i 'oczekuje' — jeżeli na `uzytkownicy.rola` jest CHECK,
--    zastępujemy go nowym. NOT VALID: nie sprawdza istniejących wierszy.
-- ----------------------------------------------------------------------------
do $$
declare c record;
begin
  for c in
    select con.conname
    from pg_constraint con
    join pg_class rel on rel.oid = con.conrelid
    join pg_namespace n on n.oid = rel.relnamespace
    where n.nspname = 'public' and rel.relname = 'uzytkownicy'
      and con.contype = 'c'
      and pg_get_constraintdef(con.oid) ilike '%rola%'
  loop
    execute format('alter table public.uzytkownicy drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.uzytkownicy
  add constraint uzytkownicy_rola_chk
  check (rola in ('admin', 'pm', 'ksiegowosc', 'oczekuje')) not valid;

-- Nowe konta czekają na decyzję admina. Trigger (a nie tylko DEFAULT), bo
-- trigger rejestracji spoza repo może wpisywać rolę jawnie (np. 'pm').
-- Admin (jest_adminem) może wstawić wiersz z dowolną rolą.
alter table public.uzytkownicy alter column rola set default 'oczekuje';

create or replace function public.uzytkownicy_nowe_oczekuje()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if not public.jest_adminem() then
    new.rola := 'oczekuje';
  end if;
  return new;
end $$;

drop trigger if exists uzytkownicy_nowe_oczekuje on public.uzytkownicy;
create trigger uzytkownicy_nowe_oczekuje before insert on public.uzytkownicy
  for each row execute function public.uzytkownicy_nowe_oczekuje();

-- Zwykły użytkownik nie może sam sobie zmienić roli (np. z 'oczekuje' na 'pm').
create or replace function public.uzytkownicy_straznik_roli()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.rola is distinct from old.rola
     and auth.uid() is not null and not public.jest_adminem() then
    raise exception 'Rolę nadaje administrator' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists uzytkownicy_straznik_roli on public.uzytkownicy;
create trigger uzytkownicy_straznik_roli before update on public.uzytkownicy
  for each row execute function public.uzytkownicy_straznik_roli();

-- ----------------------------------------------------------------------------
-- 1. Funkcje ról (SECURITY DEFINER — czytają `uzytkownicy` mimo jej RLS).
-- ----------------------------------------------------------------------------
create or replace function public.jest_adminem()
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.uzytkownicy where id = auth.uid() and rola = 'admin');
$$;

create or replace function public.jest_ksiegowoscia()
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.uzytkownicy where id = auth.uid() and rola = 'ksiegowosc');
$$;

-- Konto z nadaną rolą (nie 'oczekuje').
create or replace function public.ma_uprawnienia()
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.uzytkownicy
                 where id = auth.uid() and rola in ('admin', 'pm', 'ksiegowosc'));
$$;

create or replace function public.moze_ksiegowac()
returns boolean language sql security definer set search_path = public stable as $$
  select exists (select 1 from public.uzytkownicy
                 where id = auth.uid() and rola in ('admin', 'ksiegowosc'));
$$;

-- ----------------------------------------------------------------------------
-- 2. Tabele
-- ----------------------------------------------------------------------------
create table if not exists public.wplywy_kontrakty (
  id               uuid primary key default gen_random_uuid(),
  projekt_id       uuid references public.projekty(id) on delete set null,
  nazwa            text not null,
  strona           text not null default 'ABYARD'
                   check (strona in ('ABYARD', 'MABUDO', 'URBA')),
  status           text not null default 'podpisany'
                   check (status in ('wewnetrzny', 'niepodpisany_szansa', 'podpisany', 'podpisany_pnb')),
  wartosc_netto    numeric(14,2),
  stawka_vat       numeric(5,2) not null default 8,
  data_zakonczenia date,
  sprzedawca       text,
  pm_id            uuid references public.uzytkownicy(id) on delete set null,
  rozliczony       boolean not null default false,
  uwagi            text,
  utworzono        timestamptz not null default now(),
  zaktualizowano   timestamptz not null default now(),
  zaktualizowal    uuid
);
create index if not exists wplywy_kontrakty_projekt_idx on public.wplywy_kontrakty (projekt_id);

create table if not exists public.wplywy_pozycje (
  id               uuid primary key default gen_random_uuid(),
  kontrakt_id      uuid not null references public.wplywy_kontrakty(id) on delete cascade,
  lp               integer,
  opis             text,
  -- Pusty nr_fv = prognoza PM; nr_fv / data_wystawienia / status_zaplaty — Księgowość.
  nr_fv            text,
  data_wystawienia date,
  termin_platnosci date,             -- data płatności (prognozowana albo z FV)
  netto            numeric(14,2),
  stawka_vat       numeric(5,2),
  brutto           numeric(14,2),
  status_zaplaty   text not null default 'NIE' check (status_zaplaty in ('NIE', 'TAK')),
  utworzono        timestamptz not null default now(),
  zaktualizowano   timestamptz not null default now(),
  zaktualizowal    uuid
);
create index if not exists wplywy_pozycje_kontrakt_idx on public.wplywy_pozycje (kontrakt_id);

create table if not exists public.wplywy_historia (
  id        bigint generated always as identity primary key,
  tabela    text not null,
  rekord_id uuid not null,
  operacja  text not null,
  kto       uuid,
  kiedy     timestamptz not null default now(),
  stare     jsonb,
  nowe      jsonb
);
create index if not exists wplywy_historia_rekord_idx on public.wplywy_historia (rekord_id, kiedy desc);

-- Czy bieżący użytkownik jest PM-em danego kontraktu?
create or replace function public.jest_pm_kontraktu(kid uuid)
returns boolean language sql security definer set search_path = public stable as $$
  select exists (
    select 1 from public.wplywy_kontrakty k
    where k.id = kid
      and (
        k.pm_id = auth.uid()
        or (k.projekt_id is not null and exists (
              select 1 from public.przypisania p
              where p.projekt_id = k.projekt_id and p.uzytkownik = auth.uid()))
      )
  );
$$;

-- ----------------------------------------------------------------------------
-- 3. Triggery: znacznik zmiany, strażnik kolumn, audyt
-- ----------------------------------------------------------------------------
create or replace function public.wplywy_znacznik()
returns trigger language plpgsql as $$
begin
  new.zaktualizowano := now();
  new.zaktualizowal  := auth.uid();
  return new;
end $$;

drop trigger if exists wplywy_kontrakty_znacznik on public.wplywy_kontrakty;
create trigger wplywy_kontrakty_znacznik before insert or update on public.wplywy_kontrakty
  for each row execute function public.wplywy_znacznik();

drop trigger if exists wplywy_pozycje_znacznik on public.wplywy_pozycje;
create trigger wplywy_pozycje_znacznik before insert or update on public.wplywy_pozycje
  for each row execute function public.wplywy_znacznik();

-- Strażnik: RLS nie ogranicza kolumn, więc uprawnienia PM pilnujemy tu.
-- PM: tylko transze bez FV i niezapłacone; nie wpisuje nr FV, daty wystawienia
-- ani zapłaty; brutto zawsze liczone z netto i VAT.
create or replace function public.wplywy_pozycje_straznik()
returns trigger language plpgsql as $$
declare vat numeric;
begin
  -- auth.uid() is null: SQL Editor / service_role (np. jednorazowy import).
  if auth.uid() is null or public.moze_ksiegowac() then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    if coalesce(old.nr_fv, '') <> '' or old.status_zaplaty <> 'NIE' then
      raise exception 'Pozycja ma już fakturę lub jest zapłacona — zmiany wprowadza Księgowość' using errcode = '42501';
    end if;
    if new.kontrakt_id is distinct from old.kontrakt_id then
      raise exception 'Nie można przenieść pozycji do innego kontraktu' using errcode = '42501';
    end if;
  end if;
  if coalesce(new.nr_fv, '') <> '' or new.data_wystawienia is not null or new.status_zaplaty <> 'NIE' then
    raise exception 'Numer FV, datę wystawienia i zapłatę uzupełnia Księgowość' using errcode = '42501';
  end if;
  select coalesce(new.stawka_vat, k.stawka_vat, 8) into vat from public.wplywy_kontrakty k where k.id = new.kontrakt_id;
  -- PM może wpisać brutto (netto liczy się w aplikacji z brutto) — zostaje, jeśli zgadza się
  -- z netto × (1 + VAT) co do grosza; w każdym innym przypadku brutto liczy się z netto.
  if new.netto is null then
    new.brutto := null;
  elsif new.brutto is null or abs(new.brutto - new.netto * (1 + vat / 100)) > 0.01 then
    new.brutto := round(new.netto * (1 + vat / 100), 2);
  end if;
  return new;
end $$;

drop trigger if exists wplywy_pozycje_straznik on public.wplywy_pozycje;
create trigger wplywy_pozycje_straznik before insert or update on public.wplywy_pozycje
  for each row execute function public.wplywy_pozycje_straznik();

-- Audyt (SECURITY DEFINER — użytkownicy nie mają prawa zapisu do historii).
create or replace function public.wplywy_audyt()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.wplywy_historia (tabela, rekord_id, operacja, kto, stare, nowe)
  values (
    tg_table_name,
    coalesce(new.id, old.id),
    tg_op,
    auth.uid(),
    case when tg_op in ('UPDATE', 'DELETE') then to_jsonb(old) end,
    case when tg_op in ('INSERT', 'UPDATE') then to_jsonb(new) end
  );
  return null;
end $$;

drop trigger if exists wplywy_kontrakty_audyt on public.wplywy_kontrakty;
create trigger wplywy_kontrakty_audyt after insert or update or delete on public.wplywy_kontrakty
  for each row execute function public.wplywy_audyt();

drop trigger if exists wplywy_pozycje_audyt on public.wplywy_pozycje;
create trigger wplywy_pozycje_audyt after insert or update or delete on public.wplywy_pozycje
  for each row execute function public.wplywy_audyt();

-- ----------------------------------------------------------------------------
-- 4. RLS — tabele wpływów
-- ----------------------------------------------------------------------------
alter table public.wplywy_kontrakty enable row level security;
alter table public.wplywy_pozycje   enable row level security;
alter table public.wplywy_historia  enable row level security;

-- Odczyt: każdy zalogowany (PM widzi całe zestawienie, jak dziś w Excelu).
drop policy if exists wk_select on public.wplywy_kontrakty;
create policy wk_select on public.wplywy_kontrakty for select to authenticated using (public.ma_uprawnienia());

drop policy if exists wk_zapis on public.wplywy_kontrakty;
create policy wk_zapis on public.wplywy_kontrakty for all to authenticated
  using (public.moze_ksiegowac()) with check (public.moze_ksiegowac());

drop policy if exists wp_select on public.wplywy_pozycje;
create policy wp_select on public.wplywy_pozycje for select to authenticated using (public.ma_uprawnienia());

drop policy if exists wp_insert on public.wplywy_pozycje;
create policy wp_insert on public.wplywy_pozycje for insert to authenticated
  with check (public.moze_ksiegowac() or public.jest_pm_kontraktu(kontrakt_id));

drop policy if exists wp_update on public.wplywy_pozycje;
create policy wp_update on public.wplywy_pozycje for update to authenticated
  using (public.moze_ksiegowac()
         or (public.jest_pm_kontraktu(kontrakt_id) and status_zaplaty <> 'TAK'))
  with check (public.moze_ksiegowac()
         or (public.jest_pm_kontraktu(kontrakt_id) and status_zaplaty <> 'TAK'));

drop policy if exists wp_delete on public.wplywy_pozycje;
-- Księgowość / Admin usuwa wszystko; PM swojego kontraktu — tylko prognozy
-- (bez nr FV i niezapłacone), żeby mógł poprawić błędne rozpisanie transz.
-- Brak pokrycia 100% wartości kontraktu pokazuje alert „transze < 100%”.
create policy wp_delete on public.wplywy_pozycje for delete to authenticated
  using (public.moze_ksiegowac()
         or (public.jest_pm_kontraktu(kontrakt_id)
             and status_zaplaty = 'NIE' and coalesce(nr_fv, '') = ''));

drop policy if exists wh_select on public.wplywy_historia;
create policy wh_select on public.wplywy_historia for select to authenticated
  using (public.moze_ksiegowac());

-- ----------------------------------------------------------------------------
-- 5. Księgowość odcięta od raportów — polityki RESTRICTIVE (AND z istniejącymi,
--    więc działają niezależnie od polityk spoza repo). Publiczne linki idą przez
--    `raport_po_tokenie()` (SECURITY DEFINER), więc ich to nie dotyczy.
-- ----------------------------------------------------------------------------
drop policy if exists ksieg_brak_raportow on public.raporty;
create policy ksieg_brak_raportow on public.raporty as restrictive for all to authenticated
  using (public.ma_uprawnienia() and not public.jest_ksiegowoscia())
  with check (public.ma_uprawnienia() and not public.jest_ksiegowoscia());

drop policy if exists ksieg_brak_udostepnien on public.udostepnienia;
create policy ksieg_brak_udostepnien on public.udostepnienia as restrictive for all to authenticated
  using (public.ma_uprawnienia() and not public.jest_ksiegowoscia())
  with check (public.ma_uprawnienia() and not public.jest_ksiegowoscia());

-- Projekty: Księgowość CZYTA (nazwy do powiązania kontraktu), ale nie zmienia.
drop policy if exists ksieg_projekty_ins on public.projekty;
create policy ksieg_projekty_ins on public.projekty as restrictive for insert to authenticated
  with check (not public.jest_ksiegowoscia());
drop policy if exists ksieg_projekty_upd on public.projekty;
create policy ksieg_projekty_upd on public.projekty as restrictive for update to authenticated
  using (not public.jest_ksiegowoscia()) with check (not public.jest_ksiegowoscia());
drop policy if exists ksieg_projekty_del on public.projekty;
create policy ksieg_projekty_del on public.projekty as restrictive for delete to authenticated
  using (not public.jest_ksiegowoscia());

-- Przypisania PM↔projekt: Księgowość nie zmienia.
drop policy if exists ksieg_przypisania_ins on public.przypisania;
create policy ksieg_przypisania_ins on public.przypisania as restrictive for insert to authenticated
  with check (not public.jest_ksiegowoscia());
drop policy if exists ksieg_przypisania_upd on public.przypisania;
create policy ksieg_przypisania_upd on public.przypisania as restrictive for update to authenticated
  using (not public.jest_ksiegowoscia()) with check (not public.jest_ksiegowoscia());
drop policy if exists ksieg_przypisania_del on public.przypisania;
create policy ksieg_przypisania_del on public.przypisania as restrictive for delete to authenticated
  using (not public.jest_ksiegowoscia());

-- ----------------------------------------------------------------------------
-- 6. Konta 'oczekuje' — brak wglądu w inwestycje i przypisania (własny wiersz
--    w `uzytkownicy` musi zostać czytelny: aplikacja sprawdza z niego rolę).
-- ----------------------------------------------------------------------------
drop policy if exists oczekuje_brak_projektow on public.projekty;
create policy oczekuje_brak_projektow on public.projekty as restrictive for select to authenticated
  using (public.ma_uprawnienia());

drop policy if exists oczekuje_brak_przypisan on public.przypisania;
create policy oczekuje_brak_przypisan on public.przypisania as restrictive for select to authenticated
  using (public.ma_uprawnienia());

-- ----------------------------------------------------------------------------
-- 7. Jedna nazwa w całej aplikacji: kontrakt powiązany z inwestycją nosi
--    nazwę inwestycji z generatora (bez dualizmu). Księgowość może założyć
--    kontrakt wcześniej, pod własną roboczą nazwą — po przypisaniu inwestycji
--    nazwa zmienia się automatycznie, a każda późniejsza zmiana nazwy
--    inwestycji w generatorze przechodzi na kontrakt.
--    Jedna inwestycja = jeden kontrakt.
-- ----------------------------------------------------------------------------
create unique index if not exists wplywy_kontrakty_projekt_uq
  on public.wplywy_kontrakty (projekt_id) where projekt_id is not null;

create or replace function public.wplywy_kontrakty_nazwa_z_projektu()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.projekt_id is not null then
    select p.nazwa into new.nazwa from public.projekty p where p.id = new.projekt_id;
  end if;
  return new;
end $$;
drop trigger if exists wplywy_kontrakty_nazwa on public.wplywy_kontrakty;
create trigger wplywy_kontrakty_nazwa before insert or update on public.wplywy_kontrakty
  for each row execute function public.wplywy_kontrakty_nazwa_z_projektu();

create or replace function public.projekty_nazwa_do_wplywow()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.nazwa is distinct from old.nazwa then
    update public.wplywy_kontrakty set nazwa = new.nazwa
     where projekt_id = new.id and nazwa is distinct from new.nazwa;
  end if;
  return null;
end $$;
drop trigger if exists projekty_nazwa_do_wplywow on public.projekty;
create trigger projekty_nazwa_do_wplywow after update of nazwa on public.projekty
  for each row execute function public.projekty_nazwa_do_wplywow();

-- ----------------------------------------------------------------------------
-- 8. Model „jak w Excelu” (grudzień 2026) — sprzątanie starych kolumn.
--    URUCHAMIAĆ DOPIERO PO WDROŻENIU aplikacji z nowym modułem Wpływy
--    (stara wersja UI zapisywała prognoza_data / prognoza_netto).
--    Dane prognoz zostały wcześniej przepisane do termin_platnosci / netto.
-- ----------------------------------------------------------------------------
drop trigger if exists wplywy_pozycje_a_sync on public.wplywy_pozycje;
drop function if exists public.wplywy_pozycje_sync_prognozy();
alter table public.wplywy_pozycje drop column if exists prognoza_data;
alter table public.wplywy_pozycje drop column if exists prognoza_netto;
alter table public.wplywy_pozycje drop column if exists kwota_wplywu;
alter table public.wplywy_pozycje drop column if exists data_wplywu;
update public.wplywy_pozycje set status_zaplaty = 'NIE' where status_zaplaty not in ('NIE', 'TAK');
alter table public.wplywy_pozycje drop constraint if exists wplywy_pozycje_status_zaplaty_check;
alter table public.wplywy_pozycje add constraint wplywy_pozycje_status_zaplaty_check
  check (status_zaplaty in ('NIE', 'TAK'));

-- ---------------------------------------------------------------------------
-- Ostatnie wpływy: transze oznaczone w aplikacji jako „Zapłacono: TAK”
-- w ostatnich p_dni dniach (z historii; zmiany robione SQL-em, kto = null, pomijane).
-- Zwraca tylko transze, które nadal są zapłacone — odznaczenie znika z listy.
-- SECURITY DEFINER: historia jest dostępna tylko Księgowości, a tę listę widzi każdy
-- z dostępem do modułu (PM, Admin, Księgowość) — zwracamy wyłącznie datę i osobę.
-- ---------------------------------------------------------------------------
create or replace function public.wplywy_ostatnie_wplaty(p_dni int default 14)
returns table (pozycja_id uuid, kiedy timestamptz, kto text)
language sql security definer set search_path = public stable as $$
  select distinct on (h.rekord_id) h.rekord_id, h.kiedy,
         coalesce(nullif(u.imie_nazwisko, ''), u.email, '—')
  from public.wplywy_historia h
  join public.wplywy_pozycje p on p.id = h.rekord_id and p.status_zaplaty = 'TAK'
  left join public.uzytkownicy u on u.id = h.kto
  where public.ma_uprawnienia()
    and h.tabela = 'wplywy_pozycje'
    and h.kto is not null
    and h.kiedy >= now() - make_interval(days => greatest(1, least(coalesce(p_dni, 14), 90)))
    and h.nowe->>'status_zaplaty' = 'TAK'
    and (h.operacja = 'INSERT'
         or (h.operacja = 'UPDATE' and coalesce(h.stare->>'status_zaplaty', 'NIE') <> 'TAK'))
  order by h.rekord_id, h.kiedy desc;
$$;
revoke all on function public.wplywy_ostatnie_wplaty(int) from public, anon;
grant execute on function public.wplywy_ostatnie_wplaty(int) to authenticated;

-- ---------------------------------------------------------------------------
-- Nowa inwestycja w generatorze => od razu kontrakt w module Wpływy.
-- Strona zgadywana z nazwy: _Plus/_Finish/_Start => MABUDO, „fit-out” => URBA,
-- inaczej ABYARD (Księgowość/Admin poprawia w „Edytuj kontrakt”).
-- Jeśli istnieje kontrakt pod tą samą nazwą roboczą bez powiązania – zostaje
-- podpięty, zamiast tworzyć duplikat. PM wynika z przypisań inwestycji.
-- ---------------------------------------------------------------------------
create or replace function public.wplywy_strona_z_nazwy(n text)
returns text language sql immutable as $$
  select case
    when n ~* 'fit-?out' then 'URBA'
    when n ~* '_(plus|finish|start)\s*$' then 'MABUDO'
    else 'ABYARD' end;
$$;

create or replace function public.projekty_kontrakt_do_wplywow()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from public.wplywy_kontrakty where projekt_id = new.id) then
    return null;
  end if;
  update public.wplywy_kontrakty set projekt_id = new.id
   where id = (select id from public.wplywy_kontrakty
                where projekt_id is null and lower(trim(nazwa)) = lower(trim(new.nazwa))
                order by utworzono limit 1);
  if not found then
    insert into public.wplywy_kontrakty (projekt_id, nazwa, strona, uwagi)
    values (new.id, new.nazwa, public.wplywy_strona_z_nazwy(new.nazwa),
            'Utworzony automatycznie przy dodaniu inwestycji – uzupełnij wartość netto, VAT i transze.');
  end if;
  return null;
end $$;
drop trigger if exists projekty_kontrakt_do_wplywow on public.projekty;
create trigger projekty_kontrakt_do_wplywow after insert on public.projekty
  for each row execute function public.projekty_kontrakt_do_wplywow();

-- ---------------------------------------------------------------------------
-- Klient / kontrahent kontraktu (tekst dowolny: nazwisko inwestora, dane do FV).
-- Wypełnione 11.12.2026 nazwiskami z dawnych nazw w pliku Excel.
-- ---------------------------------------------------------------------------
alter table public.wplywy_kontrakty add column if not exists klient text;

-- Sposób rozliczenia kontraktu (Księgowość / Admin): 'transze' — harmonogram płatności,
-- 'zaawansowanie' — FV co miesiąc wg zaawansowania robót (PM prognozuje tylko najbliższy
-- otwarty miesiąc, reszta wartości = „przyszłe płatności”).
alter table public.wplywy_kontrakty add column if not exists rozliczanie text not null default 'transze';
alter table public.wplywy_kontrakty drop constraint if exists wplywy_kontrakty_rozliczanie_chk;
alter table public.wplywy_kontrakty add constraint wplywy_kontrakty_rozliczanie_chk check (rozliczanie in ('transze','zaawansowanie'));
