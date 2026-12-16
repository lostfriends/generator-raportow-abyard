-- ===========================================================================
-- Rola „handlowiec” (Handlowiec B2C, Dział handlowy B2C)
--   – Narada: podgląd + wpisy „Zaawansowanie / stan” tylko w inwestycjach B2C
--     (poprawia/usuwa własne do zamknięcia narady); bez kart, pilnych, ustaleń,
--   – Wpływy od kontrahentów: tylko podgląd,
--   – raporty: tylko odczyt (narada pokazuje z nich zaawansowanie i opóźnienia),
--     bez zapisu i bez udostępnień.
-- Nowe konto i tak dostaje rolę „oczekuje” (trigger uzytkownicy_nowe_oczekuje);
-- rolę nadaje admin w panelu.
-- ===========================================================================
do $$ declare c text; begin
  for c in select conname from pg_constraint where conrelid='public.uzytkownicy'::regclass and contype='c' and pg_get_constraintdef(oid) ~ 'rola' loop
    execute format('alter table public.uzytkownicy drop constraint %I', c);
  end loop;
end $$;
alter table public.uzytkownicy add constraint uzytkownicy_rola_check
  check (rola in ('admin','pm','ksiegowosc','handlowiec','oczekuje')) not valid;

create or replace function public.jest_handlowcem()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.uzytkownicy where id = auth.uid() and rola = 'handlowiec');
$$;
revoke execute on function public.jest_handlowcem() from public, anon;
grant execute on function public.jest_handlowcem() to authenticated;

create or replace function public.ma_uprawnienia()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.uzytkownicy
                 where id = auth.uid() and rola in ('admin', 'pm', 'ksiegowosc', 'handlowiec'));
$$;
create or replace function public.moze_naradzac()
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.uzytkownicy where id = auth.uid() and rola in ('admin', 'pm', 'handlowiec'));
$$;

drop policy if exists handl_raporty_ins on public.raporty;
create policy handl_raporty_ins on public.raporty as restrictive for insert to authenticated with check (not public.jest_handlowcem());
drop policy if exists handl_raporty_upd on public.raporty;
create policy handl_raporty_upd on public.raporty as restrictive for update to authenticated using (not public.jest_handlowcem()) with check (not public.jest_handlowcem());
drop policy if exists handl_raporty_del on public.raporty;
create policy handl_raporty_del on public.raporty as restrictive for delete to authenticated using (not public.jest_handlowcem());
drop policy if exists handl_brak_udostepnien on public.udostepnienia;
create policy handl_brak_udostepnien on public.udostepnienia as restrictive for all to authenticated
  using (not public.jest_handlowcem()) with check (not public.jest_handlowcem());

-- Inwestycja B2C = karta narady z segmentem 'B2C'.
create or replace function public.jest_b2c(pid uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.narada_karty where projekt_id = pid and segment = 'B2C');
$$;
revoke execute on function public.jest_b2c(uuid) from public, anon;
grant execute on function public.jest_b2c(uuid) to authenticated;

drop policy if exists nw_insert on public.narada_wpisy;
create policy nw_insert on public.narada_wpisy for insert to authenticated
  with check (public.jest_adminem() or (public.moze_naradzac() and (public.jest_pm_projektu(projekt_id) or (public.jest_handlowcem() and public.jest_b2c(projekt_id)))));
drop policy if exists nw_update on public.narada_wpisy;
create policy nw_update on public.narada_wpisy for update to authenticated
  using (public.jest_adminem() or (autor = auth.uid() and (public.jest_pm_projektu(projekt_id) or (public.jest_handlowcem() and public.jest_b2c(projekt_id))) and utworzono > public.narada_ostatnie_zamkniecie()))
  with check (public.jest_adminem() or (autor = auth.uid() and (public.jest_pm_projektu(projekt_id) or (public.jest_handlowcem() and public.jest_b2c(projekt_id)))));
drop policy if exists nw_delete on public.narada_wpisy;
create policy nw_delete on public.narada_wpisy for delete to authenticated
  using (public.jest_adminem() or (autor = auth.uid() and (public.jest_pm_projektu(projekt_id) or (public.jest_handlowcem() and public.jest_b2c(projekt_id))) and utworzono > public.narada_ostatnie_zamkniecie()));
