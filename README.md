# Generator raportów z budowy ABYARD

Aplikacja React (jeden komponent) budowana **esbuildem** do pojedynczego pliku `index.html`.
Repozytorium jest przystosowane do automatycznego budowania i publikowania przez **Netlify**:
po każdym pushu do gałęzi Netlify sam kompiluje kod i publikuje wynik.

---

## Struktura repozytorium

```
.
├── src/
│   ├── GeneratorRaportowABYARD.jsx   ← cały kod aplikacji (~3250 linii)
│   ├── supabase.js                   ← moduł bazy (klient Supabase + funkcje)
│   └── main.jsx                      ← punkt wejścia (montuje React w #root)
├── build.js                          ← skrypt budujący: esbuild → dist/index.html
├── package.json                      ← zależności + skrypt `npm run build`
├── netlify.toml                      ← konfiguracja Netlify (komenda + katalog dist/)
├── .gitignore                        ← wyklucza node_modules/ i dist/
└── README.md
```

Wynik builda **nie jest** w repozytorium — powstaje przy każdym buildzie. Build tworzy w `dist/`
**dwa** pliki: `index.html` (lekki, ~0,5 MB — cała aplikacja) oraz `pdfmake-lib.js` (~2,2 MB —
biblioteka pdfmake do eksportu PDF, ładowana **leniwie** dopiero przy pierwszym „Pobierz PDF").
Przy publikacji ręcznej trzeba wgrać **oba** pliki (Netlify publikuje cały katalog `dist/`, więc
tam dzieje się to automatycznie).

---

## Podłączenie do Netlify (jednorazowo)

1. Wrzuć całą zawartość tego katalogu do repozytorium **GitHub** (może być publiczne).
2. W panelu Netlify: **Add new site → Import an existing project → GitHub**, wybierz repozytorium.
3. Netlify sam odczyta `netlify.toml`, więc ustawienia builda powinny wypełnić się automatycznie:
   - **Build command:** `npm run build`
   - **Publish directory:** `dist`
   Jeśli pola są puste, wpisz je ręcznie jak wyżej.
4. Kliknij **Deploy**. Pierwszy build potrwa ~1 minutę. Po nim strona jest publikowana.

> Jeśli masz już istniejący projekt Netlify pod adresem
> `generator-raportow-abyard.netlify.app`, możesz podłączyć repozytorium do
> **tego samego** projektu (Site settings → Build & deploy → Link repository),
> zamiast tworzyć nowy — wtedy adres zostaje bez zmian.

---

## Codzienna praca (po podłączeniu)

1. Dostajesz zmieniony plik (najczęściej `src/GeneratorRaportowABYARD.jsx`).
2. Podmieniasz go w repozytorium GitHub — przez stronę GitHuba (otwórz plik → edytuj → wklej → commit)
   albo przez GitHub Desktop.
3. Netlify wykrywa zmianę, buduje i publikuje. **Nie musisz nic budować ręcznie.**

Jeśli build się nie powiedzie (np. literówka w kodzie), Netlify **nie publikuje** — stara wersja
zostaje na produkcji. Log błędu z Netlify pozwala szybko namierzyć i poprawić problem.

---

## Build lokalny (opcjonalnie, do sprawdzenia)

```bash
npm install
npm run build
# wynik: dist/index.html — można otworzyć w przeglądarce
```

---

## Zaplecze Supabase

Katalog `supabase/` nie bierze udziału w buildzie Netlify — trzymamy w nim skrypty SQL
(uruchamiane ręcznie w SQL Editor, wszystkie idempotentne) oraz Edge Functions:

```
supabase/
├── keep_alive.sql            ← tabela pod ping z GitHub Actions (anty-pauza projektu)
├── udostepnienia.sql         ← linki do raportów (tokeny + RLS + raport_po_tokenie)
├── edycja_raportu.sql        ← okno edycji raportu przyznawane przez admina
├── wstrzymane_inwestycje.sql ← flaga projekty.wstrzymana
├── kartoteka_sync.sql        ← raporty.zaktualizowano, sync_wydania, kartoteka_eksport()
├── asystent_ai.sql           ← analizy_portfela, ai_uzycie, reset dziennej analizy (asystent AI)
├── wplywy.sql                ← moduł Wpływy od kontrahentów, role Księgowość / oczekuje (patrz niżej)
├── narada.sql                ← zakładka Narada: karty inwestycji, wpisy PM, narady, historia (patrz niżej)
└── functions/
    ├── przypomnienia-raporty/ ← cykliczne przypomnienia mailowe do PM i adminów
    ├── kartoteka-sync/        ← eksport bazy mailem do Kartoteki (README w katalogu)
    └── asystent-ai/           ← asystent AI (Claude API): analiza portfela, kontrola, styl
```

Obie funkcje wysyłają pocztę przez Microsoft 365 (SMTP + nodemailer) i korzystają z tych
samych sekretów `M365_USER` / `M365_PASS`, ustawianych w Supabase → Edge Functions → Secrets.
Wyjątek: `kartoteka-sync` ma własne sekrety `KARTOTEKA_SYNC_M365_USER` / `KARTOTEKA_SYNC_M365_PASS`.
Skrzynki nadawcze: `przypomnienia-raporty` — **`tech@abyard.pl`** (od 10.2026),
`kartoteka-sync` — **`ddziedzic@abyard.pl`**.

---

## Role użytkowników

| Rola (`uzytkownicy.rola`) | Dostęp |
|---|---|
| `admin` | wszystko, w tym panel admina i nadawanie ról |
| `pm` | raporty swoich inwestycji, archiwum, Harmonogram finansowy, Kto co prowadzi, Narada (karty i wpisy swoich inwestycji); Wpływy: podgląd wszystkiego, prognozy (transze bez FV, niezapłacone) tylko na swoich kontraktach |
| `ksiegowosc` | moduł Wpływy od kontrahentów (kontrakty, FV, zapłaty, historia zmian) i podgląd „Kto co prowadzi”; brak raportów i archiwum |
| `oczekuje` | nowe konto — po zalogowaniu ekran „Oczekiwanie na nadanie uprawnień”, w bazie nie widzi żadnych danych |

Każde nowe konto dostaje rolę `oczekuje` (wymusza to trigger w bazie, niezależnie od tego, co wyśle
klient). Rolę nadaje admin w panelu admina. Zmiany roli przez nie-admina blokuje trigger
`uzytkownicy_straznik_roli`.

## Słownik pojęć: przerób, harmonogram finansowy, wpływy

| Pojęcie | Znaczenie | Gdzie | Kto wprowadza |
|---|---|---|---|
| **Przerób** | wartość umowy × % zaawansowania prac | raport PM | PM |
| **Harmonogram finansowy** | wartość robót rozłożona w czasie wg harmonogramu budowy (dawniej „Cashflow”) — **to nie są pieniądze od klienta** | raport PM, zakładka Harmonogram finansowy | PM |
| **Prognoza wpływu** | transza bez numeru FV: spodziewana data płatności i kwota netto | Wpływy od kontrahentów | PM |
| **Faktura** | transza z numerem FV: data wystawienia, data płatności i kwota wg FV | Wpływy od kontrahentów | Księgowość |
| **Wpłynęło** | transza oznaczona „Zapłacono: TAK” (data płatności = data wpływu) | Wpływy od kontrahentów | Księgowość |

Model jak w dawnym pliku Excel: **jeden wiersz = jedna transza** z jedną datą płatności i jedną kwotą
(netto; brutto liczone z VAT kontraktu, domyślnie 8%). Pusty numer FV = prognoza PM. Gdy Księgowość wpisze
numer FV, transza jest zablokowana dla PM (pilnuje tego baza). Zapłacono: tylko TAK/NIE, bez płatności
częściowych. Alerty: niezapłacona transza po dacie płatności oraz aktywna inwestycja bez prognozy
najbliższego wpływu. Zakładka „Kalendarz wpływów” pokazuje niezapłacone transze tydzień po tygodniu.
Eksport „⤓ Pobierz Excel” odtwarza układ pliku „CASH FLOW WPŁYWY Z FV” (Arkusz1 + DANE LEGENDA).
Tygodnie liczone wg ISO 8601 (poniedziałek–niedziela), więc numery mogą różnić się o 1 od
`TYDZIEŃ.NUM(…;1)` ze starego pliku Excel.

**Nazwa kontraktu = nazwa inwestycji.** Jedna inwestycja w generatorze to jeden kontrakt we wpływach.
Kontrakt powiązany z inwestycją ma zawsze jej nazwę: ustawia ją baza (trigger), a zmiana nazwy inwestycji
w generatorze przechodzi na kontrakt. Gdy wpłata wyprzedza założenie inwestycji, Księgowość zakłada kontrakt
pod nazwą roboczą. Po wybraniu inwestycji w „Edytuj kontrakt” nazwa zmienia się sama. Nazwy z dawnego pliku
Excel są w uwagach kontraktu, więc wyszukiwarka znajdzie kontrakt także po nazwisku klienta.

### Wdrożenie `supabase/wplywy.sql`

Przed uruchomieniem sprawdź w SQL Editor stan bazy (bazowe DDL tabel `uzytkownicy`, `projekty`,
`przypisania`, `raporty` nie jest w repo):

```sql
select conname, pg_get_constraintdef(oid) from pg_constraint where conrelid = 'public.uzytkownicy'::regclass;
select tablename, policyname, permissive, cmd, qual from pg_policies where schemaname = 'public' order by 1, 2;
select tgname from pg_trigger where tgrelid = 'public.uzytkownicy'::regclass and not tgisinternal;
```

Skrypt:
- zastępuje CHECK na `uzytkownicy.rola` wersją z `ksiegowosc` i `oczekuje`, ustawia domyślną rolę `oczekuje`;
- tworzy tabele `wplywy_kontrakty`, `wplywy_pozycje`, `wplywy_historia` z RLS, strażnikiem uprawnień PM i audytem;
- sekcja 8 usuwa kolumny starego modelu (`prognoza_*`, `kwota_wplywu`, `data_wplywu`) — uruchamiać dopiero po wdrożeniu nowej wersji aplikacji;
- dokłada polityki `AS RESTRICTIVE` na `raporty`, `udostepnienia`, `projekty`, `przypisania` (Księgowość i konta
  oczekujące bez dostępu do raportów). Publiczne linki do raportów działają dalej — idą przez funkcję
  `SECURITY DEFINER` `raport_po_tokenie`.

Istniejący użytkownicy zachowują swoje role. Skrypt jest idempotentny. Po wdrożeniu wdróż też ponownie
funkcję `asystent-ai` (odmawia rolom innym niż `admin` / `pm`).

### Import z pliku „CASH FLOW WPŁYWY Z FV.xlsx”

Jednorazowo, skryptem `scripts/import-wplywy-xlsx.py` (wymaga `openpyxl`):

```bash
python3 scripts/import-wplywy-xlsx.py "CASH FLOW WPŁYWY Z FV.xlsx" --projekty projekty.csv --osoby osoby.csv --wyjscie import/
```

1. Wynik `mapowanie_kontraktow.csv` (nazwa z Excela → `projekt_id`, strona, status, `rozliczony`) i
   `raport_anomalii.csv` — przejrzeć i poprawić ręcznie.
2. Drugie uruchomienie z `--mapowanie import/mapowanie_kontraktow.csv` generuje `import_wplywy.sql`
   do wklejenia w SQL Editor. Kontrakty niemieckie oraz wiersze z `pomin=1` są pomijane.

---

## Narada (notatka z cotygodniowej narady)

Zakładka **„Narada”** (Admin i PM) zastępuje plik „NOTATKA ABYARD PREF.docx” na SharePoint.

| Co | Skąd |
|---|---|
| nazwa inwestycji, PM, „Kto prowadzi” | generator (`projekty`, `przypisania`) |
| rozpoczęcie / zakończenie, % zaawansowania, status terminu, podsumowanie i opóźnienia | ostatni raport z budowy |
| wpływy: podział wartości kontraktu (wpłynęło / FV do zapłaty / prognozy PM / bez transz), FV po terminie, najbliższy wpływ, **stan prognoz** | moduł Wpływy od kontrahentów |
| opis, inwestor, kontrakt, kontrakt MAB/Abyard, stan, uwagi do terminów, kontraktowanie, uwagi, opiekun klienta | karta inwestycji — PM (`narada_karty`) |
| zaawansowanie / stan | datowane wpisy PM (`narada_wpisy`) |
| pilne do zapłaty | PM, pod wpisami (`narada_karty.pilne_zaplata`) |
| numer, data, uczestnicy, do wiadomości | nagłówek narady — Admin (`narady`) |

Cykl: Admin klika „Rozpocznij naradę nr N/RRRR” (numer kolejny w roku, data = najbliższa środa,
uczestnicy i „do wiadomości” z poprzedniej narady). PM przed naradą lub w jej trakcie dopisują wpisy
i aktualizują kartę. Wpisy dodane po zamknięciu poprzedniej narady są **pogrubione**. Inwestycja bez
żadnej zmiany od poprzedniej narady ma czerwony znacznik „bez aktualizacji”, a tabela „Zapisy aktualne
na dzień” pokazuje datę ostatniej zmiany każdego PM. **▶ Tryb narady** to pełny ekran do wyświetlania:
jedna inwestycja na slajd (← / →, Esc), dane odświeżane co minutę. „Zamknij naradę i zapisz notatkę”
zapisuje migawkę (`narady.migawka`) i pobiera PDF. PDF każdej zamkniętej narady jest w „Archiwum narad”.

„Pilne do zapłaty – warunkuje dalszą realizację prac” (PM: przycisk „+ Pilne do zapłaty” pod
„Zaawansowanie / stan”, zmiana „✎ Zmień”): niepuste pole daje czerwony pasek pod wpisami na karcie
i na slajdzie inwestycji, w PDF blok pod wpisami, listę na slajdzie otwarcia, zestawienie na ekranie
notatki i sekcję „Pilne do zapłaty” w PDF. Puste = nic pilnego. Kolumna: `narada_karty.pilne_zaplata`.

Odświeżanie: zakładka Narada (także tryb narady) odświeża się na żywo — każda zmiana karty, wpisu,
ustalenia, nagłówka/obecności lub wpływów u kogokolwiek przeładowuje dane po ok. 0,7 s (Supabase Realtime,
publikacja `supabase_realtime`). Zapasowo tryb narady odświeża się co 20 s, a ekran — po powrocie do karty.

Rola **Handlowiec B2C** (`handlowiec`, `supabase/rola_handlowiec.sql`): w pasku tylko Narada i Wpływy.
W naradzie podgląd całej notatki i dodawanie wpisów „Zaawansowanie / stan” tylko w inwestycjach B2C (własne
poprawia i usuwa do zamknięcia narady); bez edycji kart, pilnych płatności i ustaleń. Wpływy — tylko podgląd. Raporty
czyta tylko na potrzeby narady (bez zapisu i udostępnień). Rolę nadaje admin w panelu.

Lista obecności (admin, otwarta narada): przy nazwiskach z pola „Uczestnicy” są pola wyboru — na slajdzie
otwarcia w trybie narady i w nagłówku notatki; „Zaznacz wszystkich” i „+ Dopisz osobę” (osoba dopisana
tylko do tej narady, kolejna narada kopiuje jedynie stałe „Uczestnicy”). W PDF zamiast listy uczestników:
„Obecni (n)” i „Nieobecni (n)”. Kolumny `narady.obecni`, `narady.dopisani`; dopóki nikt nie zaznaczył
obecności, PDF pokazuje samą listę uczestników.

„Ustalenia w trakcie narady” (pod „Pilne do zapłaty”, przycisk „+ Ustalenie”; tabela `narada_ustalenia`):
wpis zapamiętuje autora i datę. Na kolejnej naradzie przy każdym otwartym ustaleniu są przyciski
zielony „✓” (wykonano: wpis trafia, wyszarzony, do zwijanej listy „Wykonane”) i czerwony „✗” (nie wykonano; otwiera pole
na opcjonalną przyczynę i nowe ustalenia; wpis zostaje otwarty, oznaczony na czerwono). Rozlicza admin,
a PM inwestycji tylko ustalenia, które sam wpisał (ustalenia wpisane przez admina rozlicza tylko admin). Treść poprawia i usuwa admin zawsze, autor do zamknięcia notatki
(pilnuje tego trigger `narada_ustalenia_straznik` i RLS). Admin może przywrócić wykonane (↺).
W PDF: otwarte i niewykonane ustalenia oraz wykonane od ostatniego zamknięcia (przekreślone).

Wpisy są ułożone chronologicznie wg daty zdarzenia: pole „data”, a w wpisach z importu .docx (bez daty)
pierwsza data z treści; przy równej dacie decyduje kolejność dodania.

„Wpływy — stan prognoz” (zestawienie na ekranie notatki i tabela w PDF; w trybie narady stan prognoz jest na slajdzie każdej inwestycji): prognozy kontraktu są
**uzupełnione**, gdy jest prognoza najbliższej wpłaty (niezapłacona transza z datą od dziś) i żadna
prognoza PM (transza bez FV) nie ma daty w przeszłości. Dalsze transze mogą być bez daty i nie muszą
pokrywać całej wartości kontraktu (odległych terminów nie da się przewidzieć co do dnia).
Kontrakt rozliczany **wg zaawansowania robót** (pole „Sposób rozliczenia” w kontrakcie, ustawia Księgowość
lub Admin): wymagana jest prognoza (kwota + data płatności) na najbliższy otwarty miesiąc, czyli pierwszy
od bieżącego, w którym nie ma jeszcze FV ani wpłaty. Reszta wartości to „przyszłe płatności” (szary pasek,
bez alarmu i bez alertu „transze < 100%” w module Wpływy).
FV po terminie (zaległość klienta) pokazywane jest osobno. PM widzi w banerze swoje kontrakty do uzupełnienia.

Uprawnienia (pilnuje baza, RLS + triggery): PM edytuje karty i dodaje wpisy tylko w inwestycjach,
do których jest przypisany. Własne wpisy poprawia i usuwa do zamknięcia narady, później tylko Admin.
Segment B2C / B2B / „pomiń” i kolejność ustala Admin. Inwestycja bez segmentu albo pomijana jest w sekcji „Poza naradą”
(widzi ją tylko Admin) i nie trafia do notatki. Księgowość nie ma dostępu. Każda zmiana karty i wpisu trafia do `narada_historia`
(przycisk „Historia zmian” na karcie).

Wdrożenie: `supabase/narada.sql`, potem jednorazowo import ostatniej notatki z pliku .docx:

```bash
python3 scripts/import-narada-docx.py NOTATKA.docx --numer 46 --rok 2026 --data 2026-12-09 \
  --mapowanie scripts/narada-mapowanie-46-2026.csv > supabase/narada_import_46_2026.sql
```

Mapowanie to CSV „nazwa w notatce;nazwa inwestycji w generatorze”. Import tworzy karty inwestycji i zamkniętą
naradę (bez migawki, więc kolejna dostaje następny numer). Treść historyczna przechodzi dosłownie: akapit = wpis,
pole daty puste. **Wygenerowany SQL i mapowanie zawierają dane klientów — są w `.gitignore`, nie commitować**
(repozytorium jest publiczne).

---

## Asystent AI (Claude API)

Trzy funkcje oparte na Claude API, obsługiwane przez Edge Function `asystent-ai`:

1. **Analiza portfela** — Archiwum raportów → przycisk „✦ Analiza portfela (AI)” (widoczny
   tylko dla administratorów). Przegląd wszystkich inwestycji w toku: ocena ryzyka, zmiany
   względem poprzedniego raportu, sprawy czekające na decyzję, jakość raportowania.
   Generowana **najwyżej raz dziennie** (czas polski). Wynik widzą wszyscy administratorzy,
   dopóki ktoś nie wygeneruje kolejnej. W Panelu admina (zakładka „Zarządzanie” → „Asystent AI”)
   jest **przełącznik resetu**, który pozwala wygenerować nową analizę jeszcze tego samego dnia.
2. **Kontrola raportu** — formularz → „✦ Sprawdź raport (AI)” (wszyscy). Wskazuje sprzeczności
   (podsumowanie vs opóźnienia/harmonogram), nieopisane opóźnienia, treść przepisaną bez zmian
   z poprzedniego raportu. **Nie blokuje zapisu.**
3. **Redakcja stylu** — przycisk „✦ Popraw styl (AI)” przy każdym polu opisowym (wszyscy).
   Propozycja pokazuje się obok oryginału; zmiana wchodzi do formularza dopiero po kliknięciu
   „Zastosuj propozycję”, a do bazy — przy zapisie raportu.

Klucz API **nie trafia do przeglądarki** — jest wyłącznie w sekretach Supabase.

### Instalacja (jednorazowo)

1. **SQL:** uruchom `supabase/asystent_ai.sql` w SQL Editor (idempotentny).
2. **Klucz API:** w [console.anthropic.com](https://console.anthropic.com) → API keys → utwórz klucz.
   Wpisz go w Supabase → Edge Functions → Secrets jako `ANTHROPIC_API_KEY`.
   Zalecenie: **nie włączaj „auto-reload”** w konsoli Anthropic — wtedy miesięczny kredyt
   jest twardym limitem wydatków.
3. **Deploy:** `supabase functions deploy asystent-ai --no-verify-jwt`
   (sesję zalogowanego użytkownika i rolę admina funkcja weryfikuje sama w kodzie).

### Koszty i limity

- Model: Claude Opus 5.5. Kontrola i redakcja: limit 60 wywołań na osobę na 24 h
  (stała `LIMIT_DZIENNY_NA_OSOBE` w `index.ts`).
- Każde wywołanie zapisuje się w tabeli `ai_uzycie` (tokeny + szacowany koszt w USD).
  Suma za bieżący miesiąc jest widoczna w Panelu admina. Faktyczne rozliczenie — w konsoli Anthropic.
- Do modelu trafiają treści raportów i imiona i nazwiska kierowników (bez zdjęć).

---

## Uwagi

- **Klucz Supabase** w `src/supabase.js` to klucz **publiczny** (publishable/anon) — jest
  bezpieczny do umieszczenia w publicznym repozytorium; taki klucz i tak trafia do przeglądarki.
  Właściwej ochrony danych pilnują reguły RLS po stronie Supabase, nie ukrycie tego klucza.
- Wersje zależności w `package.json` są **przypięte** (React 19.2.7, esbuild 0.28.1,
  @supabase/supabase-js 2.110.0), żeby build na Netlify był identyczny z lokalnym.
- `NODE_VERSION = "20"` w `netlify.toml` zapewnia zgodne środowisko Node.

## Telefon i instalacja jako aplikacja

Aplikacja skaluje się na telefonach: zakładki są pod przyciskiem „☰”, dolny pasek formularza ma
przyciski 2×2, a tabele transz i kalendarza wpływów wyświetlają się jako karty. Można ją zainstalować
jak aplikację (PWA: `src/pwa/` — manifest, ikony, service worker; ikony generuje `scripts/ikony-pwa.py`):

- **iPhone:** Safari → Udostępnij → „Do ekranu początkowego”,
- **Android:** Chrome → menu ⋮ → „Zainstaluj aplikację” / „Dodaj do ekranu głównego”.

Service worker działa w trybie „najpierw sieć”: po wdrożeniu zawsze ładuje się nowa wersja, a kopia
z pamięci podręcznej służy tylko przy braku internetu. Danych z Supabase nie zapisuje.

### Powiadomienia o wpłatach (push)

Gdy Księgowość ustawi transzę na „Zapłacono: TAK” (zakładka Wpływy), na telefon / komputer przychodzi
powiadomienie „Wpłata: [kontrakt]” z kwotą brutto, numerem FV i osobą, która oznaczyła zapłatę.
Kliknięcie otwiera zakładkę Wpływy (`/?widok=wplywy`).

- **Kto dostaje:** PM kontraktu (`wplywy_kontrakty.pm_id` i przypisania inwestycji) oraz admini —
  bez osoby, która oznaczyła zapłatę. Jedno powiadomienie na transzę.
- **Włączenie:** każdy na swoim urządzeniu, przycisk „🔕 Włącz powiadomienia” w pasku u góry (PM
  i admin; Księgowość go nie ma). Po włączeniu przychodzi powiadomienie testowe; menu pod „🔔
  Powiadomienia wł.” ma „Wyślij test” i „Wyłącz na tym urządzeniu”.
- **iPhone:** tylko w aplikacji dodanej do ekranu początkowego (iOS 16.4+), włączanej z ikony.
- Import danych (SQL / skrypty) nie wysyła powiadomień.
- **Nowe konto:** po rejestracji (profil z rolą „oczekuje”) admini dostają powiadomienie „Nowe konto czeka
  na nadanie roli” z imieniem i e-mailem; kliknięcie otwiera Panel admina (`/?widok=admin`). Trigger
  `uzytkownicy_push_nowe_konto`, jedno powiadomienie na konto (`push_nowe_konta`).

Technicznie: `supabase/powiadomienia_push.sql` (subskrypcje, trigger `wplywy_push_zaplata` → pg_net)
i Edge Function `supabase/functions/powiadomienia-push` (deploy z `verify_jwt = false`; klucze VAPID
generuje sama przy pierwszym wywołaniu i trzyma w `push_klucze`, dostęp tylko service_role).
Obsługa `push` / `notificationclick` w `src/pwa/sw.js`.
