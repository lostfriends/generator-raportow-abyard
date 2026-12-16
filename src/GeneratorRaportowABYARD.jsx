import React, { useState, useEffect, useRef, useCallback } from "react";
import {
  listaAktywnychProjektow,
  idProjektuPoNazwie,
  pobierzKolejnyNumer,
  pobierzOstatniRaport,
  wgrajZdjecia,
  wgrajPojedynczyObraz,
  listaObrazowStorage,
  pobierzObiektStorage,
  nadpiszObiektStorage,
  zapiszRaport,
  aktualizujRaport,
  mapWierszNaForm,
  listaWszystkichRaportow,
  pobierzRaportPoId,
  usunRaport,
  ustawOknoEdycji,
  przegladBudow,
  // auth + role:
  zaloguj,
  zarejestruj,
  wyloguj,
  resetHasla,
  ustawNoweHaslo,
  czyOdzyskiwanieHasla,
  bladLinkuAuth,
  biezacaSesja,
  naZmianeAuth,
  mojProfil,
  listaUzytkownikow,
  listaPrzypisan,
  dodajPrzypisanie,
  usunPrzypisanie,
  ustawRole,
  dodajProjekt,
  ustawAktywnoscProjektu,
  projektyDoWyboru,
  bezpiecznyKlucz,
  nazwaOsoby,
  listaZakresow,
  ustawKoordynacjeProjektu,
  ustawPunktyPrzypisania,
  ustawPunktyZakresu,
  ustawDanePM,
  listaNieaktywnychProjektow,
  terminyZHarmonogramu,
  terminyZRaportow,
  // udostępnianie raportów linkiem:
  utworzUdostepnienie,
  listaUdostepnien,
  wylaczUdostepnienie,
  raportPoTokenie,
  // asystent AI (Claude API przez Edge Function):
  dzisPL,
  kontrolaRaportuAI,
  poprawStylAI,
  generujAnalizePortfela,
  ostatnieAnalizyPortfela,
  ustawResetAnalizyPortfela,
  odbierzAnalizePortfela,
  zuzycieAIMiesiac,
  raportyDoAnalizy,
  poprzedniRaportDoAnalizy,
  // role + wpływy od kontrahentów:
  ROLE,
  czekaNaRole,
  jestKsiegowosc,
  jestHandlowiec,
  mozeKsiegowac,
  listaWplywow,
  projektyDoWplywow,
  przypisaniaDoWplywow,
  osobyDoWplywow,
  zapiszKontraktWplywow,
  usunKontraktWplywow,
  zapiszPozycjeWplywow,
  usunPozycjeWplywow,
  historiaWplywow,
  ostatnieWplaty,
  // narada (notatka z cotygodniowej narady):
  daneNarady,
  zapiszKarteNarady,
  dodajWpisNarady,
  zmienWpisNarady,
  usunWpisNarady,
  zalozNarade,
  zapiszNarade,
  zamknijNarade,
  otworzPonownieNarade,
  migawkaNarady,
  historiaNarady,
  subskrybujNarade,
  dodajUstalenieNarady,
  zmienUstalenieNarady,
  usunUstalenieNarady,
  pushObslugiwany,
  pushWymagaInstalacji,
  pushBiezacaSubskrypcja,
  wlaczPowiadomienia,
  wylaczPowiadomienia,
  testPowiadomienia,
} from "./supabase";
import { pobierzXlsx, adres, STYLE } from "./xlsx";

/* ============================================================================
   GENERATOR RAPORTÓW Z BUDOWY — ABYARD
   ----------------------------------------------------------------------------
   - Wprowadzanie danych raportu (sekcje 1:1 z Procedurą nr 03)
   - Dodawanie zdjęć (dowolna liczba, w PDF jedno pod drugim na całą szerokość)
   - Generowanie raportu jako PDF
   - Archiwizacja DWUTOROWA:
       (A) plik danych .json do pobrania -> PM wrzuca na SharePoint (źródło prawdy)
       (B) pamięć przeglądarki -> automatyczny szkic na co dzień
   - "Wczytaj poprzedni raport": z pliku .json LUB z pamięci przeglądarki
       -> wszystkie pola wypełnione danymi poprzedniego raportu, do podmiany
   - Auto-numer (poprzedni + 1) i auto-okres (od daty poprzedniego raportu do dziś)

   Marka: żółty FBC707 + czerń 1A1A1A (kolory wyciągnięte z prezentacji Abyard)
   ============================================================================ */

// ---- Lista projektów: wolne pole tekstowe + podpowiedzi z wcześniej użytych --
// (nazwy budów pamiętane są automatycznie po pierwszym raporcie)

// ---- Stałe 15 zadań ZZK (firmowy standard) ----------------------------------
const ZADANIA_ZZK = [
  "Roboty ziemne i przygotowawcze",
  "Konstrukcja budynku — stan zero",
  "Konstrukcja budynku — stan ponad zero",
  "Pokrycie dachu budynku",
  "Okna i drzwi zewnętrzne",
  "Elewacja i balustrady zewnętrzne",
  "Wylewki",
  "Tynki wewnętrzne — szpachlowanie ścian działowych",
  "Windy",
  "Instalacja elektryczna i odgromowa — budynek",
  "Instalacje sanitarne, wentylacji",
  "Przyłącza i sieci: teletechniczne, wodociągowe, kanalizacji sanitarnej oraz deszczowej",
  "Roboty wykończeniowe wewnętrzne",
  "Zagospodarowanie terenu — infrastruktura główna",
  "Zagospodarowanie terenu — tereny przy budynkach",
];

function pustyHarmonogram() {
  return ZADANIA_ZZK.map((z) => ({ zadanie: z, start: "", koniec: "", rzecz: "", proc: "" }));
}

// Opóźnienie:
//  - jeśli podano datę rzeczywistego zakończenia (rzecz):
//       opóźnienie = rzecz - koniec (planowane); 0 jeśli rzecz <= koniec
//  - jeśli brak daty rzeczywistej:
//       proc=100 -> 0 (gotowe, choć bez daty rzecz.)
//       dziś <= koniec -> 0 (w terminie)
//       dziś > koniec i proc<100 -> dni od planowanego terminu do dziś
// Opóźnienie zadania (string "X dni" albo ""). Zasady:
//  - 100% (gotowe): jeśli jest data faktyczna -> faktyczna - umowa; inaczej brak.
//  - < 100% z prognozą: większa z (prognoza - umowa) oraz (dziś - prognoza).
//      czyli opóźnienie, gdy planujemy skończyć po terminie LUB prognoza już minęła.
//  - < 100% bez prognozy: dziś - umowa (gdy termin minął).
//  - wynik <= 0 -> brak (pusto).
function obliczOpoznienie(wiersz, dataOdniesienia) {
  if (!wiersz.koniec) return "";
  const koniec = new Date(wiersz.koniec + "T00:00:00");
  const proc = parseInt(wiersz.proc, 10);
  const ref = new Date(((dataOdniesienia || dzisISO())) + "T00:00:00");
  const naDni = (ms) => Math.round(ms / 86400000);

  if (proc === 100) {
    if (wiersz.rzecz) {
      const d = naDni(new Date(wiersz.rzecz + "T00:00:00") - koniec);
      return d > 0 ? `${d} dni` : "";
    }
    return "";
  }

  // zadanie w toku (< 100%)
  if (wiersz.rzecz) {
    const rzecz = new Date(wiersz.rzecz + "T00:00:00");
    const wzgledemUmowy = naDni(rzecz - koniec);        // planujemy skończyć po terminie?
    const poTerminie = naDni(ref - rzecz);              // prognoza już minęła (na dzień raportu)?
    const d = Math.max(wzgledemUmowy, poTerminie);
    return d > 0 ? `${d} dni` : "";
  }

  // brak prognozy — względem umowy / daty raportu
  const d = naDni(ref - koniec);
  return d > 0 ? `${d} dni` : "";
}

// Czy zadanie wymaga uzupełnienia prognozy: w toku (<100%) i termin (prognoza lub
// umowa, gdy prognoza pusta) już minął względem daty raportu. Te wiersze dostają
// czerwony sygnał i blokują zapis raportu.
function wymagaUzupelnienia(wiersz, dataOdniesienia) {
  const proc = parseInt(wiersz.proc, 10);
  if (proc === 100) return false;
  const termin = wiersz.rzecz || wiersz.koniec;
  if (!termin) return false;
  const ref = new Date(((dataOdniesienia || dzisISO())) + "T00:00:00");
  return new Date(termin + "T00:00:00") < ref;
}

// Opóźnienie pojedynczej pozycji jako liczba dni (0 gdy brak/nieobliczalne) — do agregacji
function opoznienieDni(wiersz, dataOdniesienia) {
  const s = obliczOpoznienie(wiersz, dataOdniesienia);
  const m = /^(\d+)/.exec(s || "");
  return m ? parseInt(m[1], 10) : 0;
}

// Największe opóźnienie spośród pozycji harmonogramu (w dniach); null gdy brak danych
function maxOpoznienieHarmonogramu(harmonogram) {
  if (!Array.isArray(harmonogram) || harmonogram.length === 0) return null;
  let max = 0, byloCokolwiek = false;
  for (const w of harmonogram) {
    const ef = efektywnyWiersz(w);
    if (ef.koniec) byloCokolwiek = true;
    const d = opoznienieDni(ef);
    if (d > max) max = d;
  }
  return byloCokolwiek ? max : null;
}

// Najpóźniejsza PLANOWANA data zakończenia z harmonogramu (kolumna "Zakończenie",
// nie rzeczywiste); uwzględnia podpozycje. Zwraca "YYYY-MM-DD" albo "" gdy brak.
function najpozniejszePlanowaneZakonczenie(harmonogram) {
  if (!Array.isArray(harmonogram) || harmonogram.length === 0) return "";
  const konce = [];
  for (const w of harmonogram) {
    const ef = efektywnyWiersz(w);
    if (ef.koniec) konce.push(ef.koniec);
  }
  if (konce.length === 0) return "";
  return konce.sort()[konce.length - 1];
}

// Opóźnienie CAŁEJ inwestycji (w dniach):
//  - planowany koniec = najpóźniejsza planowana data zakończenia ze wszystkich pozycji
//  - gdy są rzeczywiste zakończenia: najpóźniejsze rzeczywiste − najpóźniejsze planowane
//  - gdy inwestycja trwa (brak rzecz.): dziś − planowany koniec (jeśli już minął)
// Pozycje BEZ terminu umownego (pusty „koniec") są pomijane w całości — sama
// prognoza, bez planu do którego ją porównać, nie świadczy o opóźnieniu i nie
// może przesuwać zakończenia inwestycji.
// Zwraca { dni, wToku } albo null gdy brak danych. dni <= 0 => brak opóźnienia.
function opoznienieInwestycji(harmonogram, dataOdniesienia) {
  if (!Array.isArray(harmonogram) || harmonogram.length === 0) return null;
  const planKonce = [], rzeczKonce = [];
  for (const w of harmonogram) {
    const ef = efektywnyWiersz(w);
    if (!ef.koniec) continue; // bez terminu umownego nie ma czego przesuwać — pomijamy cały wiersz
    planKonce.push(ef.koniec);
    if (ef.rzecz) rzeczKonce.push(ef.rzecz);
  }
  if (planKonce.length === 0) return null;
  const najpPlan = planKonce.sort()[planKonce.length - 1]; // najpóźniejsza planowana
  const dni = (a, b) => Math.round((new Date(a + "T00:00:00") - new Date(b + "T00:00:00")) / 86400000);

  // Czy wszystko zakończone? (każda pozycja z planowanym końcem ma też rzeczywisty)
  const wszystkoZakonczone = harmonogram.every((w) => {
    const ef = efektywnyWiersz(w);
    return !ef.koniec || ef.rzecz;
  });

  if (rzeczKonce.length > 0 && wszystkoZakonczone) {
    const najpRzecz = rzeczKonce.sort()[rzeczKonce.length - 1];
    return { dni: dni(najpRzecz, najpPlan), wToku: false };
  }
  // Inwestycja w toku — szacunek względem daty raportu (fallback: dziś)
  const ref = dataOdniesienia || new Date().toISOString().slice(0, 10);
  return { dni: dni(ref, najpPlan), wToku: true };
}

// Czy opóźnienie w harmonogramie realnie opóźnia zakończenie CAŁEGO projektu.
// Reużywa opoznienieInwestycji (opóźnienie całej inwestycji): dni > 0 => zagrożenie.
// Gdy true — w raporcie wymuszany jest status „zagrożenie" (bez możliwości zmiany).
function harmonogramWymuszaZagrozenie(harmonogram, dataOdniesienia) {
  const opoz = opoznienieInwestycji(harmonogram, dataOdniesienia);
  return !!(opoz && opoz.dni > 0);
}

// Liczba dni między dwoma datami ISO (a - b). Dodatnia gdy a jest później niż b.
function dniMiedzy(aISO, bISO) {
  if (!aISO || !bISO) return null;
  return Math.round((new Date(aISO + "T00:00:00") - new Date(bISO + "T00:00:00")) / 86400000);
}

// Ocena statusu inwestycji na podstawie NAJNOWSZEGO raportu (do kokpitu koordynacji
// inwestycji). Reużywa tej samej logiki, co plakietka w archiwum: harmonogram
// wymuszający zagrożenie ma pierwszeństwo, dalej treść pola „Podsumowanie".
// Zwraca { kod, txt, kolor, tlo }. kod: "zagrozenie" | "ok" | "brak".
function statusZRaportu(raport) {
  if (!raport) return { kod: "brak", txt: "brak raportu", kolor: "#8A8A8A", tlo: "#EFEFEF" };
  if (harmonogramWymuszaZagrozenie(raport.harmonogram, raport.data_opracowania))
    return { kod: "zagrozenie", txt: "Zagrożenie terminu", kolor: "#C0392B", tlo: "#FBECEA" };
  const t = (raport.podsumowanie || "").toLowerCase();
  const brakZagrozenia = t.includes("nie powoduje") || t.includes("niezagroż") || t.includes("nie ma zagroż") || t.includes("bez zagroż");
  if (brakZagrozenia) return { kod: "ok", txt: "Termin niezagrożony", kolor: "#1B7A3D", tlo: "#E6F3EA" };
  if (t.includes("zagroż") || t.includes("zagroz")) return { kod: "zagrozenie", txt: "Zagrożenie terminu", kolor: "#C0392B", tlo: "#FBECEA" };
  return { kod: "ok", txt: "Termin niezagrożony", kolor: "#1B7A3D", tlo: "#E6F3EA" };
}

// Najnowszy raport z listy (po dacie opracowania, przy remisie po numerze).
function najnowszyRaport(raporty) {
  let best = null;
  for (const r of (raporty || [])) {
    if (!best) { best = r; continue; }
    const da = r.data_opracowania || "", db = best.data_opracowania || "";
    if (da && db && da !== db) { if (da > db) best = r; }
    else if (da && !db) best = r;
    else if (!da && !db && (r.numer || 0) > (best.numer || 0)) best = r;
    else if (da && db && da === db && (r.numer || 0) > (best.numer || 0)) best = r;
  }
  return best;
}

/* ---------------------------------------------------------------------------
   KONDYCJA RAPORTOWANIA INWESTYCJI (kafle w archiwum)
   Cykl raportowy to piątek co 2 tygodnie (patrz Edge Function „przypomnienia-raporty"),
   więc raport starszy niż 14 dni oznacza, że przepadł co najmniej jeden termin —
   taką inwestycję wyróżniamy na kaflu razem z nazwiskiem kierownika.
--------------------------------------------------------------------------- */
const PROG_ZALEGANIA_DNI = 14;

// Data, po której oceniamy „świeżość" raportu: dzień opracowania, a gdy go brak — koniec okresu.
function dataRaportu(r) {
  return r?.data_opracowania || r?.okres_do || null;
}

// Ile dni temu powstał raport; null gdy raportu (albo daty) nie ma.
// Datę z przyszłości traktujemy jak dzisiejszą — raport złożony „na zapas" jest aktualny.
function dniOdRaportu(raport, dzis) {
  const d = dataRaportu(raport);
  if (!d) return null;
  const n = dniMiedzy(dzis, d);
  return n == null ? null : Math.max(0, n);
}

// Data dodania inwestycji do bazy (kolumna projekty.utworzono, timestamptz).
// null = starszy wiersz bez tej daty; wtedy karencji nie ma i inwestycja jest
// oceniana normalnie.
function dataDodaniaInwestycji(p) {
  return p?.utworzono ? String(p.utworzono).slice(0, 10) : null;
}

// Przesunięcie daty ISO o podaną liczbę dni (do terminu pierwszego raportu).
function przesunISO(iso, dni) {
  if (!iso) return null;
  const d = new Date(iso + "T00:00:00");
  d.setDate(d.getDate() + dni);
  return d.toISOString().slice(0, 10);
}

// Kondycja raportowania jednej inwestycji:
//  "wstrzymana" — budowa stoi, nikogo nie ścigamy (choć raportować nadal wolno),
//  "nowa"       — dodana mniej niż cykl temu i jeszcze bez raportu; nie było kiedy
//                 go złożyć, więc NIE jest zaległa (inaczej alarm traci wiarygodność
//                 i PM przestaje go czytać). Taka inwestycja nie dostaje kafla —
//                 pusty kafel bez żadnych danych tylko zaśmiecałby przegląd,
//  "brak"       — minął cały cykl, a raportu nadal nie ma,
//  "zalega"     — ostatni raport starszy niż PROG_ZALEGANIA_DNI,
//  "aktualny"   — raport z bieżącego cyklu.
function kondycjaRaportowania(dniOd, wstrzymana, dniOdDodania) {
  if (wstrzymana) return "wstrzymana";
  if (dniOd === null) {
    return (dniOdDodania !== null && dniOdDodania <= PROG_ZALEGANIA_DNI) ? "nowa" : "brak";
  }
  return dniOd > PROG_ZALEGANIA_DNI ? "zalega" : "aktualny";
}

// Kafle inwestycji dla archiwum: jeden kafel na AKTYWNĄ inwestycję. Inwestycje
// zakończone (projekty.aktywny = false) nie mają kafla — ich raporty zostają
// na liście poniżej. Do każdego kafla dokładamy ostatni raport, licznik dni bez
// raportu i nazwiska przypisanych kierowników.
function kafleInwestycji({ projekty, raporty, przypisania, uzytkownicy, dzis }) {
  const uzytMap = Object.fromEntries((uzytkownicy || []).map((u) => [u.id, u]));
  const wgProjektu = {};
  for (const r of (raporty || [])) (wgProjektu[r.projekt_id] ||= []).push(r);
  return (projekty || []).map((p) => {
    const moje = wgProjektu[p.id] || [];
    const ostatni = najnowszyRaport(moje);
    const dniOd = dniOdRaportu(ostatni, dzis);
    const dodana = dataDodaniaInwestycji(p);
    const dniOdDodania = dodana ? Math.max(0, dniMiedzy(dzis, dodana) ?? 0) : null;
    const pmy = (przypisania || [])
      .filter((x) => x.projekt_id === p.id)
      .map((x) => nazwaOsoby(uzytMap[x.uzytkownik]))
      .filter(Boolean)
      .sort((a, b) => a.localeCompare(b, "pl"));
    return {
      klucz: p.id,
      nazwa: p.nazwa,
      liczba: moje.length,
      ostatni,
      dniOd,
      dniOdDodania,
      terminPierwszegoRaportu: przesunISO(dodana, PROG_ZALEGANIA_DNI),
      wstrzymana: !!p.wstrzymana,
      kondycja: kondycjaRaportowania(dniOd, !!p.wstrzymana, dniOdDodania),
      pmy,
    };
  });
}

// Awaryjne kafle z samych raportów — gdy nie udało się pobrać listy inwestycji
// (np. chwilowy błąd sieci). Wtedy archiwum działa jak dotąd, bez sekcji „zalega".
function kafleZRaportow(raporty, dzis) {
  return przegladBudow(raporty || []).map((b) => {
    const dniOd = dniOdRaportu(b.ostatni, dzis);
    return {
      klucz: b.nazwa, nazwa: b.nazwa, liczba: b.liczba, ostatni: b.ostatni, dniOd,
      dniOdDodania: null, terminPierwszegoRaportu: null,
      wstrzymana: false, kondycja: kondycjaRaportowania(dniOd, false, null), pmy: [],
    };
  });
}

// Kolejność kafli: najpierw z aktualnym raportem (najświeższy na czele), potem świeżo
// dodane (jeszcze przed pierwszym raportem), niżej realnie zalegające (najdłużej
// zalegające i te bez raportu na czele), na końcu wstrzymane.
const RANGA_KONDYCJI = { aktualny: 0, nowa: 1, brak: 2, zalega: 2, wstrzymana: 3 };
function sortujKafle(a, b) {
  const ra = RANGA_KONDYCJI[a.kondycja] ?? 4;
  const rb = RANGA_KONDYCJI[b.kondycja] ?? 4;
  if (ra !== rb) return ra - rb;
  const da = a.dniOd === null ? Infinity : a.dniOd;
  const db = b.dniOd === null ? Infinity : b.dniOd;
  if (ra === 0 && da !== db) return da - db;       // aktualne: świeższy wyżej
  if (ra === 2 && da !== db) return db - da;       // zalegające: dłużej zalegający wyżej
  if (ra === 1 && a.dniOdDodania !== b.dniOdDodania) {
    return (b.dniOdDodania ?? 0) - (a.dniOdDodania ?? 0); // nowe: bliżej terminu wyżej
  }
  return a.nazwa.localeCompare(b.nazwa, "pl");
}

// Kto zalega z raportami — nazwiska z liczbą inwestycji, do paska alarmowego.
function zalegajacyPM(kafle) {
  const licznik = new Map();
  let bezPM = 0;
  for (const k of kafle) {
    if (k.pmy.length === 0) { bezPM += 1; continue; }
    for (const osoba of k.pmy) licznik.set(osoba, (licznik.get(osoba) || 0) + 1);
  }
  const osoby = Array.from(licznik.entries())
    .sort((a, b) => (b[1] - a[1]) || a[0].localeCompare(b[0], "pl"))
    .map(([osoba, ile]) => (ile > 1 ? `${osoba} (${ile})` : osoba));
  if (bezPM > 0) osoby.push(`bez przypisanego kierownika (${bezPM})`);
  return osoby;
}

// Polska odmiana przez liczbę: odmiana(3, ["raport", "raporty", "raportów"]) → "raporty".
function odmiana(n, [poj, mn, dop]) {
  const a = Math.abs(n);
  if (a === 1) return poj;
  const r10 = a % 10, r100 = a % 100;
  return (r10 >= 2 && r10 <= 4 && (r100 < 12 || r100 > 14)) ? mn : dop;
}

// Wariant plakietki Chip dla kodu ze statusZRaportu.
function wariantStatusu(kod) {
  return kod === "zagrozenie" ? "warn" : kod === "ok" ? "ok" : "neutral";
}

// Zaawansowanie inwestycji w % (kafelek w archiwum i kokpit koordynacji); null gdy
// harmonogram jest pusty. Zasady:
//  - liczą się tylko pozycje AKTYWNE, czyli mające cokolwiek wpisane (daty, prognozę,
//    % albo wartość umowy). Puste wiersze z listy ZZK — czyli zakres, który w danym
//    projekcie nie występuje — są pomijane, inaczej każdy raport pokazywałby kilka %.
//  - pozycja aktywna BEZ wpisanego % liczy się jako 0% (robota jeszcze nie ruszyła),
//    a nie jest wyrzucana ze zbioru. Wcześniej parseInt("") = NaN wypadał z filtra,
//    przez co np. nierozpoczęta stolarka nie obniżała wyniku i średnia dawała 100%.
//  - gdy KAŻDA aktywna pozycja ma wartość umowy, średnia jest ważona tą wartością
//    (Σ kwota×% / Σ kwota) — tak samo jak liczona jest wykonana sprzedaż. Przy
//    niepełnym cashflow ważenie zniekształcałoby wynik, więc wracamy do średniej
//    arytmetycznej z pozycji aktywnych.
function sredniPostep(harmonogram) {
  if (!Array.isArray(harmonogram)) return null;
  const aktywne = harmonogram.filter((w) => {
    const ef = efektywnyWiersz(w);
    return ef.start || ef.koniec || ef.rzecz || (ef.proc !== "" && ef.proc != null) || kwotaZadania(w) > 0;
  });
  if (aktywne.length === 0) return null;

  if (aktywne.every((w) => kwotaZadania(w) > 0)) {
    const suma = sumaWartosciUmowy(aktywne);
    if (suma > 0) return Math.round((wykonanaSprzedaz(aktywne) / suma) * 100);
  }

  const wartosci = aktywne.map((w) => {
    const n = parseInt(efektywnyWiersz(w).proc, 10);
    return isNaN(n) ? 0 : n;
  });
  return Math.round(wartosci.reduce((a, b) => a + b, 0) / wartosci.length);
}

// Opis metody dla tooltipa — ta sama logika co sredniPostep().
function opisMetodyPostepu(harmonogram) {
  if (!Array.isArray(harmonogram)) return "";
  const aktywne = harmonogram.filter((w) => {
    const ef = efektywnyWiersz(w);
    return ef.start || ef.koniec || ef.rzecz || (ef.proc !== "" && ef.proc != null) || kwotaZadania(w) > 0;
  });
  if (aktywne.length === 0) return "Brak wypełnionych zadań";
  if (aktywne.every((w) => kwotaZadania(w) > 0) && sumaWartosciUmowy(aktywne) > 0)
    return `Średnia ważona wartością umowy (${aktywne.length} zadań). Tak samo liczy archiwum.`;
  return `Średnia z ${aktywne.length} wypełnionych zadań (puste pozycje pominięte, zadanie bez % = 0%). Tak samo liczy archiwum.`;
}

/* ---------------------------------------------------------------------------
   PODPOZYCJE HARMONOGRAMU (opcjonalne, jak zadania sumaryczne w MS Project)
   Wiersz główny może mieć tablicę `pod` z podpozycjami.
   Gdy ma podpozycje — jego daty, % i opóźnienie liczą się z nich.
--------------------------------------------------------------------------- */

// Czas trwania pozycji w dniach (do ważenia %); min 1 gdy brak/zła data
function czasTrwaniaDni(w) {
  if (!w.start || !w.koniec) return 1;
  const s = new Date(w.start + "T00:00:00");
  const k = new Date(w.koniec + "T00:00:00");
  const d = Math.round((k - s) / 86400000) + 1;
  return d > 0 ? d : 1;
}

// Zwraca efektywne wartości wiersza: jeśli ma podpozycje — wyliczone z nich,
// w przeciwnym razie własne pola wiersza (pełna zgodność ze starym formatem).
function efektywnyWiersz(w) {
  const pod = Array.isArray(w.pod) ? w.pod.filter((p) => p && (p.zadanie || p.start || p.koniec || p.rzecz || p.proc)) : [];
  if (pod.length === 0) {
    return { zadanie: w.zadanie, start: w.start || "", koniec: w.koniec || "", rzecz: w.rzecz || "", proc: w.proc, _sumaryczny: false };
  }
  // start = najwcześniejszy, koniec = najpóźniejszy
  const starty = pod.map((p) => p.start).filter(Boolean).sort();
  const konce = pod.map((p) => p.koniec).filter(Boolean).sort();
  // zak. rzeczywiste główne = najpóźniejsze, ale tylko gdy WSZYSTKIE podpozycje je mają
  const rzeczy = pod.map((p) => p.rzecz).filter(Boolean);
  const wszystkieZakonczone = rzeczy.length === pod.length && pod.length > 0;
  // % ważony czasem trwania podpozycji
  let sumaWag = 0, sumaWazona = 0;
  for (const p of pod) {
    const proc = parseInt(p.proc, 10);
    const waga = czasTrwaniaDni(p);
    sumaWag += waga;
    sumaWazona += (isNaN(proc) ? 0 : proc) * waga;
  }
  const procWaz = sumaWag > 0 ? Math.round(sumaWazona / sumaWag) : "";
  return {
    zadanie: w.zadanie,
    start: starty[0] || "",
    koniec: konce.length ? konce[konce.length - 1] : "",
    rzecz: wszystkieZakonczone ? rzeczy.sort()[rzeczy.length - 1] : "",
    proc: procWaz === "" ? "" : String(procWaz),
    _sumaryczny: true,
  };
}

// Czy wiersz ma realne podpozycje
function maPodpozycje(w) {
  return Array.isArray(w.pod) && w.pod.filter((p) => p && (p.zadanie || p.start || p.koniec || p.rzecz || p.proc)).length > 0;
}

/* ---------------------------------------------------------------------------
   CASHFLOW — rdzeń obliczeniowy (przetestowany w izolacji: 7/7).
   Wartość umowy (sprzedaż) rozkładana kalendarzowo proporcjonalnie do dni.
--------------------------------------------------------------------------- */
// Efektywna suma "wartości umowy" zadania (z podpozycji lub własna).
function kwotaZadania(w) {
  const pod = Array.isArray(w.pod) ? w.pod.filter((p) => p && (p.start || p.koniec || p.kwota || p.proc)) : [];
  const kwotaGl = parseFloat(w.kwota) || 0;
  const sumaPod = pod.reduce((s, p) => s + (parseFloat(p.kwota) || 0), 0);
  if (pod.length === 0) return kwotaGl;
  return sumaPod > 0 ? sumaPod : kwotaGl; // podpozycje mają pierwszeństwo (suma)
}

// Czy w całym harmonogramie jest jakakolwiek kwota (czy pokazywać cashflow).
function harmonogramMaKwoty(harmonogram) {
  return (harmonogram || []).some((w) => kwotaZadania(w) > 0);
}

// Pozycje harmonogramu BEZ uzupełnionej wartości umowy (cashflow) — do egzekwowania
// obowiązkowego cashflow w 1. raporcie nowej inwestycji. Liczymy per pozycja główna,
// tą samą logiką co sam cashflow (kwotaZadania): pozycja jest kompletna, gdy ma
// wartość NA SOBIE albo w podpozycjach (główna sumuje podpozycje). Dzięki temu nie
// blokujemy PM-a, który wpisał kwotę łączną na pozycji nadrzędnej, a podpozycje
// służą tylko do dat.
//
// WAŻNE: kwota jest obowiązkowa TYLKO dla zakresu, który realnie występuje w czasie —
// czyli ma wpisane daty (start i koniec, także wyliczone z podpozycji). Zadanie bez
// kompletu dat i tak nie wchodzi do rozkładu cashflow (rozlozKalendarzowo wymaga obu
// dat), a brak dat może oznaczać, że zakres w danym projekcie w ogóle nie występuje —
// wtedy zmuszanie do kwoty nie ma sensu. Puste wiersze (bez nazwy i podpozycji) pomijamy.
function brakiCashflowu(harmonogram) {
  const braki = [];
  (harmonogram || []).forEach((w, i) => {
    const istotna = (w.zadanie || "").trim() || maPodpozycje(w);
    if (!istotna) return;
    const ef = efektywnyWiersz(w);
    if (!ef.start || !ef.koniec) return; // brak dat = zakres nie występuje → kwota niewymagana
    if (!(kwotaZadania(w) > 0)) braki.push(`${i + 1}. ${w.zadanie || "(pozycja)"}`);
  });
  return braki;
}

// Rozkład kwoty liniowo-kalendarzowo między start a koniec (włącznie).
// Zwraca mapę { "YYYY-MM": kwota }.
function rozlozKalendarzowo(start, koniec, kwota) {
  if (!start || !koniec || !kwota) return {};
  const d0 = new Date(start + "T00:00:00");
  const d1 = new Date(koniec + "T00:00:00");
  if (isNaN(d0) || isNaN(d1) || d1 < d0) return {};
  const dniLacznie = Math.round((d1 - d0) / 86400000) + 1;
  const wynik = {};
  const kur = new Date(d0);
  for (let i = 0; i < dniLacznie; i++) {
    const k = `${kur.getFullYear()}-${String(kur.getMonth() + 1).padStart(2, "0")}`;
    wynik[k] = (wynik[k] || 0) + kwota / dniLacznie;
    kur.setDate(kur.getDate() + 1);
  }
  return wynik;
}

// Pozycje zadania do rozkładu (rozwiązuje reguły podpozycji/kwoty na głównym).
function pozycjeDoRozkladu(w) {
  const pod = Array.isArray(w.pod) ? w.pod.filter((p) => p && (p.start || p.koniec || p.kwota || p.proc)) : [];
  const kwotaGl = parseFloat(w.kwota) || 0;
  const sumaPod = pod.reduce((s, p) => s + (parseFloat(p.kwota) || 0), 0);
  // koniec do rozkładu = prognoza/rzeczywista, a gdy pusta — koniec umowny
  const konDo = (x) => x.rzecz || x.koniec;

  if (pod.length === 0) {
    if (!kwotaGl) return [];
    return [{ start: w.start, koniec: konDo(w), kwota: kwotaGl }];
  }
  if (sumaPod > 0) {
    return pod.filter((p) => parseFloat(p.kwota) > 0)
      .map((p) => ({ start: p.start, koniec: konDo(p), kwota: parseFloat(p.kwota) }));
  }
  if (kwotaGl > 0) {
    const sumaProc = pod.reduce((s, p) => s + (parseInt(p.proc, 10) || 0), 0);
    if (sumaProc > 0) {
      return pod.map((p) => ({ start: p.start, koniec: konDo(p), kwota: kwotaGl * ((parseInt(p.proc, 10) || 0) / sumaProc) }))
        .filter((x) => x.kwota > 0);
    }
    const zDatami = pod.filter((p) => p.start && konDo(p));
    if (zDatami.length) {
      return zDatami.map((p) => ({ start: p.start, koniec: konDo(p), kwota: kwotaGl / zDatami.length }));
    }
  }
  return [];
}

// NOMENKLATURA: wszystko, co w kodzie nazywa się „cashflow*” (cashflowPlanowy,
// macierzCashflow, cashflowGlobalny, przekrojCashflowu, MacierzCashflow…), to
// HARMONOGRAM FINANSOWY (nie wpływy) — wartość umowy rozłożona w czasie wg
// harmonogramu z raportów PM. Faktyczne wpływy od kontrahentów (FV, zapłaty)
// to osobny moduł „Wpływy od kontrahentów” (identyfikatory wplywy*/Wplywy*).
// W UI słowo „cashflow” nie występuje — jest dwuznaczne.
// Pełny cashflow planowy: mapa { "YYYY-MM": kwota } ze wszystkich zadań.
function cashflowPlanowy(harmonogram) {
  const mies = {};
  for (const w of (harmonogram || [])) {
    for (const poz of pozycjeDoRozkladu(w)) {
      const r = rozlozKalendarzowo(poz.start, poz.koniec, poz.kwota);
      for (const [k, v] of Object.entries(r)) mies[k] = (mies[k] || 0) + v;
    }
  }
  return mies;
}

// Suma "wartości umowy" całego harmonogramu.
function sumaWartosciUmowy(harmonogram) {
  return (harmonogram || []).reduce((s, w) => s + kwotaZadania(w), 0);
}

// Wykonana sprzedaż wg procentu: suma (kwota zadania × %/100), z efektywnym %.
function wykonanaSprzedaz(harmonogram) {
  let suma = 0;
  for (const w of (harmonogram || [])) {
    const kwota = kwotaZadania(w);
    if (!kwota) continue;
    const ef = efektywnyWiersz(w);
    const proc = parseInt(ef.proc, 10);
    if (!isNaN(proc)) suma += kwota * (proc / 100);
  }
  return suma;
}

// Buduje wiersze tabeli cashflow (miesięczne + skumulowane) z mapy planowej.
function wierszeCashflow(harmonogram) {
  const mapa = cashflowPlanowy(harmonogram);
  const klucze = Object.keys(mapa).sort();
  let skum = 0;
  return klucze.map((k) => {
    skum += mapa[k];
    const [rok, mies] = k.split("-");
    return { miesiac: k, etykieta: `${mies}.${rok}`, kwota: mapa[k], skumulowana: skum };
  });
}

// Macierz cashflow: zadania (wiersze) × miesiące (kolumny) + sumy.
// Zwraca { miesiace:[{klucz,etykieta}], zadania:[{nazwa,kwota,start,koniec,komorki:{klucz:kwota}}],
//          sumaMies:{klucz:kwota}, sumaNaras:{klucz:kwota}, sumaCalosc }.
function macierzCashflow(harmonogram) {
  const zadania = [];
  const zbiorMiesiecy = new Set();

  for (const w of (harmonogram || [])) {
    const kwota = kwotaZadania(w);
    if (!kwota) continue;
    const ef = efektywnyWiersz(w);
    const start = ef.start || "";
    const koniec = ef.rzecz || ef.koniec || ""; // koniec do wyświetlenia = prognoza/rzecz, fallback umowa
    // rozkład tego zadania na miesiące
    const komorki = {};
    for (const poz of pozycjeDoRozkladu(w)) {
      const r = rozlozKalendarzowo(poz.start, poz.koniec, poz.kwota);
      for (const [k, v] of Object.entries(r)) { komorki[k] = (komorki[k] || 0) + v; zbiorMiesiecy.add(k); }
    }
    zadania.push({ nazwa: (w.zadanie || "").trim() || "—", kwota, start, koniec, komorki });
  }

  const miesiace = Array.from(zbiorMiesiecy).sort().map((k) => {
    const [rok, m] = k.split("-");
    return { klucz: k, etykieta: `${m}.${rok.slice(2)}` };
  });

  const sumaMies = {};
  for (const z of zadania) for (const [k, v] of Object.entries(z.komorki)) sumaMies[k] = (sumaMies[k] || 0) + v;

  const sumaNaras = {};
  let bieg = 0;
  for (const m of miesiace) { bieg += (sumaMies[m.klucz] || 0); sumaNaras[m.klucz] = bieg; }

  const sumaCalosc = zadania.reduce((s, z) => s + z.kwota, 0);

  // Dane zbiorcze do wiersza podsumowania:
  // data min = najwcześniejszy start, data max = najpóźniejszy koniec (z tych co mają daty),
  // koniecNaras = ostatnia wartość narastającego (suma tego, co realnie weszło do rozkładu),
  // rozjazd = suma kwot ≠ koniec narastającego (np. zadanie z kwotą bez dat).
  const starty = zadania.map((z) => z.start).filter(Boolean).sort();
  const konce = zadania.map((z) => z.koniec).filter(Boolean).sort();
  const dataMin = starty[0] || "";
  const dataMax = konce.length ? konce[konce.length - 1] : "";
  const koniecNaras = miesiace.length ? sumaNaras[miesiace[miesiace.length - 1].klucz] : 0;
  const rozjazd = Math.abs(sumaCalosc - koniecNaras) > 1; // tolerancja 1 zł na zaokrąglenia

  return { miesiace, zadania, sumaMies, sumaNaras, sumaCalosc, dataMin, dataMax, koniecNaras, rozjazd };
}

/* ---------------------------------------------------------------------------
   CASHFLOW GLOBALNY — sprzedaż CAŁEJ firmy w ujęciu miesięcznym
   ----------------------------------------------------------------------------
   ZASADA NADRZĘDNA: jedna inwestycja = JEDEN cashflow. Raporty są cykliczne
   i każdy kolejny niesie ten sam (zaktualizowany) harmonogram wraz z wartościami
   umowy, więc zsumowanie „wszystkich raportów" policzyłoby tę samą sprzedaż
   tyle razy, ile raportów ma budowa. Dlatego z każdej inwestycji bierzemy
   WYŁĄCZNIE NAJNOWSZY raport — to najświeższy obraz jej harmonogramu i kwot.
   Reszta liczenia to dokładnie ten sam rdzeń, co w cashflow pojedynczego
   raportu (rozlozKalendarzowo / pozycjeDoRozkladu), więc suma globalna zawsze
   zgadza się z sumą cashflow z poszczególnych raportów.
--------------------------------------------------------------------------- */

// Zastrzeżenie o charakterze liczby — POWTARZANE na ekranie i w eksporcie XLSX
// z jednego miejsca. Plik wychodzi z aplikacji mailem i zaczyna żyć własnym
// życiem, więc musi nieść ten sam kontekst, co ekran: to prognoza z raportów,
// a nie zafakturowana sprzedaż z księgowości.
const NOTA_PROGNOZY =
  "PROGNOZA na podstawie raportów z budów, ze stanem na koniec miesiąca rozliczeniowego — nie są to dane księgowe ani sprzedaż zafakturowana.";
const NOTA_PROGNOZY_DLUGA =
  "Kwoty pochodzą z harmonogramów raportów i zmieniają się z każdym kolejnym raportem — " +
  "wartość umowy każdego zadania jest rozkładana kalendarzowo na miesiące, a stan zaawansowania " +
  "przyjmuje się na koniec miesiąca rozliczeniowego. To narzędzie do planowania, nie podstawa rozliczeń. " +
  "Faktyczne wpływy od kontrahentów (FV i zapłaty) → moduł „Wpływy od kontrahentów”.";

// Ciągła oś miesięcy "YYYY-MM" od najwcześniejszego do najpóźniejszego klucza.
// Miesiące bez sprzedaży MUSZĄ być widoczne jako zera — inaczej wykres ściskałby
// przerwy w robocie i krzywa S kłamałaby o tempie sprzedaży.
function osMiesiecy(klucze) {
  const posort = Array.from(new Set(klucze || [])).filter(Boolean).sort();
  if (posort.length === 0) return [];
  const [r0, m0] = posort[0].split("-").map(Number);
  const [r1, m1] = posort[posort.length - 1].split("-").map(Number);
  const wynik = [];
  let r = r0, m = m0;
  // zabezpieczenie przed pętlą w nieskończoność przy uszkodzonych danych
  for (let i = 0; i < 1200 && (r < r1 || (r === r1 && m <= m1)); i++) {
    wynik.push(`${r}-${String(m).padStart(2, "0")}`);
    m += 1;
    if (m > 12) { m = 1; r += 1; }
  }
  return wynik;
}

// Etykieta miesiąca na oś/nagłówek kolumny: "03.26".
function etykietaMiesiaca(klucz) {
  const [rok, m] = klucz.split("-");
  return `${m}.${rok.slice(2)}`;
}

// Zbiorczy cashflow wszystkich inwestycji.
//  raporty  — lekka lista z listaWszystkichRaportow() (zawiera harmonogram),
//  projekty — aktywne + nieaktywne z dopisanym polem `aktywna`.
// Zwraca { inwestycje: [...], bezRaportu: [...] } — filtrowanie zakresem i rokiem
// robi dopiero przekrojCashflowu(), żeby przełączniki w widoku nie odpytywały bazy.
function cashflowGlobalny({ raporty, projekty }) {
  const projMap = Object.fromEntries((projekty || []).map((p) => [p.id, p]));
  const wgProjektu = {};
  for (const r of (raporty || [])) {
    if (!r.projekt_id) continue;
    (wgProjektu[r.projekt_id] ||= []).push(r);
  }

  const inwestycje = [];
  for (const [projektId, lista] of Object.entries(wgProjektu)) {
    const ostatni = najnowszyRaport(lista);
    const h = Array.isArray(ostatni?.harmonogram) ? ostatni.harmonogram : [];
    const p = projMap[projektId];
    const macierz = macierzCashflow(h);
    const komorki = macierz.sumaMies;                       // { "YYYY-MM": kwota }
    const kwotaUmowy = sumaWartosciUmowy(h);
    const wykonana = wykonanaSprzedaz(h);
    inwestycje.push({
      klucz: projektId,
      nazwa: p?.nazwa || ostatni?.nazwaProjektu || "(nieznana inwestycja)",
      // brak wiersza w tabeli projekty (np. skasowany) traktujemy jak inwestycję w toku
      wToku: p ? p.aktywna !== false : true,
      wstrzymana: !!p?.wstrzymana,
      liczbaRaportow: lista.length,
      numer: ostatni?.numer ?? null,
      dataRaportu: ostatni?.data_opracowania || ostatni?.okres_do || null,
      kwotaUmowy,
      wykonana,
      postep: kwotaUmowy > 0 ? Math.round((wykonana / kwotaUmowy) * 100) : null,
      komorki,
      zadania: macierz.zadania,
      // kwota wpisana bez kompletu dat nie wchodzi do rozkładu miesięcznego —
      // taka inwestycja zaniża oś czasu i trzeba ją pokazać osobno
      rozlozone: macierz.koniecNaras,
      rozjazd: macierz.rozjazd,
      brakKwot: !(kwotaUmowy > 0),
    });
  }

  // Inwestycje bez ani jednego raportu — nie mają jak trafić do cashflow,
  // ale zarząd musi wiedzieć, że ich w sumie NIE MA.
  const bezRaportu = (projekty || [])
    .filter((p) => !wgProjektu[p.id])
    .map((p) => ({ klucz: p.id, nazwa: p.nazwa, wToku: p.aktywna !== false, wstrzymana: !!p.wstrzymana }));

  return { inwestycje, bezRaportu };
}

// Przekrój do wyświetlenia: zakres inwestycji + zawężenie do roku.
// Narastające liczymy zawsze od POCZĄTKU CAŁEJ OSI (nie od stycznia wybranego
// roku) — filtr roku przycina tylko widoczne kolumny, więc „narastająco" nadal
// odpowiada na pytanie „ile łącznie sprzedaliśmy do tego miesiąca".
function przekrojCashflowu(dane, { tylkoWToku, rok }) {
  const wiersze = (dane?.inwestycje || [])
    .filter((i) => (tylkoWToku ? i.wToku : true))
    .sort((a, b) => (b.kwotaUmowy - a.kwotaUmowy) || a.nazwa.localeCompare(b.nazwa, "pl"));

  const osPelna = osMiesiecy(wiersze.flatMap((i) => Object.keys(i.komorki)));
  const sumaMies = {};
  for (const i of wiersze) {
    for (const [k, v] of Object.entries(i.komorki)) sumaMies[k] = (sumaMies[k] || 0) + v;
  }
  const sumaNaras = {};
  let bieg = 0;
  for (const k of osPelna) { bieg += (sumaMies[k] || 0); sumaNaras[k] = bieg; }

  const lata = Array.from(new Set(osPelna.map((k) => k.slice(0, 4)))).sort();
  const widoczne = rok && rok !== "wszystkie" ? osPelna.filter((k) => k.startsWith(`${rok}-`)) : osPelna;
  const miesiace = widoczne.map((k) => ({ klucz: k, etykieta: etykietaMiesiaca(k), rok: k.slice(0, 4) }));

  const sumaUmow = wiersze.reduce((s, i) => s + i.kwotaUmowy, 0);
  const sumaWykonana = wiersze.reduce((s, i) => s + i.wykonana, 0);

  return {
    wiersze, miesiace, osPelna, sumaMies, sumaNaras, lata,
    sumaUmow, sumaWykonana,
    // rozłożone kalendarzowo (bez kwot bez dat) — do wykrycia luki w danych
    sumaRozlozona: osPelna.length ? sumaNaras[osPelna[osPelna.length - 1]] : 0,
    // wiersze do tabeli cashflow: tylko te, które realnie coś wnoszą do osi
    zKwotami: wiersze.filter((i) => Object.keys(i.komorki).length > 0),
    bezCashflowu: wiersze.filter((i) => Object.keys(i.komorki).length === 0),
    bezRaportu: (dane?.bezRaportu || []).filter((p) => (tylkoWToku ? p.wToku : true)),
  };
}

// Plan sprzedaży narastająco „na dziś" — pełne miesiące zamknięte + bieżący
// miesiąc proporcjonalnie do dni, które już minęły. Proporcja dzienna jest
// dokładnie tym samym modelem, którym rozkładamy kwoty (rozlozKalendarzowo),
// więc porównanie z wykonaną sprzedażą jest uczciwe.
function planNaDzis(sumaMies, dzis) {
  const [rok, mies, dzien] = (dzis || dzisISO()).split("-").map(Number);
  const biezacy = `${rok}-${String(mies).padStart(2, "0")}`;
  const dniWMies = new Date(rok, mies, 0).getDate();
  let suma = 0;
  for (const [k, v] of Object.entries(sumaMies || {})) {
    if (k < biezacy) suma += v;
    else if (k === biezacy) suma += v * (dzien / dniWMies);
  }
  return suma;
}

// Kwota w skrócie zarządczym: 12,4 mln / 830 tys / 512 zł.
function fmtSkrot(n) {
  const v = Math.round(Math.abs(n || 0));
  const znak = (n || 0) < 0 ? "−" : "";
  if (v >= 1e6) return `${znak}${(v / 1e6).toFixed(1).replace(".", ",").replace(/,0$/, "")} mln`;
  if (v >= 1e4) return `${znak}${Math.round(v / 1e3)} tys`;
  return `${znak}${v.toLocaleString("pl-PL")}`;
}

// Macierz cashflow: zadania × miesiące, żółte tło komórek z kwotą, sumy na dole.
// fmtZ — formatowanie kwoty (pełne zł, spacje jako separator tysięcy).
function MacierzCashflow({ dane }) {
  if (!dane || dane.zadania.length === 0 || dane.miesiace.length === 0) return null;
  const { miesiace, zadania, sumaMies, sumaNaras, sumaCalosc, dataMin, dataMax, koniecNaras, rozjazd } = dane;
  const fmtZ = (n) => n ? Math.round(n).toLocaleString("pl-PL") : "";
  const thBase = { padding: "5px 6px", border: "1px solid #D9D6CE", fontSize: 10, whiteSpace: "nowrap" };
  const thOpis = { ...thBase, background: C.czarny, color: C.zolty, textAlign: "left" };
  const thMies = { ...thBase, background: "#3A3A3A", color: "#FFF", textAlign: "right" };
  const tdBase = { padding: "4px 6px", border: "1px solid #E6E3DB", fontSize: 10 };

  return (
    <div className="tabela-scroll-own" style={{ width: "100%", overflowX: "auto" }}>
      <table style={{ borderCollapse: "collapse", minWidth: 640, width: "100%" }}>
        <thead>
          <tr>
            <th style={{ ...thOpis, position: "sticky", left: 0 }}>Zadanie</th>
            <th style={{ ...thOpis, textAlign: "right" }}>Kwota netto</th>
            <th style={{ ...thOpis, textAlign: "center" }}>Start</th>
            <th style={{ ...thOpis, textAlign: "center" }}>Koniec</th>
            {miesiace.map((m) => <th key={m.klucz} style={thMies}>{m.etykieta}</th>)}
          </tr>
        </thead>
        <tbody>
          {zadania.map((z, i) => (
            <tr key={i}>
              <td style={{ ...tdBase, textAlign: "left" }}>{z.nazwa}</td>
              <td style={{ ...tdBase, textAlign: "right" }}>{fmtZ(z.kwota)}</td>
              <td style={{ ...tdBase, textAlign: "center", color: C.szary }}>{z.start ? fmtPL(z.start) : "—"}</td>
              <td style={{ ...tdBase, textAlign: "center", color: C.szary }}>{z.koniec ? fmtPL(z.koniec) : "—"}</td>
              {miesiace.map((m) => {
                const v = z.komorki[m.klucz];
                return <td key={m.klucz} style={{ ...tdBase, textAlign: "right", background: v ? "#FFF9E6" : "transparent" }}>{v ? fmtZ(v) : "–"}</td>;
              })}
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td style={{ ...tdBase, textAlign: "left", fontWeight: 700, background: "#F3F0E8", border: "1px solid #C9C6BE" }}>RAZEM miesięcznie</td>
            <td style={{ ...tdBase, textAlign: "right", fontWeight: 700, background: "#F3F0E8", border: "1px solid #C9C6BE" }}>{fmtZ(sumaCalosc)}</td>
            <td colSpan={2} style={{ background: "#F3F0E8", border: "1px solid #C9C6BE" }}></td>
            {miesiace.map((m) => <td key={m.klucz} style={{ ...tdBase, textAlign: "right", fontWeight: 700, background: "#F3F0E8", border: "1px solid #C9C6BE" }}>{fmtZ(sumaMies[m.klucz])}</td>)}
          </tr>
          <tr>
            <td style={{ ...tdBase, textAlign: "left", fontWeight: 700, background: C.zolty, color: C.czarny, border: "1px solid #C9C6BE" }}>Narastająco</td>
            <td colSpan={3} style={{ background: C.zolty, border: "1px solid #C9C6BE" }}></td>
            {miesiace.map((m) => <td key={m.klucz} style={{ ...tdBase, textAlign: "right", fontWeight: 700, background: C.zolty, color: C.czarny, border: "1px solid #C9C6BE" }}>{fmtZ(sumaNaras[m.klucz])}</td>)}
          </tr>
        </tfoot>
      </table>
      {rozjazd && (
        <div style={{ marginTop: 8, padding: "8px 12px", background: "#FBECEA", border: "1px solid #E0B4B4", borderRadius: 6, fontSize: 12, color: "#B22222" }}>
          ⚠ Suma wartości umowy ({fmtZ(sumaCalosc)} zł) różni się od sumy narastającej cashflow ({fmtZ(koniecNaras)} zł).
          Prawdopodobnie któreś zadanie ma wpisaną kwotę bez kompletu dat (start/koniec) — taka kwota nie trafia do rozkładu miesięcznego. Uzupełnij daty, aby sumy się zgadzały.
        </div>
      )}
    </div>
  );
}

// Wykres cashflow: słupki miesięczne (żółte) + linia skumulowana (czarna, krzywa S).
// Czysty SVG — pewny w druku PDF. Skalowanie do liczby miesięcy.
function WykresCashflow({ wiersze }) {
  if (!wiersze || wiersze.length === 0) return null;
  const W = 720, H = 240, mL = 8, mR = 8, mT = 16, mB = 44;
  const pole = { x: mL, y: mT, w: W - mL - mR, h: H - mT - mB };
  const n = wiersze.length;
  const maxMies = Math.max(...wiersze.map((w) => w.kwota), 1);
  const maxSkum = Math.max(...wiersze.map((w) => w.skumulowana), 1);
  const bw = pole.w / n;                       // szerokość slotu miesiąca
  const slupW = Math.min(bw * 0.6, 48);        // szerokość słupka
  const fmtK = (n) => {
    if (n >= 1e6) return (n / 1e6).toFixed(1).replace(".0", "") + " mln";
    if (n >= 1e3) return Math.round(n / 1e3) + " tys";
    return String(Math.round(n));
  };
  // punkty linii skumulowanej
  const punkty = wiersze.map((w, i) => {
    const cx = pole.x + bw * i + bw / 2;
    const cy = pole.y + pole.h - (w.skumulowana / maxSkum) * pole.h;
    return [cx, cy];
  });
  const linia = punkty.map((p, i) => `${i === 0 ? "M" : "L"}${p[0].toFixed(1)},${p[1].toFixed(1)}`).join(" ");
  // pokazuj co którą etykietę osi X, gdy dużo miesięcy
  const krokEt = n > 14 ? Math.ceil(n / 12) : 1;

  return (
    <svg viewBox={`0 0 ${W} ${H}`} style={{ width: "100%", height: "auto", display: "block" }} preserveAspectRatio="xMidYMid meet">
      {/* linia bazowa */}
      <line x1={pole.x} y1={pole.y + pole.h} x2={pole.x + pole.w} y2={pole.y + pole.h} stroke="#E0DDD4" strokeWidth="1" />
      {/* słupki miesięczne */}
      {wiersze.map((w, i) => {
        const h = (w.kwota / maxMies) * pole.h;
        const x = pole.x + bw * i + (bw - slupW) / 2;
        const y = pole.y + pole.h - h;
        return <rect key={i} x={x.toFixed(1)} y={y.toFixed(1)} width={slupW.toFixed(1)} height={Math.max(h, 0).toFixed(1)} fill="#FBC707" rx="2" />;
      })}
      {/* linia skumulowana */}
      <path d={linia} fill="none" stroke="#1A1A1A" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />
      {punkty.map((p, i) => <circle key={i} cx={p[0].toFixed(1)} cy={p[1].toFixed(1)} r="3" fill="#1A1A1A" />)}
      {/* etykiety osi X */}
      {wiersze.map((w, i) => (i % krokEt === 0) ? (
        <text key={i} x={(pole.x + bw * i + bw / 2).toFixed(1)} y={H - 26} textAnchor="middle" fontSize="10" fill="#6B6B6B">{w.etykieta}</text>
      ) : null)}
      {/* etykieta wartości końcowej skumulowanej */}
      {punkty.length > 0 && (
        <text x={punkty[punkty.length - 1][0].toFixed(1)} y={(punkty[punkty.length - 1][1] - 8).toFixed(1)} textAnchor="end" fontSize="10" fontWeight="700" fill="#1A1A1A">
          {fmtK(wiersze[wiersze.length - 1].skumulowana)} zł
        </text>
      )}
      {/* legenda */}
      <rect x={pole.x} y={H - 12} width="10" height="10" fill="#FBC707" rx="2" />
      <text x={pole.x + 14} y={H - 3} fontSize="10" fill="#6B6B6B">sprzedaż w miesiącu</text>
      <line x1={pole.x + 150} y1={H - 7} x2={pole.x + 168} y2={H - 7} stroke="#1A1A1A" strokeWidth="2" />
      <text x={pole.x + 172} y={H - 3} fontSize="10" fill="#6B6B6B">narastająco</text>
    </svg>
  );
}

const PODSUMOWANIE_OPCJE = [
  "Aktualny stan zaawansowania robót nie powoduje zagrożenia terminu zakończenia budowy.",
  "Aktualny stan zaawansowania budowy powoduje zagrożenie w dotrzymaniu terminu zakończenia budowy.",
];

const PUSTY_RAPORT = {
  projekt: "",
  numer: "1",
  okresOd: "",
  okresDo: "",
  dataOpracowania: "",
  adres: "",
  tytulZadania: "",
  rozpoczecie: "",
  zakonczenieRobot: "",
  pnu: "",
  pnuNieDotyczy: false,
  opracowal: "",
  infoOgolne: "",
  opoznienia: "",
  wykonawcy: "",
  przetargi: "",
  sprawyBudowy: "",
  sprawyInwestora: "",
  placBudowy: "",
  podsumowanie: PODSUMOWANIE_OPCJE[0],
  grafikaInwestycji: null, // {nazwa, dataUrl} — rendering/wizualizacja w nagłówku
  harmonogram: null, // inicjalizowane przy pierwszym użyciu (pustyHarmonogram)
  harmonogramObrazy: [], // [{nazwa, dataUrl}] — obrazy harmonogramu (np. wielostronicowy z MS Project)
  zdjecia: [], // {nazwa, dataUrl, opis}
};

/* ============================================================================
   WERSJA ROBOCZA (auto-zapis w przeglądarce)
   ---------------------------------------------------------------------------
   Chroni wpisaną treść przed utratą przy przypadkowym zamknięciu/odświeżeniu
   przeglądarki. Trzymamy CAŁY formularz (łącznie ze zdjęciami base64) w
   IndexedDB — w przeciwieństwie do localStorage nie ma tu limitu ~5 MB, więc
   zdjęcia też przeżywają. Jeden rekord („aktualny") = bieżąca, niezapisana praca.
   ========================================================================== */
const DRAFT_DB = "abyard_raporty";
const DRAFT_STORE = "wersje_robocze";
const DRAFT_KLUCZ = "aktualny";

function otworzDraftDB() {
  return new Promise((res, rej) => {
    if (typeof indexedDB === "undefined") { rej(new Error("brak IndexedDB")); return; }
    const req = indexedDB.open(DRAFT_DB, 1);
    req.onupgradeneeded = () => { const db = req.result; if (!db.objectStoreNames.contains(DRAFT_STORE)) db.createObjectStore(DRAFT_STORE); };
    req.onsuccess = () => res(req.result);
    req.onerror = () => rej(req.error);
  });
}
async function zapiszDraftIDB(dane) {
  const db = await otworzDraftDB();
  await new Promise((res, rej) => {
    const tx = db.transaction(DRAFT_STORE, "readwrite");
    tx.objectStore(DRAFT_STORE).put(dane, DRAFT_KLUCZ);
    tx.oncomplete = res; tx.onerror = () => rej(tx.error); tx.onabort = () => rej(tx.error);
  });
  db.close();
}
async function wczytajDraftIDB() {
  const db = await otworzDraftDB();
  const wynik = await new Promise((res, rej) => {
    const tx = db.transaction(DRAFT_STORE, "readonly");
    const r = tx.objectStore(DRAFT_STORE).get(DRAFT_KLUCZ);
    r.onsuccess = () => res(r.result || null); r.onerror = () => rej(r.error);
  });
  db.close();
  return wynik;
}
async function usunDraftIDB() {
  const db = await otworzDraftDB();
  await new Promise((res) => {
    const tx = db.transaction(DRAFT_STORE, "readwrite");
    tx.objectStore(DRAFT_STORE).delete(DRAFT_KLUCZ);
    tx.oncomplete = res; tx.onerror = res; tx.onabort = res;
  });
  db.close();
}
// Czy formularz ma treść wartą zapisania (żeby nie tworzyć pustej wersji roboczej)?
function maDraftTresc(f) {
  if (!f) return false;
  const teksty = ["projekt", "adres", "tytulZadania", "infoOgolne", "opoznienia", "wykonawcy", "przetargi", "sprawyBudowy", "sprawyInwestora", "placBudowy", "rozpoczecie", "zakonczenieRobot", "pnu", "okresOd", "okresDo"];
  if (teksty.some((k) => (f[k] || "").toString().replace(/<[^>]*>/g, "").trim().length > 0)) return true;
  if ((f.zdjecia || []).length || (f.harmonogramObrazy || []).length || f.grafikaInwestycji) return true;
  if (Array.isArray(f.harmonogram) && f.harmonogram.some((r) => r && (r.zadanie || r.start || r.koniec || r.rzecz || (r.proc !== "" && r.proc != null)))) return true;
  return false;
}

// Globalna paleta aplikacji — ujednolicona z abyard.com i z raportem:
// ciepła czerń + złocisty amber jako jedyny akcent, mono do etykiet/overline'ów.
const C = {
  zolty: "#F2A900",
  zoltyBright: "#FBC441",
  zoltyDeep: "#C8880B",
  czarny: "#0F0F0E",
  ink2: "#191917",
  grafit: "#232320",
  szary: "#6E6A62",
  szary2: "#9A958B",
  jasny: "#F4F3EF",
  bialy: "#FFFFFF",
  linia: "#E4E1D9",
  zoltyJasny: "#FFF6DF",
  czerwony: "#C0392B",
  zielony: "#1B7A3D",
  mono: "'AbyMono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
};

// Paleta PODGLĄDU RAPORTU (odwzorowuje dokładnie eksport PDF / abyard.com).
// Osobna od globalnej `C`, żeby zmiana designu raportu nie ruszała reszty
// aplikacji (nawigacja, formularze, panele).
const CR = {
  ink: "#0F0F0E", ink2: "#191917", gold: "#F2A900", goldBright: "#FBC441", goldDeep: "#C8880B",
  card: "#FFFFFF", line: "#E4E1D9", muted: "#6E6A62", muted2: "#9A958B",
  danger: "#C0392B", ok: "#1B7A3D", band: "#FFF6DF", callout: "#FFF8EC", foot: "#FBF3DF",
  mono: "'AbyMono', ui-monospace, 'SF Mono', Menlo, Consolas, monospace",
};

// Overline sekcji podglądu: „/ TYTUŁ" (mono, amber) + hairline + opcjonalny podpis.
function Overline({ tytul, idx }) {
  return (
    <div className="blokpdf-naglowek" style={{ display: "flex", alignItems: "flex-end", gap: 12, marginBottom: 10, breakAfter: "avoid", pageBreakAfter: "avoid", breakInside: "avoid", pageBreakInside: "avoid" }}>
      <div style={{ fontFamily: CR.mono, fontSize: 12.5, letterSpacing: "0.13em", color: CR.goldDeep, whiteSpace: "nowrap", flexShrink: 0 }}>
        <span style={{ color: CR.gold, fontWeight: 700 }}>/ </span>{String(tytul).toUpperCase()}
      </div>
      <div style={{ flex: 1, height: 1, background: CR.line, marginBottom: 5 }} />
      {idx && <div style={{ fontFamily: CR.mono, fontSize: 11, color: CR.muted2, flexShrink: 0, marginBottom: 1 }}>{idx}</div>}
    </div>
  );
}

// Nagłówek ekranu w języku abyard.com: mono eyebrow „/ X", wielki tytuł
// (Roboto Black) z opcjonalną złotą liczbą, podtytuł. Po prawej opcjonalne akcje.
function NaglowekEkranu({ eyebrow, tytul, num, sub, akcje }) {
  return (
    <div style={{ display: "flex", alignItems: "flex-end", justifyContent: "space-between", gap: 16, flexWrap: "wrap", marginBottom: 18 }}>
      <div style={{ minWidth: 0 }}>
        <div style={{ fontFamily: C.mono, fontSize: 11, letterSpacing: "0.16em", textTransform: "uppercase", color: C.zoltyDeep }}>
          <span style={{ color: C.zolty, fontWeight: 700 }}>/</span> {eyebrow}
        </div>
        <h1 style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontWeight: 900, fontSize: 30, letterSpacing: "-0.02em", color: C.czarny, margin: "6px 0 0", textWrap: "balance" }}>
          {tytul}{num != null && <span style={{ color: C.zolty }}> {num}</span>}
        </h1>
        {sub && <p style={{ color: C.szary, fontSize: 13.5, margin: "6px 0 0", lineHeight: 1.5 }}>{sub}</p>}
      </div>
      {akcje && <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center" }}>{akcje}</div>}
    </div>
  );
}

// Status jako chip-pigułka z kropką (mono, uppercase) — spójne z mockupem.
// wariant: "warn" (zagrożenie, czerwony) | "ok" (zielony) | "hold" (wstrzymana, bursztyn) | "neutral".
function Chip({ wariant = "neutral", children, title }) {
  const M = {
    warn: { kolor: C.czerwony, tlo: "#FBECEA" },
    ok: { kolor: C.zielony, tlo: "#E6F3EA" },
    hold: { kolor: "#B9791A", tlo: "#FBF0DC" },
    neutral: { kolor: C.szary, tlo: C.jasny },
  }[wariant] || { kolor: C.szary, tlo: C.jasny };
  return (
    <span title={title} style={{ display: "inline-flex", alignItems: "center", gap: 7, fontFamily: C.mono, fontSize: 10, letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: 700, padding: "5px 10px", borderRadius: 999, color: M.kolor, background: M.tlo, whiteSpace: "nowrap" }}>
      <span style={{ width: 7, height: 7, borderRadius: "50%", background: "currentColor", flexShrink: 0 }} />
      {children}
    </span>
  );
}

// Pasek postępu (zaawansowanie) — cienki, złoty; z opcjonalnym podpisem pod spodem.
function PasekPostepu({ proc, etykieta, szer = 120 }) {
  const p = Math.max(0, Math.min(100, Number(proc) || 0));
  const pelny = p >= 100;
  return (
    <div style={{ width: szer }}>
      <div style={{ height: 6, borderRadius: 3, background: C.linia, overflow: "hidden" }}>
        <div style={{ height: "100%", width: `${p}%`, background: pelny ? C.zielony : C.zolty }} />
      </div>
      {etykieta !== undefined && (
        <div style={{ fontFamily: C.mono, fontSize: 10, color: C.szary, marginTop: 4, display: "flex", justifyContent: "space-between" }}>
          <span>{etykieta}</span><span>{proc == null ? "—" : `${p}%`}</span>
        </div>
      )}
    </div>
  );
}

// Overline sekcji w panelach (mono „/ TYTUŁ", amber) — spójny z designem abyard.com.
function TytulSekcji({ children }) {
  return (
    <div style={secTitle}><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>{children}</div>
  );
}

// Przełącznik-pigułka (segmentowy) w stylu abyard.com: mono, uppercase, aktywny =
// ciemne tło + jasnozłoty tekst. opcje: [[wartosc, etykieta], ...].
function PigulkaPrzelacznik({ opcje, wartosc, onZmiana }) {
  return (
    <div style={{ display: "inline-flex", border: `1px solid ${C.linia}`, borderRadius: 999, overflow: "hidden", fontFamily: C.mono, fontSize: 10.5, letterSpacing: "0.06em", textTransform: "uppercase" }}>
      {opcje.map(([val, et]) => {
        const akt = wartosc === val;
        return (
          <button key={String(val)} onClick={() => onZmiana(val)}
            style={{ border: "none", background: akt ? C.czarny : C.bialy, color: akt ? C.zoltyBright : C.szary,
              fontWeight: akt ? 700 : 400, padding: "7px 13px", cursor: "pointer", fontFamily: "inherit", letterSpacing: "inherit", textTransform: "inherit" }}>
            {et}
          </button>
        );
      })}
    </div>
  );
}

// Wspólny pasek nawigacji — jeden dla wszystkich widoków (formularz, archiwum, panel).
// aktywny: "form" | "archiwum" | "cashflow" | "koordynacja-pm" | "admin".
// Zakładka panelu tylko dla admina.
// Ekran po zalogowaniu na konto, któremu admin nie nadał jeszcze roli.
function EkranOczekiwania({ email, onSprawdz }) {
  const [wyl, setWyl] = React.useState(false);
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.czarny, fontFamily: "'Segoe UI', system-ui, sans-serif", padding: 24 }}>
      <div style={{ background: C.bialy, borderRadius: 10, padding: "34px 36px", maxWidth: 460, width: "100%", boxShadow: "0 10px 40px rgba(0,0,0,0.35)" }}>
        <div style={{ fontFamily: C.mono, fontSize: 11, letterSpacing: "0.16em", textTransform: "uppercase", color: C.zoltyDeep }}>
          <span style={{ color: C.zolty, fontWeight: 700 }}>/</span> Abyard
        </div>
        <h1 style={{ fontWeight: 900, fontSize: 24, margin: "8px 0 12px", color: C.czarny }}>Oczekiwanie na nadanie uprawnień</h1>
        <p style={{ color: C.szary, fontSize: 14, lineHeight: 1.6, margin: "0 0 8px" }}>
          Konto <strong style={{ color: C.czarny }}>{email}</strong> zostało utworzone, ale administrator nie nadał mu jeszcze roli (PM, Księgowość lub Admin).
        </p>
        <p style={{ color: C.szary, fontSize: 14, lineHeight: 1.6, margin: "0 0 22px" }}>
          Do tego czasu dostęp do danych jest zablokowany. Skontaktuj się z Działem Realizacji, a po nadaniu uprawnień kliknij „Sprawdź ponownie”.
        </p>
        <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
          <button style={btnPrimary} onClick={onSprawdz}>Sprawdź ponownie</button>
          <button style={btnGhost} disabled={wyl} onClick={async () => { setWyl(true); try { await wyloguj(); } finally { setWyl(false); } }}>Wyloguj</button>
        </div>
      </div>
    </div>
  );
}

// Kontekst nawigacji: zakładka „Wpływy od kontrahentów” i tryb Księgowości
// bez przeciągania nowych propsów przez każdy widok, który renderuje pasek.
const NawCtx = React.createContext({ onWplywy: null, onNarada: null, ksiegowosc: false, handlowiec: false });

// 🔔 Powiadomienia push o wpłatach (per urządzenie). PM: wpłaty na jego kontraktach,
// admin: wszystkie. Wysyłka: Edge Function `powiadomienia-push`.
function PrzyciskPowiadomien() {
  const [stan, setStan] = React.useState("?"); // ? | brak | ios | wl | wyl
  const [menu, setMenu] = React.useState(false);
  const [praca, setPraca] = React.useState(false);
  React.useEffect(() => {
    let zyje = true;
    (async () => {
      if (pushWymagaInstalacji()) return setStan("ios");
      if (!pushObslugiwany()) return setStan("brak");
      navigator.serviceWorker.getRegistration().then((r) => r && r.update()).catch(() => {});
      const sub = await pushBiezacaSubskrypcja().catch(() => null);
      if (zyje) setStan(sub && Notification.permission === "granted" ? "wl" : "wyl");
    })();
    return () => { zyje = false; };
  }, []);
  if (stan === "?" || stan === "brak") return null;

  const robi = async (fn) => { setPraca(true); try { await fn(); } catch (e) { console.error(e); window.alert(e.message || String(e)); } finally { setPraca(false); } };
  const wlacz = () => robi(async () => {
    await wlaczPowiadomienia(); setStan("wl");
    const w = await testPowiadomienia().catch(() => null);
    window.alert(`Powiadomienia o wpłatach włączone na tym urządzeniu.${w?.wyslane ? " Wysłałem powiadomienie testowe." : ""}`);
  });
  const klik = () => {
    if (stan === "ios") return window.alert("Na iPhonie powiadomienia działają tylko w aplikacji dodanej do ekranu początkowego:\nSafari → Udostępnij → „Do ekranu początkowego”, potem otwórz aplikację z ikony i włącz powiadomienia.");
    if (stan === "wyl") return wlacz();
    setMenu((m) => !m);
  };
  const wl = stan === "wl";
  const mBtn = { display: "block", width: "100%", textAlign: "left", background: "transparent", border: "none", color: C.czarny, padding: "8px 12px", fontSize: 13, cursor: "pointer" };
  return (
    <span style={{ position: "relative" }}>
      <button onClick={klik} disabled={praca} title={wl ? "Powiadomienia o wpłatach: włączone na tym urządzeniu" : "Włącz powiadomienia o wpłatach od klientów"}
        style={{ background: "transparent", color: wl ? C.zolty : "#8A867E", fontFamily: C.mono, border: `1px solid ${wl ? C.zolty : "rgba(255,255,255,0.12)"}`, padding: "6px 10px", borderRadius: 4, fontSize: 10.5, cursor: "pointer", whiteSpace: "nowrap" }}>
        {praca ? "…" : wl ? "🔔 Powiadomienia wł." : "🔕 Włącz powiadomienia"}
      </button>
      {menu && wl && (
        <span style={{ position: "absolute", right: 0, top: "calc(100% + 6px)", background: C.bialy, borderRadius: 6, boxShadow: "0 6px 24px rgba(0,0,0,0.25)", minWidth: 220, zIndex: 30, padding: "4px 0", display: "block" }}>
          <span style={{ display: "block", padding: "8px 12px", fontSize: 12, color: C.szary }}>Powiadomienia o wpłatach są włączone na tym urządzeniu.</span>
          <button style={mBtn} onClick={() => { setMenu(false); robi(async () => { const w = await testPowiadomienia();
                const szcz = (w?.wyniki || []).map((x) => `${x.host.replace(/^.*?\.(\w+\.\w+)$/, "$1")}: ${x.kod ?? "?"}${x.blad ? " " + x.blad : ""}`).join("\n");
                window.alert((w?.wyslane ? `Wysłano powiadomienie testowe na ${w.wyslane} z ${w.urzadzenia} urządzeń.` : "Nie udało się wysłać — wyłącz i włącz powiadomienia ponownie.") + (szcz ? "\n\n" + szcz : "")); }); }}>Wyślij test</button>
          <button style={{ ...mBtn, color: C.czerwony }} onClick={() => { setMenu(false); robi(async () => { await wylaczPowiadomienia(); setStan("wyl"); }); }}>Wyłącz na tym urządzeniu</button>
        </span>
      )}
    </span>
  );
}

function PasekNawigacji({ aktywny, jestAdmin, email, onForm, onArchiwum, onCashflow, onKoordynacja, onAdmin, onWyloguj }) {
  const { onWplywy, onNarada, ksiegowosc: ksieg, handlowiec } = React.useContext(NawCtx);
  // Handlowiec widzi tylko Wpływy i Naradę — w pasku jak Księgowość (bez raportów i panelu).
  const ksiegowosc = ksieg || handlowiec;
  // Telefon: zakładki chowają się pod przyciskiem „☰ Menu” (CSS: .nav-mob-btn / .nav-lista).
  const [menu, setMenu] = React.useState(false);
  const etykiety = { form: "Generator", archiwum: "Archiwum raportów", cashflow: "Harmonogram finansowy", wplywy: "Wpływy od kontrahentów", narada: "Narada", "koordynacja-pm": "Kto co prowadzi", admin: "Panel admina" };
  const zakl = (kod, etykieta, onClick) => {
    const akt = aktywny === kod;
    return (
      <button onClick={() => { setMenu(false); onClick && onClick(); }}
        style={{ background: akt ? C.zolty : "transparent", color: akt ? "#161512" : "#CFCCC5",
          border: `1px solid ${akt ? C.zolty : "rgba(255,255,255,0.12)"}`, padding: "8px 13px", borderRadius: 4,
          fontWeight: akt ? 700 : 400, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase",
          fontFamily: C.mono, cursor: "pointer" }}>
        {etykieta}
      </button>
    );
  };
  return (
    <header className="nav-pasek" style={{ background: C.czarny, padding: 0, position: "sticky", top: 0, zIndex: 20 }}>
      <div className="nav-wnetrze" style={{ maxWidth: 1080, margin: "0 auto", padding: "14px 24px", display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, flexWrap: "wrap" }}>
        <div style={{ display: "flex", alignItems: "baseline", gap: 2 }}>
          <span style={{ color: C.zolty, fontWeight: 800, fontSize: 26, letterSpacing: -0.5 }}>/</span>
          <span style={{ color: C.bialy, fontWeight: 800, fontSize: 24, letterSpacing: 0.5 }}>Abyard</span>
        </div>
        <button className="nav-mob-btn" onClick={() => setMenu((m) => !m)} aria-expanded={menu} aria-label="Menu"
          style={{ display: "none", alignItems: "center", gap: 8, background: "transparent", color: C.zolty, border: `1px solid ${C.zolty}`, borderRadius: 4, padding: "8px 12px", fontFamily: C.mono, fontSize: 11, letterSpacing: "0.06em", textTransform: "uppercase", cursor: "pointer", maxWidth: "62vw" }}>
          <span style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{etykiety[aktywny] || "Menu"}</span>
          <span style={{ fontSize: 15, lineHeight: 1 }}>{menu ? "✕" : "☰"}</span>
        </button>
        <div className={`nav-lista${menu ? " otwarte" : ""}`} style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
          {!ksiegowosc && zakl("form", "Generator", onForm)}
          {!ksiegowosc && zakl("archiwum", "Archiwum raportów", onArchiwum)}
          {!ksiegowosc && onCashflow && zakl("cashflow", "Harmonogram finansowy", onCashflow)}
          {onWplywy && zakl("wplywy", "Wpływy od kontrahentów", onWplywy)}
          {(!ksiegowosc || handlowiec) && onNarada && zakl("narada", "Narada", onNarada)}
          {!handlowiec && onKoordynacja && zakl("koordynacja-pm", "Kto co prowadzi", onKoordynacja)}
          {!ksiegowosc && jestAdmin && zakl("admin", "Panel admina", onAdmin)}
          <span className="nav-email" style={{ color: "#8A867E", fontFamily: C.mono, fontSize: 11, display: "flex", alignItems: "center", gap: 8, marginLeft: 4 }}>
            {email}
            {jestAdmin && <span style={{ background: C.zolty, color: "#161512", fontWeight: 700, fontSize: 9, letterSpacing: "0.06em", padding: "2px 6px", borderRadius: 3 }}>ADMIN</span>}
            {ksiegowosc && <span style={{ background: C.zolty, color: "#161512", fontWeight: 700, fontSize: 9, letterSpacing: "0.06em", padding: "2px 6px", borderRadius: 3 }}>{handlowiec ? "HANDLOWIEC B2C" : "KSIĘGOWOŚĆ"}</span>}
          </span>
          {!ksiegowosc && <PrzyciskPowiadomien />}
          <button onClick={onWyloguj}
            style={{ background: "transparent", color: "#8A867E", fontFamily: C.mono, border: `1px solid rgba(255,255,255,0.12)`, padding: "6px 12px", borderRadius: 4, fontSize: 10.5, cursor: "pointer" }}>
            Wyloguj
          </button>
        </div>
      </div>
    </header>
  );
}


function dzisISO() {
  return new Date().toISOString().slice(0, 10);
}
function fmtPL(iso) {
  if (!iso) return "";
  const [y, m, d] = iso.split("-");
  return `${d}.${m}.${y}`;
}

// Usuwa POGRUBIENIE z HTML pola rich-text (zachowuje kursywę, podkreślenie, treść).
// Pogrubienie w formularzu oznacza „nowe informacje w tym raporcie" — przy wczytaniu
// poprzedniego raportu (baza nowego) odziedziczona treść nie jest już „nowa", więc
// pogrubienia znikają; PM pogrubia dopiero to, co dopisze w bieżącym raporcie.
function usunPogrubienie(html) {
  if (!html || typeof document === "undefined") return html || "";
  const div = document.createElement("div");
  div.innerHTML = html;
  // rozwiń znaczniki <b>/<strong> (zostaw ich zawartość)
  div.querySelectorAll("b, strong").forEach((el) => {
    const rodzic = el.parentNode;
    while (el.firstChild) rodzic.insertBefore(el.firstChild, el);
    rodzic.removeChild(el);
  });
  // usuń font-weight z inline-styli (np. <span style="font-weight:bold">)
  div.querySelectorAll("[style]").forEach((el) => {
    if (/font-weight/i.test(el.getAttribute("style") || "")) {
      el.style.fontWeight = "";
      if (!(el.getAttribute("style") || "").trim()) el.removeAttribute("style");
    }
  });
  return div.innerHTML;
}

// ---- Automatyczna kompresja obrazu: skaluje do max `maxWymiar` px i koduje JPEG.
// Zwraca Promise<{ dataUrl, plik, w, h }>:
//   dataUrl — do podglądu, plik — SKOMPRESOWANY File do uploadu (kluczowe: do Storage
//   idzie wersja lekka, nie oryginał 4000 px / 3–4 MB, który rozdymał bazę i PDF-y).
function kompresujObraz(file, maxWymiar = 1440, jakosc = 0.7) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error("nie udało się odczytać pliku"));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("nie udało się wczytać obrazu (uszkodzony lub nieobsługiwany plik)"));
      img.onload = () => {
        let { width, height } = img;
        if (width > maxWymiar || height > maxWymiar) {
          if (width >= height) {
            height = Math.round((height * maxWymiar) / width);
            width = maxWymiar;
          } else {
            width = Math.round((width * maxWymiar) / height);
            height = maxWymiar;
          }
        }
        const canvas = document.createElement("canvas");
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext("2d");
        // białe tło (gdyby źródłem był PNG z przezroczystością — JPEG nie ma alfy)
        ctx.fillStyle = "#FFFFFF";
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(img, 0, 0, width, height);
        const nazwaJpg = String(file.name || "obraz").replace(/\.[^.]+$/, "") + ".jpg";
        let dataUrl;
        try { dataUrl = canvas.toDataURL("image/jpeg", jakosc); }
        catch { resolve({ dataUrl: reader.result, plik: file, w: width, h: height }); return; }
        // Plik do uploadu z tego samego canvasu (toBlob — bez ponownego kodowania base64).
        try {
          canvas.toBlob((blob) => {
            const plik = blob ? new File([blob], nazwaJpg, { type: "image/jpeg" }) : file;
            resolve({ dataUrl, plik, w: width, h: height });
          }, "image/jpeg", jakosc);
        } catch {
          resolve({ dataUrl, plik: file, w: width, h: height });
        }
      };
      img.src = reader.result;
    };
    reader.readAsDataURL(file);
  });
}

function nazwaPliku(f) {
  const num = String(f.numer).padStart(3, "0");
  const proj = (f.projekt || "RAPORT").replace(/[^\p{L}\p{N}_-]+/gu, "_");
  return `RAPORT_NR_${num}_-_${proj}_-_${f.dataOpracowania}`;
}

/* ============================================================================
   EKSPORT „DLA INWESTORA" — sam HARMONOGRAM + CASHFLOW do pliku .xlsx
   ----------------------------------------------------------------------------
   Wydzielony, lekki załącznik do maila (bez opisów, zdjęć, oceny PM). Dwa
   arkusze:
     „Harmonogram" — pozycje ZZK z datami, %, opóźnieniem i (gdy jest) wartością
                     umowy; podpozycje jako wcięte wiersze; wiersz podsumowania.
     „Cashflow"    — macierz zadania × miesiące (rozkład sprzedaży) + sumy
                     miesięczne i narastająco (krzywa S). Arkusz pomijany, gdy
                     w harmonogramie nie ma żadnych kwot.
   Kwoty i daty są prawdziwymi liczbami/datami Excela — inwestor może na nich
   liczyć i filtrować. Formatowanie w barwach marki (żółty/czerń) — patrz xlsx.js.
========================================================================== */

// Nazwa pliku eksportu (bez rozszerzenia).
function nazwaPlikuEksportu(f) {
  const proj = (f.projekt || "inwestycja").replace(/[^\p{L}\p{N}_-]+/gu, "_");
  return `Harmonogram_finansowy_-_${proj}_-_${f.dataOpracowania || dzisISO()}`;
}

// Komórki-pomocniki (skrót zapisu).
const _txt = (v, s) => ({ v, t: "s", s });
const _num = (v, s) => ({ v, t: "n", s });
const _dat = (v, s) => (v ? { v, t: "d", s } : { v: "—", t: "s", s: STYLE.TEKST_SZARY });

// Arkusz „Harmonogram": pozycje główne + podpozycje + wiersz podsumowania.
function arkuszHarmonogram(form, maKwoty) {
  const h = form.harmonogram || [];
  const ref = form.dataOpracowania;
  const naglowki = ["Lp.", "Zadanie", "Start (umowa)", "Koniec (umowa)", "Koniec (prognoza/rzecz.)", "% wyk.", "Opóźnienie (dni)"];
  const kolumny = [{ szer: 6 }, { szer: 46 }, { szer: 14 }, { szer: 14 }, { szer: 18 }, { szer: 8 }, { szer: 14 }];
  if (maKwoty) { naglowki.push("Wartość umowy (zł)"); kolumny.push({ szer: 18 }); }
  const nKol = naglowki.length;

  const wiersze = [];
  // Blok tytułowy
  wiersze.push([_txt(`Harmonogram budowy — ${form.projekt || "inwestycja"}`, STYLE.TYTUL)]);
  wiersze.push([_txt(`Raport nr ${form.numer} · stan na ${fmtPL(ref) || "—"}${form.adres ? " · " + form.adres : ""}`, STYLE.PODPIS)]);
  wiersze.push([]); // odstęp
  wiersze.push(naglowki.map((t) => _txt(t, STYLE.NAGL_CIEMNY)));

  const wierszPozycji = (lp, nazwa, ef, kwota, glowny) => {
    const dni = opoznienieDni(ef, ref);
    const stylTekst = glowny ? STYLE.TEKST_POGR : STYLE.TEKST;
    const r = [
      glowny ? _num(lp, STYLE.TEKST_SRODEK) : _txt(lp, STYLE.TEKST_SZARY),
      _txt(glowny ? nazwa : "    " + nazwa, stylTekst),
      _dat(ef.start, STYLE.DATA),
      _dat(ef.koniec, STYLE.DATA),
      _dat(ef.rzecz, STYLE.DATA),
      ef.proc !== "" && ef.proc != null ? _num(Number(ef.proc), STYLE.PROCENT) : _txt("—", STYLE.TEKST_SZARY),
      dni > 0 ? _num(dni, STYLE.TEKST_SRODEK) : _txt("—", STYLE.TEKST_SZARY),
    ];
    if (maKwoty) r.push(kwota > 0 ? _num(Math.round(kwota), STYLE.LICZBA_ZL) : _txt("—", STYLE.TEKST_SZARY));
    return r;
  };

  h.forEach((w, i) => {
    const ef = efektywnyWiersz(w);
    wiersze.push(wierszPozycji(i + 1, w.zadanie || "—", ef, kwotaZadania(w), true));
    const pod = Array.isArray(w.pod) ? w.pod : [];
    pod.forEach((p, j) => {
      if (!(p && (p.zadanie || p.start || p.koniec || p.rzecz || p.proc || p.kwota))) return;
      const efp = { start: p.start || "", koniec: p.koniec || "", rzecz: p.rzecz || "", proc: p.proc };
      wiersze.push(wierszPozycji(`${i + 1}.${j + 1}`, p.zadanie || "(podpozycja)", efp, parseFloat(p.kwota) || 0, false));
    });
  });

  // Podsumowanie
  const starty = [], konce = [];
  for (const w of h) { const ef = efektywnyWiersz(w); if (ef.start) starty.push(ef.start); const k = ef.rzecz || ef.koniec; if (k) konce.push(k); }
  const dataMin = starty.sort()[0] || "";
  const dataMax = konce.sort()[konce.length - 1] || "";
  const opoz = opoznienieInwestycji(h, ref);
  const stopka = [
    _txt("Σ", STYLE.STOPKA_TEKST),
    _txt(`PODSUMOWANIE (${h.length} zadań)`, STYLE.STOPKA_TEKST),
    _txt(dataMin ? fmtPL(dataMin) : "—", STYLE.STOPKA_TEKST),
    { s: STYLE.STOPKA_TEKST },
    _txt(dataMax ? fmtPL(dataMax) : "—", STYLE.STOPKA_TEKST),
    (() => { const sp = sredniPostep(h); return sp == null ? { s: STYLE.STOPKA_TEKST } : _txt(`${sp}%`, STYLE.STOPKA_TEKST); })(),
    _txt(opoz ? (opoz.dni > 0 ? `${opoz.dni} dni` : "brak") : "—", STYLE.STOPKA_TEKST),
  ];
  if (maKwoty) stopka.push(_num(Math.round(sumaWartosciUmowy(h)), STYLE.STOPKA_ZL));
  wiersze.push(stopka);

  return {
    nazwa: "Harmonogram",
    kolumny,
    zamrozenie: { wiersze: 4 },
    scalenia: [`${adres(1, 1)}:${adres(nKol, 1)}`, `${adres(1, 2)}:${adres(nKol, 2)}`],
    wiersze,
  };
}

// Arkusz „Cashflow": macierz zadania × miesiące + sumy (miesięcznie, narastająco).
function arkuszCashflow(form, macierz) {
  const { miesiace, zadania, sumaMies, sumaNaras, sumaCalosc } = macierz;
  const nKol = 4 + miesiace.length;

  const kolumny = [{ szer: 42 }, { szer: 16 }, { szer: 13 }, { szer: 13 }, ...miesiace.map(() => ({ szer: 11 }))];

  const wiersze = [];
  wiersze.push([_txt(`Harmonogram finansowy — ${form.projekt || "inwestycja"}`, STYLE.TYTUL)]);
  wiersze.push([_txt(`Raport nr ${form.numer} · stan na ${fmtPL(form.dataOpracowania) || "—"} · wartość umowy rozłożona kalendarzowo (netto)`, STYLE.PODPIS)]);
  wiersze.push([]);
  wiersze.push([
    _txt("Zadanie", STYLE.NAGL_CIEMNY),
    _txt("Kwota netto", STYLE.NAGL_CIEMNY),
    _txt("Start", STYLE.NAGL_CIEMNY),
    _txt("Koniec", STYLE.NAGL_CIEMNY),
    ...miesiace.map((m) => _txt(m.etykieta, STYLE.NAGL_MIES)),
  ]);

  for (const z of zadania) {
    wiersze.push([
      _txt(z.nazwa, STYLE.TEKST),
      _num(Math.round(z.kwota), STYLE.LICZBA_ZL),
      _dat(z.start, STYLE.DATA),
      _dat(z.koniec, STYLE.DATA),
      ...miesiace.map((m) => {
        const v = z.komorki[m.klucz];
        return v ? _num(Math.round(v), STYLE.LICZBA_ZOLTA) : { s: STYLE.LICZBA };
      }),
    ]);
  }

  // RAZEM miesięcznie
  wiersze.push([
    _txt("RAZEM miesięcznie", STYLE.STOPKA_TEKST),
    _num(Math.round(sumaCalosc), STYLE.STOPKA_ZL),
    { s: STYLE.STOPKA_TEKST }, { s: STYLE.STOPKA_TEKST },
    ...miesiace.map((m) => (sumaMies[m.klucz] ? _num(Math.round(sumaMies[m.klucz]), STYLE.STOPKA_LICZBA) : { s: STYLE.STOPKA_LICZBA })),
  ]);
  // Narastająco
  wiersze.push([
    _txt("Narastająco", STYLE.NARAST_TEKST),
    { s: STYLE.NARAST_TEKST }, { s: STYLE.NARAST_TEKST }, { s: STYLE.NARAST_TEKST },
    ...miesiace.map((m) => _num(Math.round(sumaNaras[m.klucz] || 0), STYLE.NARAST_LICZBA)),
  ]);

  return {
    nazwa: "Harmonogram finansowy",
    kolumny,
    zamrozenie: { wiersze: 4, kolumny: 4 },
    scalenia: [`${adres(1, 1)}:${adres(nKol, 1)}`, `${adres(1, 2)}:${adres(nKol, 2)}`],
    wiersze,
  };
}

// Buduje i pobiera plik .xlsx z harmonogramem (+ cashflow, gdy są kwoty).
function eksportHarmonogramCashflow(form) {
  const h = form.harmonogram || [];
  const maKwoty = harmonogramMaKwoty(h);
  const arkusze = [arkuszHarmonogram(form, maKwoty)];
  if (maKwoty) {
    const macierz = macierzCashflow(h);
    if (macierz.zadania.length && macierz.miesiace.length) arkusze.push(arkuszCashflow(form, macierz));
  }
  pobierzXlsx(arkusze, nazwaPlikuEksportu(form));
}

/* ==========================================================================
   EKSPORT CASHFLOW GLOBALNEGO — zestawienie zarządcze do .xlsx
   ----------------------------------------------------------------------------
   Arkusze:
     „Całość"     — macierz inwestycje × miesiące na PEŁNEJ osi czasu,
     „2025", „2026", … — ten sam przekrój zawężony do roku kalendarzowego,
                    po jednym arkuszu na rok obecny w danych,
     „Inwestycje" — jedna linia na budowę: wartość umowy, sprzedaż wykonana,
                    zaawansowanie, numer i data raportu, z którego kwoty pochodzą.
   Plik zawsze niesie KOMPLET danych, niezależnie od roku wybranego na ekranie —
   ma być materiałem do dalszej obróbki w Excelu, a nie zrzutem ekranu.
========================================================================== */

// Arkusz „Całość": pełna oś czasu. Kolumny kontraktowe (wartość umowy, sprzedaż
// wykonana) mają tu sens, bo cały kontrakt mieści się w widocznych miesiącach.
function arkuszCashflowCalosc(przekroj, opisZakresu, dzis) {
  const miesiace = przekroj.osPelna.map((k) => ({ klucz: k, etykieta: etykietaMiesiaca(k) }));
  const inw = przekroj.zKwotami;
  const nKol = 3 + miesiace.length;
  const w = [];
  w.push([_txt("Harmonogram finansowy — prognoza sprzedaży w ujęciu miesięcznym (nie są to wpływy)", STYLE.TYTUL)]);
  w.push([_txt(`Stan na ${fmtPL(dzis)} · ${opisZakresu} (${inw.length}) · kwoty netto z najnowszego raportu każdej inwestycji`, STYLE.PODPIS)]);
  w.push([_txt(NOTA_PROGNOZY, STYLE.PODPIS)]);
  w.push([]);
  w.push([
    _txt("Inwestycja", STYLE.NAGL_CIEMNY),
    _txt("Wartość umowy", STYLE.NAGL_CIEMNY),
    _txt("Sprzedaż wykonana", STYLE.NAGL_CIEMNY),
    ...miesiace.map((m) => _txt(m.etykieta, STYLE.NAGL_MIES)),
  ]);
  for (const i of inw) {
    w.push([
      _txt(i.nazwa, STYLE.TEKST),
      _num(Math.round(i.kwotaUmowy), STYLE.LICZBA_ZL),
      _num(Math.round(i.wykonana), STYLE.LICZBA_ZL),
      ...miesiace.map((m) => (i.komorki[m.klucz] ? _num(Math.round(i.komorki[m.klucz]), STYLE.LICZBA_ZOLTA) : { s: STYLE.LICZBA })),
    ]);
  }
  w.push([
    _txt("RAZEM miesięcznie", STYLE.STOPKA_TEKST),
    _num(Math.round(przekroj.sumaUmow), STYLE.STOPKA_ZL),
    _num(Math.round(przekroj.sumaWykonana), STYLE.STOPKA_ZL),
    ...miesiace.map((m) => (przekroj.sumaMies[m.klucz] ? _num(Math.round(przekroj.sumaMies[m.klucz]), STYLE.STOPKA_LICZBA) : { s: STYLE.STOPKA_LICZBA })),
  ]);
  w.push([
    _txt("Narastająco", STYLE.NARAST_TEKST),
    { s: STYLE.NARAST_TEKST }, { s: STYLE.NARAST_TEKST },
    ...miesiace.map((m) => _num(Math.round(przekroj.sumaNaras[m.klucz] || 0), STYLE.NARAST_LICZBA)),
  ]);

  return {
    nazwa: "Całość",
    kolumny: [{ szer: 40 }, { szer: 17 }, { szer: 18 }, ...miesiace.map(() => ({ szer: 11 }))],
    // nagłówek tabeli stoi w 5. wierszu: tytuł, podpis, nota o prognozie, odstęp
    zamrozenie: { wiersze: 5, kolumny: 3 },
    scalenia: [1, 2, 3].map((r) => `${adres(1, r)}:${adres(nKol, r)}`),
    wiersze: w,
  };
}

// Arkusz jednego roku kalendarzowego.
// ŚWIADOMA RÓŻNICA wobec arkusza „Całość": zamiast wartości umowy (całego
// kontraktu, często rozłożonego na kilka lat) wiersz podsumowuje SPRZEDAŻ W TYM
// ROKU. Dzięki temu arkusz spina się sam w sobie — suma wiersza równa się sumie
// jego miesięcy, a suma kolumny „sprzedaż w roku" równa się sumie RAZEM. Wchodzą
// tylko inwestycje, które w tym roku cokolwiek sprzedają; reszta byłaby wierszem
// samych zer. Narastające podajemy dwoma wierszami: w obrębie roku (naturalne
// czytanie arkusza) i od początku całej osi (spięcie z arkuszem „Całość").
// Wszystkie sumy w tym arkuszu liczymy z JUŻ ZAOKRĄGLONYCH komórek. Excel to
// arkusz kalkulacyjny — ktoś zaznaczy wiersz i spojrzy na sumę na pasku stanu
// albo dopisze SUMA(). Gdyby suma wiersza pochodziła z wartości niezaokrąglonych,
// potrafiłaby różnić się od widocznych komórek o kilka złotych i budzić
// niepotrzebne pytania. Tu wszystko spina się co do złotówki.
function arkuszCashflowRoku(przekroj, rok, dzis) {
  const klucze = przekroj.osPelna.filter((k) => k.startsWith(`${rok}-`));
  const miesiace = klucze.map((k) => ({ klucz: k, etykieta: etykietaMiesiaca(k) }));
  const inw = przekroj.zKwotami
    .map((i) => {
      const komorki = klucze.map((k) => Math.round(i.komorki[k] || 0));
      return { nazwa: i.nazwa, komorki, suma: komorki.reduce((a, b) => a + b, 0) };
    })
    .filter((i) => i.suma > 0)
    .sort((a, b) => b.suma - a.suma);
  const sumaKolumn = klucze.map((_, j) => inw.reduce((s, i) => s + i.komorki[j], 0));
  const sumaRoku = sumaKolumn.reduce((a, b) => a + b, 0);
  const nKol = 3 + miesiace.length;

  const w = [];
  w.push([_txt(`Harmonogram finansowy — rok ${rok}`, STYLE.TYTUL)]);
  w.push([_txt(`Stan na ${fmtPL(dzis)} · ${inw.length} ${odmiana(inw.length, ["inwestycja", "inwestycje", "inwestycji"])} ze sprzedażą w ${rok} · kwoty netto`, STYLE.PODPIS)]);
  w.push([_txt(NOTA_PROGNOZY, STYLE.PODPIS)]);
  w.push([]);
  w.push([
    _txt("Inwestycja", STYLE.NAGL_CIEMNY),
    _txt(`Sprzedaż w ${rok}`, STYLE.NAGL_CIEMNY),
    _txt("Udział w roku", STYLE.NAGL_CIEMNY),
    ...miesiace.map((m) => _txt(m.etykieta, STYLE.NAGL_MIES)),
  ]);
  for (const i of inw) {
    w.push([
      _txt(i.nazwa, STYLE.TEKST),
      _num(i.suma, STYLE.LICZBA_ZL),
      sumaRoku > 0 ? _num(Math.round((i.suma / sumaRoku) * 100), STYLE.PROCENT) : _txt("—", STYLE.TEKST_SZARY),
      ...i.komorki.map((v) => (v ? _num(v, STYLE.LICZBA_ZOLTA) : { s: STYLE.LICZBA })),
    ]);
  }
  w.push([
    _txt("RAZEM miesięcznie", STYLE.STOPKA_TEKST),
    _num(sumaRoku, STYLE.STOPKA_ZL),
    { s: STYLE.STOPKA_TEKST },
    ...sumaKolumn.map((v) => (v ? _num(v, STYLE.STOPKA_LICZBA) : { s: STYLE.STOPKA_LICZBA })),
  ]);
  let bieg = 0;
  w.push([
    _txt(`Narastająco w ${rok}`, STYLE.STOPKA_TEKST),
    { s: STYLE.STOPKA_TEKST }, { s: STYLE.STOPKA_TEKST },
    ...sumaKolumn.map((v) => { bieg += v; return _num(bieg, STYLE.STOPKA_LICZBA); }),
  ]);
  w.push([
    _txt("Narastająco od początku", STYLE.NARAST_TEKST),
    { s: STYLE.NARAST_TEKST }, { s: STYLE.NARAST_TEKST },
    ...miesiace.map((m) => _num(Math.round(przekroj.sumaNaras[m.klucz] || 0), STYLE.NARAST_LICZBA)),
  ]);

  return {
    nazwa: String(rok),
    kolumny: [{ szer: 40 }, { szer: 17 }, { szer: 13 }, ...miesiace.map(() => ({ szer: 12 }))],
    zamrozenie: { wiersze: 5, kolumny: 3 },
    scalenia: [1, 2, 3].map((r) => `${adres(1, r)}:${adres(nKol, r)}`),
    wiersze: w,
  };
}

function eksportCashflowGlobalny(przekroj, { tylkoWToku }) {
  const opisZakresu = tylkoWToku ? "inwestycje w toku" : "wszystkie inwestycje";
  const dzis = dzisISO();

  // --- Arkusz podsumowania: jedna linia na inwestycję ---
  const w2 = [];
  w2.push([_txt("Inwestycje w harmonogramie finansowym", STYLE.TYTUL)]);
  w2.push([_txt(`Stan na ${fmtPL(dzis)} · źródłem kwot jest NAJNOWSZY raport każdej inwestycji`, STYLE.PODPIS)]);
  w2.push([_txt(NOTA_PROGNOZY, STYLE.PODPIS)]);
  w2.push([]);
  w2.push([
    "Inwestycja", "Status", "Wartość umowy", "Sprzedaż wykonana", "Pozostało", "% zaawansowania",
    "Raport nr", "Stan na dzień", "Uwagi",
  ].map((t) => _txt(t, STYLE.NAGL_CIEMNY)));
  for (const i of przekroj.wiersze) {
    const uwagi = [];
    if (i.brakKwot) uwagi.push("brak wartości umowy w harmonogramie");
    else if (i.rozjazd) uwagi.push("kwota bez kompletu dat — nie weszła do rozkładu");
    w2.push([
      _txt(i.nazwa, STYLE.TEKST),
      _txt(i.wstrzymana ? "wstrzymana" : i.wToku ? "w toku" : "zakończona", STYLE.TEKST),
      _num(Math.round(i.kwotaUmowy), STYLE.LICZBA_ZL),
      _num(Math.round(i.wykonana), STYLE.LICZBA_ZL),
      _num(Math.round(i.kwotaUmowy - i.wykonana), STYLE.LICZBA_ZL),
      i.postep == null ? _txt("—", STYLE.TEKST_SZARY) : _num(i.postep, STYLE.PROCENT),
      i.numer == null ? _txt("—", STYLE.TEKST_SZARY) : _num(i.numer, STYLE.TEKST_SRODEK),
      _dat(i.dataRaportu, STYLE.DATA),
      _txt(uwagi.join("; ") || "—", uwagi.length ? STYLE.TEKST : STYLE.TEKST_SZARY),
    ]);
  }
  for (const p of przekroj.bezRaportu) {
    w2.push([
      _txt(p.nazwa, STYLE.TEKST),
      _txt(p.wstrzymana ? "wstrzymana" : p.wToku ? "w toku" : "zakończona", STYLE.TEKST),
      _txt("—", STYLE.TEKST_SZARY), _txt("—", STYLE.TEKST_SZARY), _txt("—", STYLE.TEKST_SZARY),
      _txt("—", STYLE.TEKST_SZARY), _txt("—", STYLE.TEKST_SZARY), _txt("—", STYLE.TEKST_SZARY),
      _txt("brak raportu — inwestycja poza harmonogramem finansowym", STYLE.TEKST),
    ]);
  }
  w2.push([
    _txt("RAZEM", STYLE.STOPKA_TEKST),
    { s: STYLE.STOPKA_TEKST },
    _num(Math.round(przekroj.sumaUmow), STYLE.STOPKA_ZL),
    _num(Math.round(przekroj.sumaWykonana), STYLE.STOPKA_ZL),
    _num(Math.round(przekroj.sumaUmow - przekroj.sumaWykonana), STYLE.STOPKA_ZL),
    { s: STYLE.STOPKA_TEKST }, { s: STYLE.STOPKA_TEKST }, { s: STYLE.STOPKA_TEKST }, { s: STYLE.STOPKA_TEKST },
  ]);

  const arkuszInwestycje = {
    nazwa: "Inwestycje",
    kolumny: [{ szer: 40 }, { szer: 13 }, { szer: 17 }, { szer: 18 }, { szer: 15 }, { szer: 15 }, { szer: 10 }, { szer: 14 }, { szer: 46 }],
    zamrozenie: { wiersze: 5 },
    scalenia: [1, 2, 3].map((r) => `${adres(1, r)}:${adres(9, r)}`),
    wiersze: w2,
  };

  // Kolejność zakładek: całość → kolejne lata rosnąco → podsumowanie inwestycji.
  pobierzXlsx(
    [
      arkuszCashflowCalosc(przekroj, opisZakresu, dzis),
      ...przekroj.lata.map((rok) => arkuszCashflowRoku(przekroj, rok, dzis)),
      arkuszInwestycje,
    ],
    `Harmonogram_finansowy_ABYARD_-_${dzis}`
  );
}

/* ---------- XLSX „KTO CO PROWADZI" — prosta tabela do notatki z narady ---- */
// Jedna zakładka, cztery kolumny, jeden wiersz na inwestycję. Gdy inwestycję
// prowadzi kilka osób — kolejne nazwiska w następnych wierszach, bez powielania
// nazwy inwestycji i dat. Zaznaczasz zakres w Excelu i wklejasz do notatki.
function eksportKtoCoProwadzi({ wgInwestycji }) {
  const dzis = dzisISO();
  const wiersze = [];
  wiersze.push(["Inwestycja", "Kto prowadzi", "Rozpoczęcie", "Zakończenie"].map((t) => _txt(t, STYLE.NAGL_CIEMNY)));
  for (const inw of wgInwestycji) {
    const osoby = inw.pmowie.length ? inw.pmowie : ["brak przypisanego kierownika"];
    osoby.forEach((osoba, k) => {
      wiersze.push([
        // Nazwa i daty tylko w PIERWSZYM wierszu inwestycji — kolejne osoby idą
        // jedna pod drugą w pustych komórkach (czyta się jak blok).
        k === 0 ? _txt(inw.nazwa + (inw.wstrzymana ? " (wstrzymana)" : ""), STYLE.TEKST_POGR) : { s: STYLE.TEKST },
        _txt(osoba, STYLE.TEKST),
        k === 0 ? _dat(inw.start, STYLE.DATA) : { s: STYLE.TEKST },
        k === 0 ? _dat(inw.termin, STYLE.DATA) : { s: STYLE.TEKST },
      ]);
    });
  }
  pobierzXlsx(
    [{
      nazwa: "Kto co prowadzi",
      kolumny: [{ szer: 44 }, { szer: 30 }, { szer: 14 }, { szer: 14 }],
      zamrozenie: { wiersze: 1 },
      wiersze,
    }],
    `Kto_co_prowadzi_ABYARD_-_${dzis}`
  );
}

// Token z adresu (#r/<token>) — obecność przełącza aplikację w publiczny
// podgląd raportu bez logowania. Czytany raz, przy załadowaniu strony.
const TOKEN_PUBLICZNY = (() => {
  const m = /^#r\/([A-Za-z0-9]{20,})/.exec(window.location.hash || "");
  return m ? m[1] : null;
})();

export default function GeneratorRaportowABYARD() {
  const [form, setForm] = useState({ ...PUSTY_RAPORT, dataOpracowania: dzisISO() });
  // ?widok=wplywy — wejście z powiadomienia o wpłacie; ?widok=admin — o nowym koncie
  // (panel i tak otwiera się tylko adminowi).
  const [widok, setWidok] = useState(() => {
    const w = new URLSearchParams(window.location.search).get("widok");
    if (w) window.history.replaceState(null, "", window.location.pathname);
    return w === "wplywy" || w === "admin" ? w : "form";
  }); // form | preview | archiwum
  const [projekty, setProjekty] = useState([]); // [{id, nazwa}] — z bazy
  const [zapisywanie, setZapisywanie] = useState(false);
  const [zapisanyId, setZapisanyId] = useState(null); // ID raportu zapisanego w tej sesji (do aktualizacji)
  // Czy formularz ma zmiany niezapisane w bazie? Blokuje „Generuj raport", dopóki
  // PM nie zapisze (częsty błąd: dodają zdjęcia i generują raport bez zapisu).
  const [niezapisaneZmiany, setNiezapisaneZmiany] = useState(false);
  const pomijajDirtyRef = useRef(false); // pomiń najbliższe oznaczenie „dirty" (po programowym załadowaniu)
  const draftGotowyRef = useRef(false);  // czy próba przywrócenia wersji roboczej już się odbyła (dopiero potem auto-zapis)
  const draftTimerRef = useRef(null);    // debouncer auto-zapisu wersji roboczej
  // Pomija najbliższą auto-aktualizację „daty zakończenia robót" z harmonogramu —
  // ustawiane przy PROGRAMOWYM wczytaniu formularza (wybór budowy, edycja z archiwum,
  // wersja robocza, wyczyszczenie), żeby nie nadpisać wczytanej/ręcznie ustawionej daty.
  const harmProgRef = useRef(false);
  // Czy bieżące „zagrożenie" w podsumowaniu ustawiła aplikacja (a nie kierownik) —
  // tylko takie cofamy automatycznie, gdy harmonogram przestaje je uzasadniać.
  const zagrozenieAutoRef = useRef(false);
  const [przywroconoDraft, setPrzywroconoDraft] = useState(null); // {ts} — pasek „przywrócono wersję roboczą"
  const [selectKey, setSelectKey] = useState(0); // wymusza odświeżenie selecta po anulowaniu zmiany budowy
  const [toast, setToast] = useState("");
  const [kontrolaAI, setKontrolaAI] = useState(null); // okno „Sprawdź raport (AI)": {trwa} | {wynik} | {blad}
  // Archiwum:
  const [archRaporty, setArchRaporty] = useState(null); // null = nie wczytano; [] = wczytano puste
  // Tło kafli archiwum: aktywne inwestycje + przypisania + użytkownicy (nazwiska PM).
  // Kafle budujemy z inwestycji, a nie z raportów — dzięki temu zakończone znikają,
  // a aktywne bez ani jednego raportu w ogóle się pokazują.
  const [archInw, setArchInw] = useState({ projekty: [], przypisania: [], uzytkownicy: [] });
  const [archLadowanie, setArchLadowanie] = useState(false);
  const [cashflowWlaczony, setCashflowWlaczony] = useState(false); // czy pokazać kolumnę kwot + cashflow
  const [archFiltr, setArchFiltr] = useState(""); // filtr po nazwie budowy (klik w kafelek)
  const [podgladForm, setPodgladForm] = useState(null); // dane raportu otwartego z archiwum
  // Auth + role:
  const [sesja, setSesja] = useState(undefined); // undefined = sprawdzanie; null = niezalogowany; obj = zalogowany
  // Wejście z linku „reset hasła" — sesja jest, ale najpierw wymuszamy nowe hasło.
  const [odzyskiwanie, setOdzyskiwanie] = useState(() => czyOdzyskiwanieHasla());
  const [profil, setProfil] = useState(null); // {id, email, rola}
  const [profilBlad, setProfilBlad] = useState(false);
  const [mojePrzypisania, setMojePrzypisania] = useState([]);
  const photoInputRef = useRef(null);
  const grafikaInputRef = useRef(null);
  const wczytanaBudowaRef = useRef(null);

  // Surowe pliki obrazów trzymamy osobno (do uploadu przy zapisie).
  // Klucze: "grafika", "harm", "zdjecia" -> File / [File]
  const plikiRef = useRef({ grafika: null, harm: [], zdjecia: [] });

  const pokazToast = useCallback((t) => {
    setToast(t);
    setTimeout(() => setToast(""), 2600);
  }, []);

  // --- Sprawdzenie sesji przy starcie + nasłuch zmian logowania ---
  useEffect(() => {
    biezacaSesja().then((s) => setSesja(s));
    const odsub = naZmianeAuth((s, ev) => {
      if (ev === "PASSWORD_RECOVERY") setOdzyskiwanie(true);
      if (ev === "SIGNED_OUT") setOdzyskiwanie(false);
      setSesja(s);
    });
    return odsub;
  }, []);

  // --- Po zalogowaniu: wczytaj profil (rolę), przypisania i listę budów ---
  useEffect(() => {
    if (!sesja) {
      setProfil(null);
      setProjekty([]);
      setMojePrzypisania([]);
      return;
    }
    (async () => {
      try {
        setProfilBlad(false);
        const p = await mojProfil();
        setProfil(p);
        if (czekaNaRole(p)) return;                            // konto bez roli: nic nie wczytujemy
        if (jestKsiegowosc(p)) { setWidok("wplywy"); return; } // Księgowość: wpływy (+ „Kto co prowadzi”)
        if (jestHandlowiec(p)) { setWidok("narada"); return; } // Handlowiec B2C: narada (+ wpływy)
        const przyp = await listaPrzypisan();
        const moje = przyp.filter((x) => x.uzytkownik === p.id);
        setMojePrzypisania(moje);
        const dostepne = await projektyDoWyboru(p, moje);
        setProjekty(dostepne);
      } catch (e) {
        console.error(e);
        setProfilBlad(true);
        pokazToast("Błąd wczytywania profilu");
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [sesja]);

  // Nazwa zalogowanego (imię i nazwisko, a gdy brak — e-mail). Do pola „Opracował".
  const nazwaZalogowanego = profil ? nazwaOsoby(profil) : "";
  // Zbiór id budów, do których bieżący użytkownik jest przypisany — do sprawdzania,
  // czy PM może edytować raport w oknie odblokowanym przez admina.
  const mojeProjektyIds = React.useMemo(
    () => new Set((mojePrzypisania || []).map((x) => x.projekt_id)),
    [mojePrzypisania]
  );
  // Auto-uzupełnij „Opracował" nazwą zalogowanego, dopóki pole jest puste
  // (nowy/pusty formularz). Edycji istniejącego raportu nie ruszamy — tam pole
  // ma już autora i warunek f.opracowal je chroni.
  useEffect(() => {
    if (nazwaZalogowanego) setForm((f) => (f.opracowal ? f : { ...f, opracowal: nazwaZalogowanego }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nazwaZalogowanego]);

  function upd(k, v) {
    setForm((f) => ({ ...f, [k]: v }));
  }

  // ---- Harmonogram: edycja wiersza ------------------------------------------
  function updHarm(i, key, val) {
    setForm((f) => {
      const h = (f.harmonogram || pustyHarmonogram()).map((r) => ({ ...r }));
      const poprzedniKoniec = h[i].koniec;
      h[i][key] = val;
      // Autopodpowiedź: po wpisaniu końca z umowy, gdy prognoza pusta — ustaw ją na tę datę.
      if (key === "koniec" && val && !h[i].rzecz) h[i].rzecz = val;
      // Skasowanie końca z umowy zabiera ze sobą prognozę, jeśli była tylko jego kopią —
      // inaczej zostaje sierota: prognoza na pozycji bez terminu umownego.
      if (key === "koniec" && !val && h[i].rzecz && h[i].rzecz === poprzedniKoniec) h[i].rzecz = "";
      return { ...f, harmonogram: h };
    });
  }
  // Gdy załadowany raport (edycja/zaciągnięty poprzedni) ma już kwoty — włącz cashflow.
  useEffect(() => {
    if (!cashflowWlaczony && harmonogramMaKwoty(form.harmonogram)) setCashflowWlaczony(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.harmonogram]);

  // „Data zakończenia robót" (Kluczowe daty) auto-synchronizuje się z najpóźniejszą
  // planowaną datą zakończenia z harmonogramu. Przy każdej ZMIANIE harmonogramu przez
  // użytkownika nadpisuje pole (można je potem ręcznie zmienić — zmiana utrzyma się do
  // następnej edycji harmonogramu). Programowe wczytania (wybór budowy, edycja z archiwum,
  // wersja robocza) są pomijane przez harmProgRef, by nie kasować wczytanej/ręcznej daty.
  useEffect(() => {
    if (harmProgRef.current) { harmProgRef.current = false; return; }
    setForm((f) => {
      const najp = najpozniejszePlanowaneZakonczenie(f.harmonogram);
      return najp && najp !== f.zakonczenieRobot ? { ...f, zakonczenieRobot: najp } : f;
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.harmonogram]);

  // Gdy opóźnienie w harmonogramie opóźnia zakończenie CAŁEGO projektu — wymuś status
  // „zagrożenie" (w formularzu opcja „nie powoduje zagrożenia" jest wtedy zablokowana).
  // Wymuszenie działa w OBIE strony: gdy harmonogram przestaje je uzasadniać, wracamy
  // do „brak zagrożenia" — ale tylko wtedy, gdy to my ustawiliśmy je automatycznie.
  // Świadomy wybór kierownika (zagrożenie z innego powodu niż harmonogram) zostaje.
  useEffect(() => {
    const wymusza = harmonogramWymuszaZagrozenie(form.harmonogram, form.dataOpracowania);
    if (wymusza && form.podsumowanie !== PODSUMOWANIE_OPCJE[1]) {
      zagrozenieAutoRef.current = true;
      setForm((f) => ({ ...f, podsumowanie: PODSUMOWANIE_OPCJE[1] }));
    } else if (!wymusza && zagrozenieAutoRef.current && form.podsumowanie === PODSUMOWANIE_OPCJE[1]) {
      zagrozenieAutoRef.current = false;
      setForm((f) => ({ ...f, podsumowanie: PODSUMOWANIE_OPCJE[0] }));
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form.harmonogram, form.dataOpracowania, form.podsumowanie]);

  // Śledzenie niezapisanych zmian: każda zmiana formularza (pola, harmonogram,
  // zdjęcia, grafika) idzie przez setForm, więc wystarczy obserwować `form`.
  // Programowe załadowanie (wczytanie raportu do edycji) ustawia pomijajDirtyRef,
  // by nie liczyć się jako zmiana użytkownika. Zapis czyści flagę bezpośrednio.
  useEffect(() => {
    if (pomijajDirtyRef.current) {
      pomijajDirtyRef.current = false;
      setNiezapisaneZmiany(false);
      return;
    }
    setNiezapisaneZmiany(true);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form]);

  // ---- WERSJA ROBOCZA: przywrócenie przy starcie -----------------------------
  // Raz, przy montowaniu: jeśli w przeglądarce jest niezapisana wersja robocza,
  // wczytujemy ją do formularza i pokazujemy pasek informacyjny. Dopiero po tej
  // próbie włączamy auto-zapis (żeby pusty formularz nie nadpisał wersji roboczej).
  useEffect(() => {
    let anulowane = false;
    wczytajDraftIDB()
      .then((d) => {
        if (anulowane) return;
        if (d && d.form && maDraftTresc(d.form)) {
          harmProgRef.current = true; // wczytanie wersji roboczej — nie nadpisuj daty zakończenia
          setForm(d.form); // brak pomijajDirtyRef → traktujemy jako niezapisane zmiany
          if (d.zapisanyId) setZapisanyId(d.zapisanyId);
          if (typeof d.cashflowWlaczony === "boolean") setCashflowWlaczony(d.cashflowWlaczony);
          setPrzywroconoDraft({ ts: d.ts || null });
        }
      })
      .catch(() => {})
      .finally(() => { if (!anulowane) draftGotowyRef.current = true; });
    return () => { anulowane = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // ---- WERSJA ROBOCZA: auto-zapis przy każdej zmianie (z opóźnieniem) ---------
  // Zapisujemy CAŁY formularz (ze zdjęciami) do IndexedDB. Debounce 800 ms, żeby
  // nie pisać przy każdym znaku. Pusty formularz kasuje wersję roboczą.
  useEffect(() => {
    if (!draftGotowyRef.current) return;
    clearTimeout(draftTimerRef.current);
    draftTimerRef.current = setTimeout(() => {
      if (maDraftTresc(form)) {
        zapiszDraftIDB({ form, zapisanyId, cashflowWlaczony, ts: Date.now() }).catch(() => {});
      } else {
        usunDraftIDB().catch(() => {});
      }
    }, 800);
    return () => clearTimeout(draftTimerRef.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [form, zapisanyId, cashflowWlaczony]);

  // Ręczne wyczyszczenie formularza (kasuje też wersję roboczą).
  function wyczyscFormularz() {
    if (!window.confirm("Wyczyścić formularz? Wpisana treść i wersja robocza zostaną usunięte. Zapisane w bazie raporty pozostają nietknięte.")) return;
    pomijajDirtyRef.current = true; // reset do pustego to nie „zmiana użytkownika"
    harmProgRef.current = true; // reset do pustego — nie wywołuj auto-daty zakończenia
    setForm({ ...PUSTY_RAPORT, dataOpracowania: dzisISO(), opracowal: nazwaZalogowanego });
    setZapisanyId(null);
    setCashflowWlaczony(false);
    setNiezapisaneZmiany(false);
    setPrzywroconoDraft(null);
    wczytanaBudowaRef.current = null;
    usunDraftIDB().catch(() => {});
  }

  // Wyczyść wszystkie kwoty "wartość umowy" (przy wyłączaniu cashflow)
  function wyczyscKwoty() {
    setForm((f) => {
      const h = (f.harmonogram || pustyHarmonogram()).map((r) => {
        const kopia = { ...r };
        delete kopia.kwota;
        if (Array.isArray(r.pod)) kopia.pod = r.pod.map((p) => { const pk = { ...p }; delete pk.kwota; return pk; });
        return kopia;
      });
      return { ...f, harmonogram: h };
    });
  }
  // Dodaj podpozycję pod wierszem głównym i
  function dodajPodpozycje(i) {
    setForm((f) => {
      const h = (f.harmonogram || pustyHarmonogram()).map((r) => ({ ...r, pod: Array.isArray(r.pod) ? r.pod.map((p) => ({ ...p })) : [] }));
      h[i].pod.push({ zadanie: "", start: "", koniec: "", rzecz: "", proc: "" });
      return { ...f, harmonogram: h };
    });
  }
  // Usuń podpozycję j z wiersza i
  function usunPodpozycje(i, j) {
    setForm((f) => {
      const h = (f.harmonogram || pustyHarmonogram()).map((r) => ({ ...r, pod: Array.isArray(r.pod) ? r.pod.map((p) => ({ ...p })) : [] }));
      h[i].pod.splice(j, 1);
      return { ...f, harmonogram: h };
    });
  }
  // Edytuj pole podpozycji
  function updPodpozycje(i, j, key, val) {
    setForm((f) => {
      const h = (f.harmonogram || pustyHarmonogram()).map((r) => ({ ...r, pod: Array.isArray(r.pod) ? r.pod.map((p) => ({ ...p })) : [] }));
      const poprzedniKoniec = h[i].pod[j].koniec;
      h[i].pod[j][key] = val;
      // Autopodpowiedź prognozy dla podpozycji.
      if (key === "koniec" && val && !h[i].pod[j].rzecz) h[i].pod[j].rzecz = val;
      // Jak wyżej: skasowany koniec zabiera prognozę będącą jego kopią.
      if (key === "koniec" && !val && h[i].pod[j].rzecz && h[i].pod[j].rzecz === poprzedniKoniec) h[i].pod[j].rzecz = "";
      return { ...f, harmonogram: h };
    });
  }
  function dodajGrafike(e) {
    const file = e.target.files?.[0];
    if (!file) return;
    // Grafika okładki jest HERO na całą szerokość A4 (~210 mm) i jest JEDNYM plikiem
    // dziedziczonym przez wszystkie raporty danej inwestycji (nie dokłada się co raport
    // jak dokumentacja fotograficzna), więc kompresujemy ją LŻEJ niż zwykłe zdjęcia
    // (te: 1440 px / 0.7). 2600 px > 300 DPI przy pełnej szerokości, jakość 0.88
    // minimalizuje artefakty (banding nieba). Do Storage idzie ta wersja (nie oryginał).
    kompresujObraz(file, 2600, 0.88).then(({ dataUrl, plik }) => {
      plikiRef.current.grafika = plik; // skompresowany plik do uploadu
      setForm((f) => ({ ...f, grafikaInwestycji: { nazwa: file.name, dataUrl } }));
    });
    e.target.value = "";
  }
  function usunGrafike() {
    plikiRef.current.grafika = null;
    setForm((f) => ({ ...f, grafikaInwestycji: null }));
  }

  // Czy w bieżącym formularzu jest coś, co warto chronić przed nadpisaniem?
  // (pomijamy projekt/numer/daty domyślne — sprawdzamy realnie wprowadzoną treść)
  function formularzMaDane() {
    // Uwaga: „opracowal" celowo pominięte — auto-uzupełnia się nazwą zalogowanego,
    // więc nie jest oznaką realnie wprowadzonych danych (nie wywołuje ostrzeżenia).
    const polaTekstowe = [
      "adres", "tytulZadania", "rozpoczecie", "zakonczenieRobot", "pnu",
      "infoOgolne", "opoznienia", "wykonawcy", "przetargi", "sprawyBudowy",
      "sprawyInwestora", "placBudowy",
    ];
    if (polaTekstowe.some((k) => (form[k] || "").trim() !== "")) return true;
    if ((form.zdjecia || []).length > 0) return true;
    if ((form.harmonogramObrazy || []).length > 0) return true;
    if (form.grafikaInwestycji) return true;
    if (form.harmonogram && form.harmonogram.some((r) => r.start || r.koniec || r.rzecz || r.proc || (Array.isArray(r.pod) && r.pod.length > 0))) return true;
    return false;
  }

  // ---- Po wybraniu budowy z listy: pobierz z bazy ostatni raport i numer -----
  async function wybierzProjekt(p) {
    const nazwa = (p || "").trim();
    // Pusty wybór („— wybierz budowę —”) — czyścimy nazwę i resetujemy znacznik sesji
    if (!nazwa) {
      wczytanaBudowaRef.current = null;
      upd("projekt", "");
      return;
    }
    // Ponowny wybór tej samej budowy w tej sesji — nie nadpisujemy pracy PM-a
    if (wczytanaBudowaRef.current === nazwa) {
      upd("projekt", nazwa);
      return;
    }
    // Ostrzeżenie: zmiana budowy nadpisze niezapisane dane bieżącego formularza
    if (!zapisanyId && formularzMaDane()) {
      const ok = window.confirm(
        "Uwaga: zmieniasz budowę. Wszystkie niezapisane dane bieżącego raportu zostaną utracone.\n\nCzy chcesz kontynuować?"
      );
      if (!ok) {
        setSelectKey((k) => k + 1); // anulowano — przywróć select do obecnej budowy
        return;
      }
    }
    wczytanaBudowaRef.current = nazwa;
    setZapisanyId(null); // nowa budowa = nowy raport, kolejny zapis tworzy nowy wiersz
    try {
      const projektId = await idProjektuPoNazwie(nazwa);
      const ost = await pobierzOstatniRaport(projektId);
      if (ost) {
        const bazowy = mapWierszNaForm(ost);
        const nowyNumer = String((parseInt(ost.numer, 10) || 0) + 1);
        // Podsumowanie NIE jest dziedziczone w ciemno: zagrożenie z poprzedniego raportu
        // potrafiło wędrować przez kolejne raporty długo po tym, jak harmonogram przestał
        // je uzasadniać. Liczymy je od nowa z wczytanego harmonogramu; gdy zdejmujemy
        // odziedziczone zagrożenie, mówimy o tym kierownikowi wprost.
        const wymuszaZagr = harmonogramWymuszaZagrozenie(bazowy.harmonogram, dzisISO());
        const zdjetoZagr = !wymuszaZagr && bazowy.podsumowanie === PODSUMOWANIE_OPCJE[1];
        zagrozenieAutoRef.current = wymuszaZagr;
        // Pogrubienie oznacza „nowe informacje w tym raporcie". Treść odziedziczona po
        // poprzednim raporcie nie jest już nowa — czyścimy pogrubienia w polach opisowych,
        // by PM pogrubiał od zera to, co dopisze w bieżącym raporcie.
        const POLA_OPISOWE = ["infoOgolne", "opoznienia", "wykonawcy", "przetargi", "sprawyBudowy", "sprawyInwestora", "placBudowy"];
        const bezPogrubien = {};
        for (const k of POLA_OPISOWE) bezPogrubien[k] = usunPogrubienie(bazowy[k]);
        harmProgRef.current = true; // wczytanie poprzedniego raportu — nie nadpisuj daty (jest wczytana)
        setForm({
          ...bazowy,
          ...bezPogrubien,
          projekt: nazwa,
          numer: nowyNumer,
          okresOd: ost.okres_do || "",
          okresDo: dzisISO(),
          dataOpracowania: dzisISO(),
          podsumowanie: wymuszaZagr ? PODSUMOWANIE_OPCJE[1] : PODSUMOWANIE_OPCJE[0],
          opracowal: nazwaZalogowanego || bazowy.opracowal,
          zdjecia: [],
          harmonogramObrazy: [],
        });
        plikiRef.current = { grafika: null, harm: [], zdjecia: [] };
        // Kolejny raport: cashflow włączony tylko, gdy poprzedni raport miał kwoty.
        setCashflowWlaczony(harmonogramMaKwoty(bazowy.harmonogram));
        pokazToast(zdjetoZagr
          ? `Wczytano dane z raportu nr ${ost.numer}. Podsumowanie ustawiono na „brak zagrożenia" — harmonogram nie wskazuje opóźnienia zakończenia. Zweryfikuj przed zapisem.`
          : `Wczytano dane z raportu nr ${ost.numer} — do aktualizacji`);
      } else {
        // pierwszy raport tej budowy — czysty formularz (nie zostawiamy danych z poprzedniej budowy)
        harmProgRef.current = true; // pusty formularz — nie wywołuj auto-daty zakończenia
        setForm({
          ...PUSTY_RAPORT,
          projekt: nazwa,
          numer: "1",
          dataOpracowania: dzisISO(),
          opracowal: nazwaZalogowanego || PUSTY_RAPORT.opracowal,
        });
        plikiRef.current = { grafika: null, harm: [], zdjecia: [] };
        // Pierwszy raport nowej inwestycji: cashflow domyślnie WŁĄCZONY (można wyłączyć).
        // To on ustanawia finansową bazę projektu, dziedziczoną przez kolejne raporty.
        setCashflowWlaczony(true);
        pokazToast(`To pierwszy raport budowy „${nazwa}” — numer 1`);
      }
    } catch (e) {
      console.error(e);
      pokazToast("Błąd pobierania danych budowy z bazy");
      upd("projekt", nazwa);
    }
  }

  // ---- Dodawanie zdjęć -------------------------------------------------------
  function dodajZdjecia(e) {
    const files = Array.from(e.target.files || []);
    // Kompresujemy równolegle (zachowując kolejność). Do Storage i podglądu idzie
    // wersja SKOMPRESOWANA (nie oryginał) — inaczej baza i PDF-y puchły do dziesiątek MB.
    // plikiRef (pliki do uploadu) i form.zdjecia (meta) uzupełniamy razem, więc indeksy
    // zawsze się zgadzają (usuwanie/przesuwanie działa po tym samym indeksie).
    Promise.all(files.map((file) => kompresujObraz(file).then(({ dataUrl, plik, w, h }) => ({ plik, meta: { nazwa: file.name, dataUrl, opis: "", pion: h > w } }))))
      .then((nowe) => {
        plikiRef.current.zdjecia = [...plikiRef.current.zdjecia, ...nowe.map((n) => n.plik)];
        setForm((f) => ({ ...f, zdjecia: [...f.zdjecia, ...nowe.map((n) => n.meta)] }));
      });
    e.target.value = "";
  }
  function usunZdjecie(i) {
    plikiRef.current.zdjecia = plikiRef.current.zdjecia.filter((_, idx) => idx !== i);
    setForm((f) => ({ ...f, zdjecia: f.zdjecia.filter((_, idx) => idx !== i) }));
  }
  function opisZdjecia(i, v) {
    setForm((f) => {
      const z = f.zdjecia.map((x) => ({ ...x }));
      z[i].opis = v;
      return { ...f, zdjecia: z };
    });
  }
  function przesunZdjecie(i, kierunek) {
    setForm((f) => {
      const z = [...f.zdjecia];
      const j = i + kierunek;
      if (j < 0 || j >= z.length) return f;
      [z[i], z[j]] = [z[j], z[i]];
      const praw = plikiRef.current.zdjecia;
      if (praw[i] && praw[j]) [praw[i], praw[j]] = [praw[j], praw[i]];
      return { ...f, zdjecia: z };
    });
  }

  // ---- Zapis: upload zdjęć do Storage + insert raportu do bazy ----------------
  // Kontrola spójności raportu przez asystenta AI — tylko podpowiedź, nie blokuje zapisu.
  async function sprawdzRaportAI() {
    if (!form.projekt) { pokazToast("Najpierw wybierz inwestycję"); return; }
    setKontrolaAI({ trwa: true });
    try {
      const projektId = await idProjektuPoNazwie(form.projekt);
      const poprzedni = await poprzedniRaportDoAnalizy(projektId, form.numer).catch(() => null);
      const wynik = await kontrolaRaportuAI({
        inwestycja: form.projekt,
        data_kontroli: dzisISO(),
        raport: raportDlaAI(form),
        poprzedni_raport: poprzedni ? raportDlaAI(mapWierszNaForm(poprzedni)) : null,
      });
      setKontrolaAI({ wynik });
    } catch (e) {
      console.error(e);
      setKontrolaAI({ blad: e.message || "Nie udało się sprawdzić raportu." });
    }
  }

  async function zapiszArchiwum() {
    if (!form.projekt) {
      pokazToast("Najpierw wybierz inwestycję");
      return;
    }
    if (zapisywanie) return;
    // Monit blokujący: zadania w toku z przekroczonym terminem prognozy/umowy.
    const doUzupelnienia = [];
    (form.harmonogram || []).forEach((r, i) => {
      if (!maPodpozycje(r) && wymagaUzupelnienia(r, form.dataOpracowania)) doUzupelnienia.push(`${i + 1}. ${r.zadanie}`);
      if (Array.isArray(r.pod)) r.pod.forEach((p, j) => {
        if (wymagaUzupelnienia(p, form.dataOpracowania)) doUzupelnienia.push(`${i + 1}.${j + 1} ${p.zadanie || "(podpozycja)"}`);
      });
    });
    if (doUzupelnienia.length > 0) {
      const lista = doUzupelnienia.slice(0, 12).join("\n");
      const wiecej = doUzupelnienia.length > 12 ? `\n…i ${doUzupelnienia.length - 12} więcej` : "";
      window.alert(
        `Nie można zapisać raportu.\n\nNastępujące zadania nie są ukończone (< 100%), a ich termin (prognoza/umowa) już minął. Zaktualizuj prognozowaną datę zakończenia lub ustaw 100%:\n\n${lista}${wiecej}`
      );
      return;
    }
    // Egzekwowanie obowiązkowego cashflow dla PIERWSZEGO raportu inwestycji.
    // Raport nr 1 ustanawia bazę finansową (wartości umowy pozycji harmonogramu),
    // którą dziedziczą kolejne raporty tej budowy — dlatego musi być kompletny:
    // cashflow włączony i KAŻDA pozycja harmonogramu z wartością umowy > 0.
    // Egzekwujemy TYLKO przy pierwszym utworzeniu raportu nr 1 (jeszcze nie zapisany
    // w tej sesji ani nie otwarty do edycji z archiwum). Dzięki temu edycja starego
    // (legacy) raportu nr 1 bez cashflow — np. poprawka literówki — nie jest blokowana.
    const pierwszyRaport = (parseInt(form.numer, 10) || 0) === 1 && !zapisanyId;
    if (pierwszyRaport) {
      // Cashflow musi realnie istnieć: włączony ORAZ z jakąkolwiek wartością umowy.
      // Sam warunek `cashflowWlaczony` nie wystarczy — pusty/nietknięty harmonogram
      // (PUSTY_RAPORT.harmonogram = null) przeszedłby blokadę mimo zera cashflow.
      if (!cashflowWlaczony || !harmonogramMaKwoty(form.harmonogram)) {
        window.alert(
          "Nie można zapisać pierwszego raportu tej inwestycji bez harmonogramu finansowego.\n\n" +
          "Harmonogram finansowy (wartości umowy pozycji harmonogramu) jest obowiązkowy dla raportu nr 1 — " +
          "ustanawia bazę finansową dziedziczoną przez kolejne raporty tej budowy.\n\n" +
          "Włącz harmonogram finansowy w sekcji harmonogramu i uzupełnij wartości umowy przy pozycjach."
        );
        return;
      }
      const braki = brakiCashflowu(form.harmonogram);
      if (braki.length > 0) {
        const lista = braki.slice(0, 12).join("\n");
        const wiecej = braki.length > 12 ? `\n…i ${braki.length - 12} więcej` : "";
        window.alert(
          "Nie można zapisać pierwszego raportu tej inwestycji.\n\n" +
          "Uzupełnij wartość umowy (harmonogram finansowy) dla każdej pozycji harmonogramu, która ma wpisane daty. " +
          "Pozycje bez dat (zakres nie występuje) pomijamy. Brakuje:\n\n" +
          `${lista}${wiecej}`
        );
        return;
      }
    }
    // Nadpisanie istniejącego raportu — wymagaj potwierdzenia
    if (zapisanyId) {
      const ok = window.confirm(
        `Zapisujesz zmiany w raporcie nr ${form.numer} dla budowy „${form.projekt}”.\n\nIstniejący raport zostanie nadpisany. Czy chcesz kontynuować?`
      );
      if (!ok) return;
    }
    setZapisywanie(true);
    try {
      const projektId = await idProjektuPoNazwie(form.projekt);
      if (!projektId) {
        pokazToast("Tej budowy nie ma na liście (skontaktuj się z administratorem)");
        setZapisywanie(false);
        return;
      }

      const prefix = `${bezpiecznyKlucz(form.projekt)}/nr${form.numer}`;

      // 1) Grafika inwestycji — upload jeśli dodano nowy plik; inaczej zachowaj istniejący URL
      let grafikaUrl = form.grafikaInwestycji?.url || null;
      if (plikiRef.current.grafika) {
        grafikaUrl = await wgrajPojedynczyObraz(plikiRef.current.grafika, `${prefix}/grafika`);
      }

      // 2) Obrazy harmonogramu — nowe pliki uploadujemy, istniejące URL-e zachowujemy
      const istniejaceHarm = (form.harmonogramObrazy || [])
        .filter((o) => o.url)
        .map((o) => o.url);
      const noweHarm = [];
      for (const file of plikiRef.current.harm) {
        noweHarm.push(await wgrajPojedynczyObraz(file, `${prefix}/harmonogram`));
      }
      const harmonogramUrls = [...istniejaceHarm, ...noweHarm];

      // 3) Zdjęcia — nowe pliki (z opisami i orientacją ze stanu) + istniejące z URL
      const noweMeta = (form.zdjecia || []).filter((z) => !z.url); // nowe zdjęcia w kolejności
      const noweZdjPliki = plikiRef.current.zdjecia.map((file, i) => ({
        file,
        opis: noweMeta[i]?.opis || "",
        pion: !!noweMeta[i]?.pion,
      }));
      // stare zdjęcia (z url) — zachowujemy url, opis i orientację
      const stareZdj = (form.zdjecia || []).filter((z) => z.url).map((z) => ({ url: z.url, opis: z.opis || "", pion: !!z.pion }));
      const noweZdj = await wgrajZdjecia(noweZdjPliki, `${prefix}/zdjecia`);
      const zdjeciaFinal = [...stareZdj, ...noweZdj];

      // 4) Zapis wiersza — aktualizacja istniejącego albo nowy
      const formDoZapisu = {
        ...form,
        grafika_url: grafikaUrl,
        harmonogram_urls: harmonogramUrls,
        zdjecia: zdjeciaFinal,
      };
      let zapisany;
      if (zapisanyId) {
        // pracujemy nad raportem zapisanym w tej sesji — nadpisujemy
        zapisany = await aktualizujRaport(zapisanyId, formDoZapisu, projektId);
        pokazToast(`Zaktualizowano raport nr ${zapisany.numer} ✓`);
      } else {
        zapisany = await zapiszRaport(formDoZapisu, projektId);
        setZapisanyId(zapisany.id); // od teraz kolejny zapis = aktualizacja
        pokazToast(`Zapisano raport nr ${zapisany.numer} w bazie ✓`);
      }
      // po zapisie nowe pliki są już w bazie jako URL — czyścimy bufor surowych plików,
      // by przy aktualizacji nie wgrać ich drugi raz
      plikiRef.current = { grafika: null, harm: [], zdjecia: [] };
      setNiezapisaneZmiany(false); // stan formularza = stan w bazie → „Generuj raport" odblokowany
      setPrzywroconoDraft(null);
      usunDraftIDB().catch(() => {}); // praca jest już w bazie — wersja robocza niepotrzebna
    } catch (e) {
      console.error(e);
      // Najczęstszy błąd na starcie: duplikat numeru (unique projekt_id+numer)
      const msg = String(e?.message || "");
      if (msg.includes("duplicate") || msg.includes("unique")) {
        pokazToast("Raport o tym numerze już istnieje dla tej budowy — odśwież numer");
      } else {
        pokazToast("Błąd zapisu do bazy — sprawdź konsolę");
      }
    } finally {
      setZapisywanie(false);
    }
  }

  // Czy można generować raport? Tylko gdy jest zapisany w bazie i nie ma zmian
  // niezapisanych — inaczej PM wygenerowałby raport bez świeżo dodanych zdjęć.
  const mozeGenerowac = !!zapisanyId && !niezapisaneZmiany;
  // Pierwszy raport inwestycji (nr 1), świeżo tworzony (nie z edycji archiwum) —
  // tylko dla niego cashflow jest obowiązkowy (spójne z blokadą zapisu poniżej).
  const pierwszyRaportForm = (parseInt(form.numer, 10) || 0) === 1 && !zapisanyId;

  // Otwiera podgląd raportu — tam użytkownik wybiera: zapis do PDF lub link
  // dla inwestora (druk nie odpala się już automatycznie).
  function generujPDF() {
    if (!mozeGenerowac) {
      pokazToast(zapisanyId
        ? "Masz niezapisane zmiany — najpierw zapisz raport"
        : "Najpierw zapisz raport w bazie, potem go wygenerujesz");
      return;
    }
    setWidok("preview");
  }

  // ---- ARCHIWUM: wejście w zakładkę + wczytanie listy ------------------------
  async function otworzArchiwum() {
    setWidok("archiwum");
    setArchFiltr("");
    setPodgladForm(null);
    if (archRaporty === null) {
      // wczytujemy tylko raz; przycisk "Odśwież" wymusza ponowne pobranie
      await wczytajArchiwum();
    }
  }
  async function wczytajArchiwum({ ciche = false } = {}) {
    if (!ciche) setArchLadowanie(true);
    try {
      // Raporty są obowiązkowe; dane do kafli (inwestycje/przypisania/osoby) pobieramy
      // „miękko" — gdy któreś zapytanie padnie, archiwum i tak się otworzy, tylko kafle
      // wrócą do trybu awaryjnego (liczone z samych raportów).
      const [dane, projAkt, przyp, uzyt] = await Promise.all([
        listaWszystkichRaportow(),
        listaAktywnychProjektow().catch(() => []),
        listaPrzypisan().catch(() => []),
        listaUzytkownikow().catch(() => []),
      ]);
      setArchRaporty(dane);
      setArchInw({ projekty: projAkt, przypisania: przyp, uzytkownicy: uzyt });
    } catch (e) {
      console.error(e);
      if (!ciche) {
        pokazToast("Nie udało się wczytać archiwum z bazy");
        setArchRaporty([]);
      }
    } finally {
      if (!ciche) setArchLadowanie(false);
    }
  }

  // Gdy Archiwum jest otwarte — odświeżaj listę w tle (co 45s), by admini widzieli
  // na bieżąco odblokowania edycji ustawione przez innych i by odliczanie „zostało
  // ~Xh" nie zastygało. Ciche odświeżenie nie miga overlayem „Wczytywanie…".
  useEffect(() => {
    if (widok !== "archiwum") return;
    const t = setInterval(() => { wczytajArchiwum({ ciche: true }); }, 45000);
    return () => clearInterval(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [widok]);
  // Usuwa raport wraz z plikami ze Storage (tylko admin; RLS pilnuje po stronie bazy)
  async function usunRaportZArchiwum(r) {
    const nazwa = `raport nr ${r.numer}${r.projekty?.nazwa ? ` — ${r.projekty.nazwa}` : ""}`;
    if (!window.confirm(`Czy na pewno usunąć ${nazwa}?\n\nUsunięte zostaną też wszystkie zdjęcia tego raportu.\nTej operacji NIE DA SIĘ cofnąć.`)) return;
    setArchLadowanie(true);
    try {
      const wynik = await usunRaport(r.id);
      pokazToast(`Usunięto ${nazwa}${wynik.plikow ? ` (plików: ${wynik.plikow})` : ""}`);
      await wczytajArchiwum();
    } catch (e) {
      console.error(e);
      pokazToast("Nie udało się usunąć raportu");
      setArchLadowanie(false);
    }
  }
  // Otwiera pełny raport (ze zdjęciami) i przełącza w podgląd PDF
  async function otworzRaportZArchiwum(id) {
    setArchLadowanie(true);
    try {
      const w = await pobierzRaportPoId(id);
      const f = mapWierszNaForm(w);
      f.projekt = w.projekty?.nazwa || "";
      f.id = w.id; // potrzebne do generowania linków udostępniania
      setPodgladForm(f);
      setWidok("preview-arch");
    } catch (e) {
      console.error(e);
      pokazToast("Nie udało się otworzyć raportu");
    } finally {
      setArchLadowanie(false);
    }
  }

  // Edycja raportu z archiwum. Wczytuje raport do formularza.
  // Czy bieżący użytkownik może edytować dany raport (obiekt z listy archiwum).
  //  - admin: zawsze,
  //  - autor: przez 24h od utworzenia,
  //  - okno przyznane przez admina (edycja_do w przyszłości): autor ORAZ PM
  //    przypisani do tej budowy.
  // Zwraca timestamp (ms) końca aktywnego okna edycji dla bieżącego użytkownika,
  // albo 0 gdy nie może edytować. Admin nie ma odliczania (zwraca 0).
  function koniecOknaEdycji(r) {
    if (!r || profil?.rola === "admin") return 0;
    const teraz = Date.now();
    const jestAutorem = !!profil?.id && r.utworzony_przez === profil.id;
    let koniec = 0;
    // Okno 24h od utworzenia — tylko autor.
    if (jestAutorem && r.utworzono) {
      const kon24 = new Date(r.utworzono).getTime() + 24 * 3600 * 1000;
      if (kon24 > teraz) koniec = Math.max(koniec, kon24);
    }
    // Okno przyznane przez admina — autor lub PM przypisany do budowy.
    if (r.edycja_do) {
      const konAdmin = new Date(r.edycja_do).getTime();
      const przypisany = mojeProjektyIds.has(r.projekt_id);
      if (konAdmin > teraz && (jestAutorem || przypisany)) koniec = Math.max(koniec, konAdmin);
    }
    return koniec;
  }

  function mozeEdytowac(r) {
    if (!r) return false;
    if (profil?.rola === "admin") return true;
    return koniecOknaEdycji(r) > Date.now();
  }

  // Pozostały czas edycji dla PM w pełnych godzinach (zaokrąglony w górę).
  // Zwraca null gdy nie dotyczy (admin / brak okna / już po czasie).
  function godzinyDoEdycji(r) {
    if (!r || profil?.rola === "admin") return null;
    const zostalo = koniecOknaEdycji(r) - Date.now();
    if (zostalo <= 0) return null;
    return Math.ceil(zostalo / (3600 * 1000));
  }

  // Odblokowanie edycji raportu przez admina na 24h (autor + przypisani PM).
  async function pozwolNaEdycje(r) {
    if (!r?.id) return;
    const doKiedy = new Date(Date.now() + 24 * 3600 * 1000).toISOString();
    try {
      await ustawOknoEdycji(r.id, doKiedy);
      pokazToast(`Edycja raportu nr ${r.numer} odblokowana na 24h`);
      await wczytajArchiwum();
    } catch (e) {
      console.error(e);
      pokazToast("Nie udało się odblokować edycji");
    }
  }

  // Cofnięcie odblokowania (admin) — zamyka okno edycji od razu.
  async function cofnijPozwolenieEdycji(r) {
    if (!r?.id) return;
    try {
      await ustawOknoEdycji(r.id, null);
      pokazToast(`Edycja raportu nr ${r.numer} zamknięta`);
      await wczytajArchiwum();
    } catch (e) {
      console.error(e);
      pokazToast("Nie udało się zamknąć edycji");
    }
  }

  // i ustawia zapisanyId, by kolejny zapis nadpisał ten sam raport.
  async function edytujRaportZArchiwum(id) {
    // Walidacja uprawnień: znajdź raport na liście i sprawdź okno edycji.
    const meta = (archRaporty || []).find((r) => r.id === id);
    if (!mozeEdytowac(meta)) {
      pokazToast("Tego raportu nie można już edytować");
      return;
    }
    setArchLadowanie(true);
    try {
      const w = await pobierzRaportPoId(id);
      const f = mapWierszNaForm(w);
      f.projekt = w.projekty?.nazwa || "";
      pomijajDirtyRef.current = true;    // to wczytanie to nie zmiana użytkownika
      harmProgRef.current = true;        // edycja z archiwum — nie nadpisuj zapisanej daty zakończenia
      setForm(f);
      // Stan cashflow ustaw jawnie wg wczytanego raportu (inaczej mógłby „zawisnąć"
      // na true z poprzedniej pracy i pokazać pustą kolumnę wartości dla raportu bez kwot).
      setCashflowWlaczony(harmonogramMaKwoty(f.harmonogram));
      setZapisanyId(id);                 // kolejny zapis nadpisze ten raport
      wczytanaBudowaRef.current = f.projekt; // nie wymuszaj przeładowania budowy
      // załaduj surowe pliki jako już-wgrane URL-e, by nie wgrywać ich ponownie
      plikiRef.current = { grafika: null, harm: [], zdjecia: [] };
      setWidok("form");
      pokazToast(`Edytujesz raport nr ${w.numer} — zmiany nadpiszą istniejący`);
    } catch (e) {
      console.error(e);
      pokazToast("Nie udało się otworzyć raportu do edycji");
    } finally {
      setArchLadowanie(false);
    }
  }

  // ==========================================================================
  //  PUBLICZNY PODGLĄD Z LINKU (#r/<token>) — przed bramką logowania
  // ==========================================================================
  if (TOKEN_PUBLICZNY) {
    return <WidokPubliczny token={TOKEN_PUBLICZNY} />;
  }

  // ==========================================================================
  //  BRAMKA LOGOWANIA — nic nie pokazujemy bez zalogowania
  // ==========================================================================
  if (sesja === undefined) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.czarny, color: C.szary, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
        Ładowanie…
      </div>
    );
  }
  if (!sesja) {
    return <EkranLogowania pokazToast={pokazToast} infoStartowe={bladLinkuAuth} />;
  }
  if (odzyskiwanie) {
    return (
      <EkranLogowania
        pokazToast={pokazToast}
        trybStartowy="noweHaslo"
        email={sesja.user?.email}
        onHasloUstawione={() => { setOdzyskiwanie(false); pokazToast("Hasło zostało zmienione."); }}
      />
    );
  }

  // ==========================================================================
  //  PROFIL (rola) — dopóki nie znamy roli, nie pokazujemy żadnego widoku:
  //  Księgowość nie może nawet mignąć formularzem raportu.
  // ==========================================================================
  if (!profil) {
    return (
      <div style={{ minHeight: "100vh", display: "flex", flexDirection: "column", gap: 14, alignItems: "center", justifyContent: "center", background: C.czarny, color: C.szary, fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
        {profilBlad ? "Nie udało się wczytać profilu użytkownika." : "Ładowanie…"}
        {profilBlad && <button style={{ ...miniBtn, color: C.bialy }} onClick={async () => { await wyloguj(); }}>Wyloguj</button>}
      </div>
    );
  }

  // ==========================================================================
  //  KONTO BEZ NADANEJ ROLI — tylko komunikat (rolę nadaje admin w panelu)
  // ==========================================================================
  if (czekaNaRole(profil)) {
    return <EkranOczekiwania email={profil.email} onSprawdz={async () => {
      try {
        const p = await mojProfil();
        if (czekaNaRole(p)) { pokazToast("Uprawnienia nie zostały jeszcze nadane"); return; }
        setSesja((s) => (s ? { ...s } : s)); // ponowne wczytanie profilu, przypisań i budów
      } catch (e) { console.error(e); pokazToast("Nie udało się sprawdzić uprawnień"); }
    }} />;
  }

  const ksiegowosc = jestKsiegowosc(profil);
  const handlowiec = jestHandlowiec(profil);
  const nawigacja = { onWplywy: () => setWidok("wplywy"), onNarada: () => setWidok("narada"), ksiegowosc, handlowiec };
  const opakuj = (el) => <NawCtx.Provider value={nawigacja}>{el}</NawCtx.Provider>;
  const wylogujIStart = async () => { await wyloguj(); setWidok("form"); };

  // ==========================================================================
  //  WPŁYWY OD KONTRAHENTÓW — dla wszystkich ról. Księgowość widzi wyłącznie
  //  Wpływy i „Kto co prowadzi” (każda inna wartość `widok` jest tu przekierowywana).
  // ==========================================================================
  if ((ksiegowosc && widok !== "koordynacja-pm") || widok === "wplywy") {
    return opakuj(
      <WidokWplywy
        profil={profil}
        jestAdmin={profil?.rola === "admin"}
        email={profil?.email}
        pokazToast={pokazToast}
        onForm={() => setWidok("form")}
        onArchiwum={otworzArchiwum}
        onCashflow={() => setWidok("cashflow")}
        onKoordynacja={() => setWidok("koordynacja-pm")}
        onAdmin={() => setWidok("admin")}
        onWyloguj={wylogujIStart}
      />
    );
  }

  // ==========================================================================
  //  NARADA — notatka z cotygodniowej narady (Admin i PM)
  // ==========================================================================
  if (widok === "narada" || handlowiec) { // handlowiec: każdy inny widok → Narada
    return opakuj(
      <WidokNarada
        profil={profil}
        jestAdmin={profil?.rola === "admin"}
        email={profil?.email}
        pokazToast={pokazToast}
        onForm={() => setWidok("form")}
        onArchiwum={otworzArchiwum}
        onCashflow={() => setWidok("cashflow")}
        onKoordynacja={() => setWidok("koordynacja-pm")}
        onAdmin={() => setWidok("admin")}
        onWyloguj={wylogujIStart}
      />
    );
  }

  // ==========================================================================
  //  WIDOK PODGLĄDU / PDF (nowy raport z formularza)
  // ==========================================================================
  if (widok === "preview") {
    // raportId = zapisanyId: linki do raportu dostępne, gdy raport jest już w bazie
    return opakuj(<PodgladPDF form={form} raportId={zapisanyId} onBack={() => setWidok("form")} nazwaPliku={nazwaPliku(form)} jestAdmin={profil?.rola === "admin"} />);
  }

  // ==========================================================================
  //  WIDOK PODGLĄDU / PDF (raport otwarty z archiwum) — read-only
  // ==========================================================================
  if (widok === "preview-arch" && podgladForm) {
    return opakuj(<PodgladPDF form={podgladForm} raportId={podgladForm.id} onBack={() => { setWidok("archiwum"); setPodgladForm(null); }} nazwaPliku={nazwaPliku(podgladForm)} jestAdmin={profil?.rola === "admin"} />);
  }

  // ==========================================================================
  //  WIDOK ARCHIWUM
  // ==========================================================================
  if (widok === "archiwum") {
    return opakuj(
      <WidokArchiwum
        raporty={archRaporty}
        inwestycje={archInw.projekty}
        przypisania={archInw.przypisania}
        uzytkownicy={archInw.uzytkownicy}
        ladowanie={archLadowanie}
        filtr={archFiltr}
        setFiltr={setArchFiltr}
        onOdswiez={wczytajArchiwum}
        onOtworz={otworzRaportZArchiwum}
        onEdytuj={edytujRaportZArchiwum}
        onUsun={usunRaportZArchiwum}
        mozeEdytowac={mozeEdytowac}
        godzinyDoEdycji={godzinyDoEdycji}
        onPozwolEdycje={pozwolNaEdycje}
        onCofnijEdycje={cofnijPozwolenieEdycji}
        onNowyRaport={() => setWidok("form")}
        jestAdmin={profil?.rola === "admin"}
        email={profil?.email}
        onForm={() => setWidok("form")}
        onCashflow={() => setWidok("cashflow")}
        onKoordynacja={() => setWidok("koordynacja-pm")}
        onAdmin={() => setWidok("admin")}
        onWyloguj={async () => { await wyloguj(); setWidok("form"); }}
      />
    );
  }

  // ==========================================================================
  //  WIDOK CASHFLOW GLOBALNEGO (dla wszystkich zalogowanych)
  // ==========================================================================
  if (widok === "cashflow") {
    return opakuj(
      <WidokCashflowGlobalny
        jestAdmin={profil?.rola === "admin"}
        email={profil?.email}
        pokazToast={pokazToast}
        onForm={() => setWidok("form")}
        onArchiwum={otworzArchiwum}
        onKoordynacja={() => setWidok("koordynacja-pm")}
        onAdmin={() => setWidok("admin")}
        onWyloguj={async () => { await wyloguj(); setWidok("form"); }}
      />
    );
  }

  // ==========================================================================
  //  WIDOK "KTO CO PROWADZI" (dla wszystkich zalogowanych)
  // ==========================================================================
  if (widok === "koordynacja-pm") {
    return opakuj(
      <WidokKtoCoProwadzi
        jestAdmin={profil?.rola === "admin"}
        email={profil?.email}
        pokazToast={pokazToast}
        onForm={() => setWidok("form")}
        onArchiwum={otworzArchiwum}
        onCashflow={() => setWidok("cashflow")}
        onAdmin={() => setWidok("admin")}
        onWyloguj={async () => { await wyloguj(); setWidok("form"); }}
      />
    );
  }

  // ==========================================================================
  //  WIDOK PANELU ADMINA (tylko dla roli admin)
  // ==========================================================================
  if (widok === "admin" && profil?.rola === "admin") {
    return opakuj(
      <PanelAdmina
        pokazToast={pokazToast}
        email={profil?.email}
        onForm={() => setWidok("form")}
        onArchiwum={otworzArchiwum}
        onCashflow={() => setWidok("cashflow")}
        onKoordynacja={() => setWidok("koordynacja-pm")}
        onWyloguj={async () => { await wyloguj(); setWidok("form"); }}
      />
    );
  }

  // ==========================================================================
  //  WIDOK FORMULARZA
  // ==========================================================================
  return opakuj(
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", background: C.jasny, minHeight: "100vh", color: C.czarny }}>
      <style>{globalCSS}</style>

      {/* Pasek górny */}
      <PasekNawigacji
        aktywny="form"
        jestAdmin={profil?.rola === "admin"}
        email={profil?.email}
        onForm={() => setWidok("form")}
        onArchiwum={otworzArchiwum}
        onCashflow={() => setWidok("cashflow")}
        onKoordynacja={() => setWidok("koordynacja-pm")}
        onAdmin={() => setWidok("admin")}
        onWyloguj={async () => { await wyloguj(); setWidok("form"); }}
      />

      <main className="ekran-formularz" style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 24px 120px" }}>

        {przywroconoDraft && (
          <div style={{ marginBottom: 16, padding: "10px 16px", background: C.zoltyJasny, border: `1px solid ${C.zolty}`, borderRadius: 8, display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, fontSize: 13, flexWrap: "wrap" }}>
            <span>↩︎ <strong>Przywrócono niezapisaną wersję roboczą</strong>{przywroconoDraft.ts ? ` (z ${new Date(przywroconoDraft.ts).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })})` : ""}. Kontynuuj pracę albo wyczyść formularz.</span>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={miniBtn} onClick={() => setPrzywroconoDraft(null)}>OK, kontynuuję</button>
              <button style={{ ...miniBtn, borderColor: C.czerwony, color: C.czerwony, fontWeight: 700 }} onClick={wyczyscFormularz}>Wyczyść</button>
            </div>
          </div>
        )}

        {/* Pasek akcji: wybór projektu z listy */}
        <section style={card}>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 16, alignItems: "flex-end", justifyContent: "space-between" }}>
            <div style={{ flex: "1 1 320px" }}>
              <label style={lbl}>Inwestycja</label>
              <select
                key={selectKey}
                style={inp}
                value={form.projekt}
                onChange={(e) => wybierzProjekt(e.target.value)}
              >
                <option value="">— wybierz budowę —</option>
                {projekty.map((p) => (
                  <option key={p.id} value={p.nazwa}>{p.nazwa}</option>
                ))}
              </select>
              {projekty.length === 0 && (
                <div style={{ marginTop: 6, fontSize: 12, color: C.szary }}>
                  Brak budów na liście — administrator dodaje je w bazie (tabela „projekty”).
                </div>
              )}
            </div>
          </div>
          {form.projekt && (
            <div style={{ marginTop: 14, padding: "10px 14px", background: C.zoltyJasny, borderLeft: `4px solid ${C.zolty}`, borderRadius: 4, fontSize: 13 }}>
              Raport <strong>nr {form.numer}</strong> dla budowy <strong>{form.projekt}</strong>
              {form.okresOd ? <> · okres <strong>{fmtPL(form.okresOd)} – {fmtPL(form.okresDo)}</strong></> : <> · pierwszy raport tej budowy</>}
            </div>
          )}
        </section>

        {/* Nagłówek raportu */}
        <Sekcja tytul="Nagłówek">
          <div style={grid3}>
            <Pole label="Numer raportu"><input style={inp} value={form.numer} onChange={(e) => upd("numer", e.target.value)} /></Pole>
            <Pole label="Raport za okres — od"><input type="date" style={inp} value={form.okresOd} onChange={(e) => upd("okresOd", e.target.value)} /></Pole>
            <Pole label="Raport za okres — do"><input type="date" style={inp} value={form.okresDo} onChange={(e) => upd("okresDo", e.target.value)} /></Pole>
          </div>
          <p style={{ fontSize: 12.5, color: C.szary, margin: "-6px 0 12px", lineHeight: 1.5 }}>
            „Raport za okres” to <strong>przedział raportowania</strong> (nie czas trwania całego projektu): od dnia zakończenia poprzedniego raportu do dnia opracowania bieżącego. Daty całej inwestycji wpisujesz w sekcji „Kluczowe daty”.
          </p>
          <Pole label="Adres budowy"><input style={inp} value={form.adres} onChange={(e) => upd("adres", e.target.value)} placeholder="np. ul. Obozowa, Kraków" /></Pole>
          <Pole label="Pełny tytuł zadania"><textarea style={ta} value={form.tytulZadania} onChange={(e) => upd("tytulZadania", e.target.value)} placeholder="np. Budowa zespołu budynków mieszkalnych..." /></Pole>
          <div style={{ marginTop: 4 }}>
            <label style={lbl}>Grafika inwestycji (wizualizacja / rendering — wyświetlana w nagłówku raportu)</label>
            {!form.grafikaInwestycji ? (
              <>
                <button style={btnGhost} onClick={() => grafikaInputRef.current?.click()}>+ Dodaj grafikę inwestycji</button>
                <input ref={grafikaInputRef} type="file" accept="image/*" style={{ display: "none" }} onChange={dodajGrafike} />
              </>
            ) : (
              <div style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: 12, background: C.bialy, border: `1px solid ${C.linia}`, borderRadius: 6 }}>
                <img src={form.grafikaInwestycji.dataUrl} alt="" style={{ width: 220, maxHeight: 150, objectFit: "contain", borderRadius: 4 }} />
                <div>
                  <div style={{ fontSize: 13, marginBottom: 8 }}>{form.grafikaInwestycji.nazwa}</div>
                  <button style={{ ...miniBtn, color: "#C0392B", borderColor: "#E0B4B4" }} onClick={usunGrafike}>Usuń grafikę</button>
                </div>
              </div>
            )}
          </div>
        </Sekcja>

        {/* Kluczowe daty */}
        <Sekcja tytul="Kluczowe daty">
          <div style={grid3}>
            <Pole label="Rozpoczęcie budowy"><input type="date" style={inp} value={form.rozpoczecie} onChange={(e) => upd("rozpoczecie", e.target.value)} /></Pole>
            <Pole label="Zakończenie robót"><input type="date" style={inp} value={form.zakonczenieRobot} onChange={(e) => upd("zakonczenieRobot", e.target.value)} /></Pole>
            <Pole label="Pozwolenie na użytkowanie">
              <input type="date" style={{ ...inp, opacity: form.pnuNieDotyczy ? 0.45 : 1, background: form.pnuNieDotyczy ? C.jasny : inp.background, cursor: form.pnuNieDotyczy ? "not-allowed" : "auto" }}
                value={form.pnuNieDotyczy ? "" : form.pnu}
                disabled={form.pnuNieDotyczy}
                onChange={(e) => upd("pnu", e.target.value)} />
              <label style={{ display: "flex", alignItems: "center", gap: 7, marginTop: 7, fontSize: 13, color: C.szary, cursor: "pointer", userSelect: "none" }}>
                <input type="checkbox" checked={!!form.pnuNieDotyczy}
                  onChange={(e) => upd("pnuNieDotyczy", e.target.checked)}
                  style={{ width: 15, height: 15, cursor: "pointer", accentColor: C.zolty }} />
                Nie dotyczy (poza zakresem)
              </label>
            </Pole>
          </div>
          <div style={grid2}>
            <Pole label="Opracował"><input style={inp} value={form.opracowal} onChange={(e) => upd("opracowal", e.target.value)} placeholder="Imię i nazwisko" /></Pole>
            <Pole label="Data opracowania"><input type="date" style={inp} value={form.dataOpracowania} onChange={(e) => upd("dataOpracowania", e.target.value)} /></Pole>
          </div>
        </Sekcja>

        <Sekcja tytul="Informacje ogólne">
          <Pole label="Stan zaawansowania względem harmonogramu">
            <RichEdytor value={form.infoOgolne} onChange={(v) => upd("infoOgolne", v)} poleAI={NAZWA_SEKCJI_AI.infoOgolne} placeholder="Rzetelny opis stanu zaawansowania robót w odniesieniu do harmonogramu..." minHeight={120} />
          </Pole>
          <Pole label="Opóźnienia (pozycja / liczba dni / termin i sposób nadrobienia)">
            <RichEdytor value={form.opoznienia} onChange={(v) => upd("opoznienia", v)} poleAI={NAZWA_SEKCJI_AI.opoznienia} placeholder="Jeśli występuje opóźnienie: która pozycja, ile dni, jak i do kiedy zostanie nadrobione..." />
          </Pole>
        </Sekcja>

        <Sekcja tytul="Wykonawcy prac">
          <RichEdytor value={form.wykonawcy} onChange={(v) => upd("wykonawcy", v)} poleAI={NAZWA_SEKCJI_AI.wykonawcy} placeholder="Lista wykonawców i status prac każdego z nich..." minHeight={120} />
        </Sekcja>

        <Sekcja tytul="Przetargi">
          <RichEdytor value={form.przetargi} onChange={(v) => upd("przetargi", v)} poleAI={NAZWA_SEKCJI_AI.przetargi} placeholder="Rozstrzygnięte i prowadzone przetargi..." />
        </Sekcja>

        <Sekcja tytul="Sprawy ogólne budowy">
          <RichEdytor value={form.sprawyBudowy} onChange={(v) => upd("sprawyBudowy", v)} poleAI={NAZWA_SEKCJI_AI.sprawyBudowy} placeholder="Rozliczenia, roboty dodatkowe, umowy/aneksy, ustalenia z narad, BHP..." />
        </Sekcja>

        <Sekcja tytul="Sprawy dotyczące Inwestora">
          <RichEdytor value={form.sprawyInwestora} onChange={(v) => upd("sprawyInwestora", v)} poleAI={NAZWA_SEKCJI_AI.sprawyInwestora} placeholder="Projekt, zmiany lokatorskie, optymalizacje, zgody/pozwolenia, rozliczenia..." />
        </Sekcja>

        <Sekcja tytul="Teren placu budowy">
          <RichEdytor value={form.placBudowy} onChange={(v) => upd("placBudowy", v)} poleAI={NAZWA_SEKCJI_AI.placBudowy} placeholder="Organizacja, ochrona, inne..." />
        </Sekcja>

        {/* Harmonogram */}
        <Sekcja tytul="Harmonogram budowy (pozycje ZZK)">
          <div style={{ display: "flex", marginTop: -2, marginBottom: 16, borderRadius: 6, overflow: "hidden", border: `1px solid ${C.linia}`, background: "#FFFDF5" }}>
            <div style={{ width: 5, background: C.zolty, flexShrink: 0 }} />
            <div style={{ padding: "12px 16px", fontSize: 13, color: C.czarny, lineHeight: 1.55 }}>
              <div style={{ marginBottom: 6 }}><strong>Start (umowa)</strong> i <strong>Koniec (umowa)</strong> — pierwotne daty z umowy (stałe, nie zmieniamy ich w trakcie).</div>
              <div style={{ marginBottom: 6 }}><strong>Koniec (prognoza/rzecz.)</strong> — po wpisaniu końca z umowy podpowiada się ta sama data; dla pozycji ukończonej (100%) wpisz datę faktyczną, dla pozycji w toku — przewidywaną datę zakończenia. Gdy termin minie, a pozycja nie jest na 100%, pole podświetli się na czerwono i trzeba je zaktualizować przed zapisem.</div>
              <div style={{ marginBottom: 6 }}><strong>% wykonania</strong> — 100% oznacza pozycję ukończoną; mniej = pozycja w toku.</div>
              <div><strong>Opóźnienie</strong> liczy się samo (zakończenie rzeczywiste minus planowane). Pod pozycją możesz dodać <strong>podpozycje</strong> — wtedy jej daty, % i opóźnienie wyliczą się z nich automatycznie (jak w MS&nbsp;Project).</div>
            </div>
          </div>
          {(() => {
            const sp = sredniPostep(form.harmonogram);
            return (
              <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap", margin: "0 0 12px", padding: "10px 14px", background: "#F3F0E8", borderLeft: `4px solid ${C.zolty}` }} title={opisMetodyPostepu(form.harmonogram)}>
                <div style={{ fontSize: 13, color: C.czarny }}>
                  Zaawansowanie budowy na dzień {fmtPL(form.dataOpracowania) || "raportu"}:{" "}
                  <strong style={{ fontFamily: C.mono, fontSize: 15 }}>{sp == null ? "—" : `${sp}%`}</strong>
                </div>
                <PasekPostepu proc={sp} szer={180} />
                <div style={{ fontSize: 11, color: C.szary }}>{opisMetodyPostepu(form.harmonogram)}</div>
              </div>
            );
          })()}
          <div className="tabela-scroll-own" style={{ overflowX: "auto" }}>
            <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 680 }}>
              <thead>
                <tr>
                  <th style={thHarm}>#</th>
                  <th style={{ ...thHarm, textAlign: "left", minWidth: 220 }}>Zadanie</th>
                  <th style={thHarm}>Start (umowa)</th>
                  <th style={thHarm}>Koniec (umowa)</th>
                  <th style={thHarm}>Koniec (prognoza/rzecz.)</th>
                  <th style={thHarm}>% wyk.</th>
                  <th style={thHarm}>Opóźnienie</th>
                  {cashflowWlaczony && <th style={thHarm}>Wartość umowy (zł)</th>}
                  <th style={thHarm}></th>
                </tr>
              </thead>
              <tbody>
                {(form.harmonogram || pustyHarmonogram()).map((r, i) => {
                  const ef = efektywnyWiersz(r);
                  const sumaryczny = ef._sumaryczny;
                  const op = obliczOpoznienie(ef, form.dataOpracowania);
                  const pod = Array.isArray(r.pod) ? r.pod : [];
                  const wymaga = !sumaryczny && wymagaUzupelnienia(r, form.dataOpracowania);
                  return (
                    <React.Fragment key={i}>
                      {/* Wiersz główny (zadanie) — wyróżniony; pola zablokowane gdy ma podpozycje */}
                      <tr style={{ background: sumaryczny ? "#F3F0E8" : "transparent" }}>
                        <td style={{ ...tdHarm, textAlign: "center", color: C.szary, fontWeight: 700 }}>{i + 1}</td>
                        <td style={{ ...tdHarm, textAlign: "left", fontWeight: 700 }}>
                          <span style={{ color: C.zolty, marginRight: 6, fontSize: 8, verticalAlign: "middle" }}>●</span>{r.zadanie}
                          {wymaga && <div style={{ fontSize: 11, color: "#C0392B", fontWeight: 600, marginTop: 2 }}>⚠ uzupełnij prognozę</div>}
                        </td>
                        {sumaryczny ? (
                          <>
                            <td style={{ ...tdHarm, textAlign: "center", fontWeight: 600, color: C.czarny }}>{fmtPL(ef.start) || "—"}</td>
                            <td style={{ ...tdHarm, textAlign: "center", fontWeight: 600, color: C.czarny }}>{fmtPL(ef.koniec) || "—"}</td>
                            <td style={{ ...tdHarm, textAlign: "center", fontWeight: 700, color: C.czarny, background: C.zoltyJasny }}>{fmtPL(ef.rzecz) || "—"}</td>
                            <td style={{ ...tdHarm, textAlign: "center", fontWeight: 700, color: C.czarny }}>{ef.proc !== "" ? `${ef.proc}%` : "—"}</td>
                          </>
                        ) : (
                          <>
                            <td style={tdHarm}><input type="date" style={cellInp} value={r.start} onChange={(e) => updHarm(i, "start", e.target.value)} /></td>
                            <td style={tdHarm}><input type="date" style={cellInp} value={r.koniec} onChange={(e) => updHarm(i, "koniec", e.target.value)} /></td>
                            <td style={{ ...tdHarm, background: C.zoltyJasny }}><input type="date" style={{ ...cellInp, background: "transparent", fontWeight: 700, ...(wymaga ? { border: "2px solid #C0392B", outline: "none" } : {}) }} value={r.rzecz} onChange={(e) => updHarm(i, "rzecz", e.target.value)} /></td>
                            <td style={tdHarm}><input type="number" min="0" max="100" style={{ ...cellInp, width: 64, textAlign: "center" }} value={r.proc} onChange={(e) => updHarm(i, "proc", e.target.value)} placeholder="—" /></td>
                          </>
                        )}
                        <td style={{ ...tdHarm, textAlign: "center", color: op ? "#C0392B" : C.szary, fontWeight: op ? 700 : 400 }}>{op || "—"}</td>
                        {cashflowWlaczony && (() => {
                          const podKwoty = sumaryczny && pod.reduce((s, p) => s + (parseFloat(p.kwota) || 0), 0) > 0;
                          if (podKwoty) {
                            // suma z podpozycji — bez edycji
                            const suma = pod.reduce((s, p) => s + (parseFloat(p.kwota) || 0), 0);
                            return <td style={{ ...tdHarm, textAlign: "right", fontWeight: 700, color: C.szary }} title="Suma z podpozycji">{suma.toLocaleString("pl-PL")}</td>;
                          }
                          return <td style={tdHarm}><input type="number" min="0" step="1000" style={{ ...cellInp, width: 120, textAlign: "right" }} value={r.kwota || ""} onChange={(e) => updHarm(i, "kwota", e.target.value)} placeholder="—" /></td>;
                        })()}
                        <td style={{ ...tdHarm, textAlign: "center" }}>
                          <button type="button" onClick={() => dodajPodpozycje(i)} title="Dodaj podpozycję"
                            style={{ border: `1px solid ${C.linia}`, background: C.bialy, borderRadius: 4, cursor: "pointer", fontSize: 16, lineHeight: 1, width: 26, height: 26, color: C.czarny }}>+</button>
                        </td>
                      </tr>
                      {/* Podpozycje — cieńsze, wcięte */}
                      {pod.map((p, j) => {
                        const wymagaP = wymagaUzupelnienia(p, form.dataOpracowania);
                        return (
                        <tr key={`${i}-${j}`} style={{ background: "#FCFBF8" }}>
                          <td style={{ ...tdHarm, textAlign: "right", color: "#A09A88", fontSize: 11 }}>{i + 1}.{j + 1}</td>
                          <td style={{ ...tdHarm, textAlign: "left", paddingLeft: 22 }}>
                            <input type="text" style={{ ...cellInp, fontWeight: 400 }} value={p.zadanie} onChange={(e) => updPodpozycje(i, j, "zadanie", e.target.value)} placeholder="nazwa podpozycji" />
                            {wymagaP && <div style={{ fontSize: 10, color: "#C0392B", fontWeight: 600, marginTop: 2 }}>⚠ uzupełnij prognozę</div>}
                          </td>
                          <td style={tdHarm}><input type="date" style={cellInp} value={p.start} onChange={(e) => updPodpozycje(i, j, "start", e.target.value)} /></td>
                          <td style={tdHarm}><input type="date" style={cellInp} value={p.koniec} onChange={(e) => updPodpozycje(i, j, "koniec", e.target.value)} /></td>
                          <td style={tdHarm}><input type="date" style={{ ...cellInp, ...(wymagaP ? { border: "2px solid #B22", outline: "none" } : {}) }} value={p.rzecz} onChange={(e) => updPodpozycje(i, j, "rzecz", e.target.value)} /></td>
                          <td style={tdHarm}><input type="number" min="0" max="100" style={{ ...cellInp, width: 64, textAlign: "center" }} value={p.proc} onChange={(e) => updPodpozycje(i, j, "proc", e.target.value)} placeholder="—" /></td>
                          <td style={{ ...tdHarm, textAlign: "center", color: obliczOpoznienie(p, form.dataOpracowania) ? "#C0392B" : C.szary, fontSize: 12 }}>{obliczOpoznienie(p, form.dataOpracowania) || "—"}</td>
                          {cashflowWlaczony && <td style={tdHarm}><input type="number" min="0" step="1000" style={{ ...cellInp, width: 110, textAlign: "right" }} value={p.kwota || ""} onChange={(e) => updPodpozycje(i, j, "kwota", e.target.value)} placeholder="—" /></td>}
                          <td style={{ ...tdHarm, textAlign: "center" }}>
                            <button type="button" onClick={() => usunPodpozycje(i, j)} title="Usuń podpozycję"
                              style={{ border: `1px solid ${C.linia}`, background: C.bialy, borderRadius: 4, cursor: "pointer", fontSize: 14, lineHeight: 1, width: 26, height: 26, color: "#C0392B" }}>×</button>
                          </td>
                        </tr>
                        );
                      })}
                    </React.Fragment>
                  );
                })}
              </tbody>
              {(() => {
                const h = form.harmonogram || [];
                const konce = [], starty = [];
                for (const w of h) {
                  const ef = efektywnyWiersz(w);
                  if (ef.start) starty.push(ef.start);
                  const kon = ef.rzecz || ef.koniec;
                  if (kon) konce.push(kon);
                }
                const dataMin = starty.sort()[0] || "";
                const dataMax = konce.sort()[konce.length - 1] || "";
                const opoz = opoznienieInwestycji(h, form.dataOpracowania);
                const sumaKwot = sumaWartosciUmowy(h);
                const stopTd = { padding: "6px 8px", borderTop: `2px solid ${C.czarny}`, background: "#F3F0E8", fontSize: 12, fontWeight: 700 };
                const postepCaly = sredniPostep(h);
                return (
                  <tfoot>
                    <tr>
                      <td style={{ ...stopTd, textAlign: "center" }}>Σ</td>
                      <td style={{ ...stopTd, textAlign: "left" }}>PODSUMOWANIE ({h.length} zadań)</td>
                      <td style={{ ...stopTd, textAlign: "center", fontWeight: 400, color: C.szary }} title="Najwcześniejszy start">{dataMin ? fmtPL(dataMin) : "—"}</td>
                      <td style={{ ...stopTd, textAlign: "center", fontWeight: 400, color: C.szary }} colSpan={2} title="Najpóźniejszy koniec (prognoza/rzecz.)">{dataMax ? fmtPL(dataMax) : "—"}</td>
                      <td style={{ ...stopTd, textAlign: "center" }} title={`Zaawansowanie budowy na dzień raportu. ${opisMetodyPostepu(h)}`}>{postepCaly == null ? "—" : `${postepCaly}%`}</td>
                      <td style={{ ...stopTd, textAlign: "center", color: opoz && opoz.dni > 0 ? "#B22222" : "#1B7A3D" }} title="Opóźnienie całej inwestycji (jak w archiwum)">
                        {opoz ? (opoz.dni > 0 ? `${opoz.dni} dni` : "brak") : "—"}
                      </td>
                      {cashflowWlaczony && <td style={{ ...stopTd, textAlign: "right" }} title="Suma wartości umowy">{sumaKwot ? Math.round(sumaKwot).toLocaleString("pl-PL") : "—"}</td>}
                      <td style={stopTd}></td>
                    </tr>
                  </tfoot>
                );
              })()}
            </table>
          </div>

          {/* CASHFLOW — przycisk włączający + sekcja wyników */}
          <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.linia}` }}>
            {!cashflowWlaczony ? (
              <>
                <label style={lbl}>Harmonogram finansowy (wartość umowy rozłożona w czasie)
                  {pierwszyRaportForm && <span style={{ marginLeft: 8, fontFamily: C.mono, fontSize: 9, fontWeight: 700, color: C.czerwony, background: "#FBECEA", padding: "2px 7px", borderRadius: 999, letterSpacing: "0.06em" }}>WYMAGANE — RAPORT NR 1</span>}
                </label>
                {pierwszyRaportForm && (
                  <p style={{ fontSize: 12.5, color: C.czerwony, marginTop: 2, marginBottom: 8, lineHeight: 1.5 }}>
                    To pierwszy raport tej inwestycji — cashflow jest obowiązkowy. Ustanawia bazę finansową dziedziczoną przez kolejne raporty. Wartość umowy trzeba podać przy każdej pozycji harmonogramu, która ma wpisane daty (pozycje bez dat pomijamy).
                  </p>
                )}
                <p style={{ fontSize: 12, color: C.szary, marginTop: -2, marginBottom: 10 }}>
                  Włącz, aby przy zadaniach harmonogramu pojawiła się kolumna „Wartość umowy". Na jej podstawie oraz dat i procentu zaawansowania powstanie miesięczne zestawienie sprzedaży (narastająco). Kwoty można podać na zadaniu głównym lub podpozycjach.
                </p>
                <button style={pierwszyRaportForm ? btnPrimary : btnGhost} onClick={() => setCashflowWlaczony(true)}>+ Utwórz harmonogram finansowy</button>
              </>
            ) : (
              <>
                <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap", marginBottom: 10 }}>
                  <label style={{ ...lbl, marginBottom: 0 }}>Harmonogram finansowy
                    {pierwszyRaportForm && <span style={{ marginLeft: 8, fontFamily: C.mono, fontSize: 9, fontWeight: 700, color: C.czerwony, background: "#FBECEA", padding: "2px 7px", borderRadius: 999, letterSpacing: "0.06em" }}>WYMAGANE — RAPORT NR 1</span>}
                  </label>
                  <button style={{ ...miniBtn, color: "#C0392B", borderColor: "#E0B4B4" }}
                    onClick={() => {
                      const ostrz = pierwszyRaportForm
                        ? "Harmonogram finansowy jest OBOWIĄZKOWY dla pierwszego raportu inwestycji — bez niego nie zapiszesz raportu. Wyłączyć mimo to? Wpisane wartości umowy zostaną usunięte."
                        : "Wyłączyć harmonogram finansowy? Wpisane wartości umowy zostaną usunięte z tego raportu.";
                      if (window.confirm(ostrz)) { wyczyscKwoty(); setCashflowWlaczony(false); }
                    }}>
                    Usuń cashflow
                  </button>
                </div>
                {(() => {
                  if (!harmonogramMaKwoty(form.harmonogram)) {
                    return <p style={{ fontSize: 12.5, color: C.szary, fontStyle: "italic" }}>Wpisz wartości umowy przy zadaniach powyżej, aby zobaczyć zestawienie.</p>;
                  }
                  const macierz = macierzCashflow(form.harmonogram);
                  return (
                    <div>
                      <MacierzCashflow dane={macierz} />
                      <p style={{ fontSize: 11.5, color: C.szary, marginTop: 8, fontStyle: "italic" }}>
                        Rozkład kalendarzowy wg dat: start umowny, koniec prognoza/rzeczywista (gdy pusty — koniec umowny). Kwota zadania dzielona proporcjonalnie do liczby dni w miesiącu.
                      </p>
                    </div>
                  );
                })()}
              </>
            )}
          </div>

          {/* Eksport dla inwestora — sam harmonogram + cashflow do .xlsx (załącznik do maila) */}
          <div style={{ marginTop: 20, paddingTop: 16, borderTop: `1px solid ${C.linia}`, display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap" }}>
            <button type="button" style={btnExcel} onClick={() => eksportHarmonogramCashflow(form)}
              title="Pobierz sam harmonogram robót i harmonogram finansowy jako plik Excel — gotowy załącznik do maila (np. dla inwestora)">
              {ETYKIETA_EXCEL}
            </button>
            <span style={{ fontSize: 12, color: C.szary, lineHeight: 1.5, maxWidth: 460 }}>
              Osobny plik <strong>.xlsx</strong> z samym harmonogramem i {harmonogramMaKwoty(form.harmonogram) ? "harmonogramem finansowym" : "harmonogramem finansowym (gdy uzupełnisz wartości umowy)"} — bez opisów, zdjęć i oceny PM. Kwoty i daty jako edytowalne liczby, do wysłania inwestorowi.
            </span>
          </div>

        </Sekcja>

        {/* Zdjęcia */}
        <Sekcja tytul={`Dokumentacja fotograficzna ${form.zdjecia.length ? `(${form.zdjecia.length})` : ""}`}>
          <button style={btnGhost} onClick={() => photoInputRef.current?.click()}>+ Dodaj zdjęcia</button>
          <input ref={photoInputRef} type="file" accept="image/*" multiple style={{ display: "none" }} onChange={dodajZdjecia} />
          {form.zdjecia.length === 0 && (
            <p style={{ color: C.szary, fontSize: 13, marginTop: 12 }}>Brak zdjęć. Dodaj dowolną liczbę — w PDF pojawią się jedno pod drugim, na całą szerokość.</p>
          )}
          <div style={{ marginTop: 16, display: "flex", flexDirection: "column", gap: 14 }}>
            {form.zdjecia.map((z, i) => (
              <div key={i} style={{ display: "flex", gap: 14, alignItems: "flex-start", padding: 12, background: C.bialy, border: `1px solid ${C.linia}`, borderRadius: 6 }}>
                <img src={z.dataUrl} alt="" style={{ width: 160, height: 120, objectFit: "contain", background: C.jasny, borderRadius: 4, flexShrink: 0 }} />
                <div style={{ flex: 1 }}>
                  <input style={{ ...inp, marginBottom: 8 }} value={z.opis} onChange={(e) => opisZdjecia(i, e.target.value)} placeholder="Podpis zdjęcia (opcjonalnie)" />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button style={miniBtn} onClick={() => przesunZdjecie(i, -1)} disabled={i === 0}>↑</button>
                    <button style={miniBtn} onClick={() => przesunZdjecie(i, 1)} disabled={i === form.zdjecia.length - 1}>↓</button>
                    <button style={{ ...miniBtn, color: "#C0392B", borderColor: "#E0B4B4" }} onClick={() => usunZdjecie(i)}>Usuń</button>
                  </div>
                </div>
              </div>
            ))}
          </div>
        </Sekcja>

        {/* Podsumowanie */}
        <Sekcja tytul="Podsumowanie (wymagany wybór)">
          {(() => {
            const wymuszone = harmonogramWymuszaZagrozenie(form.harmonogram, form.dataOpracowania);
            return (
              <>
                {PODSUMOWANIE_OPCJE.map((opt, idx) => {
                  const zablokowana = wymuszone && idx === 0; // „nie powoduje zagrożenia" — niedostępne
                  return (
                    <label key={opt} style={{ display: "flex", gap: 12, marginBottom: 12, fontSize: 14, cursor: zablokowana ? "not-allowed" : "pointer", alignItems: "flex-start", opacity: zablokowana ? 0.5 : 1 }}>
                      <input
                        type="radio"
                        name="podsum"
                        checked={form.podsumowanie === opt}
                        onChange={() => {
                          if (zablokowana) {
                            window.alert("Występujące opóźnienie w harmonogramie powoduje zagrożenie terminu zakończenia całości projektu. Nie można wybrać opcji „nie powoduje zagrożenia”.");
                            return;
                          }
                          upd("podsumowanie", opt);
                        }}
                        style={{ marginTop: 3, accentColor: C.czarny }}
                      />
                      <span>{opt}</span>
                    </label>
                  );
                })}
                {wymuszone && (
                  <div style={{ marginTop: 2, fontSize: 12.5, color: "#C0392B", background: "#FBECEA", borderLeft: "3px solid #B22", padding: "8px 12px", borderRadius: 4 }}>
                    Opóźnienie w harmonogramie opóźnia zakończenie całości projektu — status „zagrożenie” jest ustawiony automatycznie i zablokowany.
                  </div>
                )}
              </>
            );
          })()}
        </Sekcja>

      </main>

      {/* Dolny pasek akcji */}
      <footer style={{ position: "fixed", bottom: 0, left: 0, right: 0, background: C.bialy, borderTop: `1px solid ${C.linia}`, boxShadow: "0 -2px 10px rgba(0,0,0,0.05)", zIndex: 20 }}>
        <div className="stopka-wnetrze" style={{ maxWidth: 1080, margin: "0 auto", padding: "14px 24px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
          <span className="stopka-info" style={{ fontSize: 12, color: C.szary, maxWidth: 460, lineHeight: 1.45 }}>
            {niezapisaneZmiany
              ? <><strong>Masz niezapisane zmiany.</strong> Zapisz raport, aby móc go wygenerować (inaczej pominiesz np. dodane zdjęcia).</>
              : zapisanyId
                ? "Raport zapisany — możesz go wygenerować. Kolejny zapis nadpisze (aktualizacja)."
                : <>Najpierw <strong>zapisz raport w bazie</strong> — dopiero wtedy odblokuje się „Generuj raport".</>}
          </span>
          <div className="stopka-akcje" style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
            <button style={{ ...btnGhost, borderColor: C.linia, color: C.szary }} onClick={wyczyscFormularz} disabled={zapisywanie} title="Wyczyść widoczny formularz (i wersję roboczą). Zapisane raporty w bazie zostają.">
              Wyczyść
            </button>
            <button style={{ ...btnGhost, borderColor: C.zoltyDeep }} onClick={sprawdzRaportAI} disabled={zapisywanie || kontrolaAI?.trwa}
              title="Asystent AI sprawdzi spójność raportu (opóźnienia, podsumowanie, harmonogram, zmiany względem poprzedniego). Nie blokuje zapisu.">
              ✦ Sprawdź raport (AI)
            </button>
            <button style={btnGhost} onClick={zapiszArchiwum} disabled={zapisywanie}>
              {zapisywanie ? "Zapisywanie…" : zapisanyId ? "Aktualizuj raport" : "Zapisz raport w bazie"}
            </button>
            <button
              style={mozeGenerowac ? btnPrimary : { ...btnPrimary, opacity: 0.45, cursor: "not-allowed" }}
              onClick={generujPDF}
              disabled={!mozeGenerowac}
              title={mozeGenerowac ? "" : (zapisanyId ? "Masz niezapisane zmiany — najpierw zapisz raport" : "Najpierw zapisz raport w bazie")}
            >Generuj raport →</button>
          </div>
        </div>
      </footer>

      {kontrolaAI && <OknoKontroliAI stan={kontrolaAI} onZamknij={() => setKontrolaAI(null)} />}

      {toast && (
        <div style={{ position: "fixed", bottom: 80, left: "50%", transform: "translateX(-50%)", background: C.czarny, color: C.bialy, padding: "12px 22px", borderRadius: 8, fontSize: 14, zIndex: 50, boxShadow: "0 4px 20px rgba(0,0,0,0.25)" }}>
          {toast}
        </div>
      )}
    </div>
  );
}

/* ---------- EKRAN LOGOWANIA / REJESTRACJI -------------------------------- */
function EkranLogowania({ pokazToast, trybStartowy = "login", infoStartowe = "", email: emailSesji = "", onHasloUstawione }) {
  const [tryb, setTryb] = useState(trybStartowy); // login | rejestracja | reset | noweHaslo
  const [email, setEmail] = useState(emailSesji);
  const [haslo, setHaslo] = useState("");
  const [haslo2, setHaslo2] = useState("");
  const [busy, setBusy] = useState(false);
  const [info, setInfo] = useState(infoStartowe);

  async function submit() {
    setInfo("");
    if (tryb !== "noweHaslo" && !email.trim()) { setInfo("Podaj adres e-mail."); return; }
    if (tryb !== "reset" && haslo.length < 6) { setInfo("Hasło musi mieć min. 6 znaków."); return; }
    if (tryb === "noweHaslo" && haslo !== haslo2) { setInfo("Hasła nie są identyczne — popraw powtórzenie."); return; }
    setBusy(true);
    try {
      if (tryb === "noweHaslo") {
        await ustawNoweHaslo(haslo);
        onHasloUstawione?.();
        return;
      } else if (tryb === "login") {
        await zaloguj(email.trim(), haslo);
        // onAuthStateChange w komponencie głównym przejmie dalej
      } else if (tryb === "rejestracja") {
        await zarejestruj(email.trim(), haslo);
        setInfo("Konto utworzone. Sprawdź e-mail i kliknij link aktywacyjny, a następnie zaloguj się.");
        setTryb("login");
      } else if (tryb === "reset") {
        await resetHasla(email.trim());
        setInfo("Jeśli konto istnieje, wysłaliśmy link do resetu hasła na podany e-mail.");
      }
    } catch (e) {
      console.error(e);
      const m = String(e?.message || "");
      if (m.includes("Invalid login")) setInfo("Błędny e-mail lub hasło.");
      else if (m.includes("Email not confirmed")) setInfo("Potwierdź najpierw adres e-mail (link aktywacyjny).");
      else if (m.includes("already registered")) setInfo("Ten e-mail jest już zarejestrowany — zaloguj się.");
      else if (m.includes("should be different")) setInfo("Hasło musi różnić się od dotychczasowego.");
      else if (/password/i.test(m) && /weak|least|character/i.test(m)) setInfo("Hasło jest za słabe — wymagania Supabase: " + m);
      else setInfo("Wystąpił błąd. Spróbuj ponownie.");
    } finally {
      setBusy(false);
    }
  }

  const tytul = tryb === "login" ? "Zaloguj się" : tryb === "rejestracja" ? "Załóż konto" : tryb === "noweHaslo" ? "Ustaw nowe hasło" : "Reset hasła";

  const loginInp = { ...inp, background: C.ink2, border: "1px solid rgba(255,255,255,0.12)", color: C.bialy, marginBottom: 0 };
  const loginLab = { ...lbl, color: C.zoltyDeep };
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.czarny, fontFamily: "'Roboto', 'Segoe UI', system-ui, sans-serif", padding: 20 }}>
      <style>{globalCSS}</style>
      <div style={{ width: "100%", maxWidth: 420 }}>
        <div style={{ fontWeight: 900, fontSize: 30, color: C.bialy, letterSpacing: "-0.01em" }}>
          <span style={{ color: C.zolty }}>/</span>Abyard
        </div>
        <div style={{ fontFamily: C.mono, fontSize: 10.5, letterSpacing: "0.2em", textTransform: "uppercase", color: C.szary2, marginTop: 6 }}>/ Generator raportów z budowy</div>

        <h2 style={{ fontWeight: 900, fontSize: 34, color: C.bialy, margin: "30px 0 22px", letterSpacing: "-0.01em" }}>{tytul}</h2>

        <div style={{ marginBottom: 16 }}>
          <label style={loginLab}>Adres e-mail</label>
          <input style={{ ...loginInp, opacity: tryb === "noweHaslo" ? 0.6 : 1 }} type="email" value={email} readOnly={tryb === "noweHaslo"} onChange={(e) => setEmail(e.target.value)} placeholder="np. jkowalski@abyard.pl" autoComplete="username" />
        </div>

        {tryb !== "reset" && (
          <div style={{ marginBottom: 16 }}>
            <label style={loginLab}>{tryb === "noweHaslo" ? "Nowe hasło" : "Hasło"}</label>
            <input
              style={loginInp}
              type="password"
              value={haslo}
              onChange={(e) => setHaslo(e.target.value)}
              placeholder="min. 6 znaków"
              autoComplete={tryb === "login" ? "current-password" : "new-password"}
              onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
            />
          </div>
        )}

        {tryb === "noweHaslo" && (
          <div style={{ marginBottom: 16 }}>
            <label style={loginLab}>Powtórz nowe hasło</label>
            <input
              style={loginInp}
              type="password"
              value={haslo2}
              onChange={(e) => setHaslo2(e.target.value)}
              autoComplete="new-password"
              onKeyDown={(e) => { if (e.key === "Enter") submit(); }}
            />
          </div>
        )}

        {info && (
          <div style={{ fontSize: 13, color: info.includes("błąd") || info.includes("Błędny") || info.includes("Podaj") || info.includes("Hasło musi") || info.includes("Hasła nie") || info.includes("Hasło jest") || info.includes("Link z e-maila") ? "#F0A79E" : "#7DDBA0", marginBottom: 14, lineHeight: 1.4 }}>
            {info}
          </div>
        )}

        <button onClick={submit} disabled={busy} style={{ ...btnPrimary, width: "100%", padding: "13px", fontSize: 14, marginTop: 4, opacity: busy ? 0.6 : 1 }}>
          {busy ? "Proszę czekać…" : (tryb === "login" ? "Zaloguj się →" : tytul)}
        </button>

        <div style={{ fontFamily: C.mono, fontSize: 11, color: C.szary2, textAlign: "center", marginTop: 18, letterSpacing: "0.04em", lineHeight: 1.9 }}>
          {tryb === "login" && (
            <>
              <span onClick={() => { setTryb("rejestracja"); setInfo(""); }} style={linkStyl}>Załóż konto</span>
              {" · "}
              <span onClick={() => { setTryb("reset"); setInfo(""); }} style={linkStyl}>Nie pamiętam hasła</span>
            </>
          )}
          {tryb === "rejestracja" && (
            <span onClick={() => { setTryb("login"); setInfo(""); }} style={linkStyl}>Mam już konto — zaloguj się</span>
          )}
          {tryb === "reset" && (
            <span onClick={() => { setTryb("login"); setInfo(""); }} style={linkStyl}>← Wróć do logowania</span>
          )}
          {tryb === "noweHaslo" && (
            <span onClick={() => { wyloguj().catch(console.error); }} style={linkStyl}>Anuluj i wyloguj</span>
          )}
        </div>
      </div>
    </div>
  );
}
const linkStyl = { color: "#FBC441", cursor: "pointer", textDecoration: "none" };

/* ---------- PANEL ADMINISTRATORA ----------------------------------------- */
function PanelAdmina({ pokazToast, email, onForm, onArchiwum, onCashflow, onKoordynacja, onWyloguj }) {
  const [uzytkownicy, setUzytkownicy] = useState([]);
  const [projektyAll, setProjektyAll] = useState([]); // wszystkie aktywne
  const [przypisania, setPrzypisania] = useState([]);
  const [zakresy, setZakresy] = useState([]);
  const [terminyDomyslne, setTerminyDomyslne] = useState({});
  const [nieaktywne, setNieaktywne] = useState([]);
  const [raporty, setRaporty] = useState([]); // wszystkie raporty (lekkie) — do Koordynacji Inwestycji
  const [ladowanie, setLadowanie] = useState(true);
  const [nowaBudowa, setNowaBudowa] = useState("");
  const [wybranyPM, setWybranyPM] = useState("");
  const [zakladka, setZakladka] = useState("zarzadzanie"); // zarzadzanie | koordynacja
  const [kompresja, setKompresja] = useState(null); // stan jednorazowej kompresji zdjęć w Storage

  async function wczytaj() {
    setLadowanie(true);
    try {
      const [u, p, prz, zak, term, nieakt, rap] = await Promise.all([
        listaUzytkownikow(),
        listaAktywnychProjektow(),
        listaPrzypisan(),
        listaZakresow(),
        terminyZHarmonogramu(),
        listaNieaktywnychProjektow(),
        listaWszystkichRaportow(),
      ]);
      setUzytkownicy(u);
      setProjektyAll(p);
      setPrzypisania(prz);
      setZakresy(zak);
      setTerminyDomyslne(term);
      setNieaktywne(nieakt);
      setRaporty(rap);
      if (!wybranyPM && u.length) setWybranyPM(u[0].id);
    } catch (e) {
      console.error(e);
      pokazToast("Błąd wczytywania danych panelu");
    } finally {
      setLadowanie(false);
    }
  }
  useEffect(() => { wczytaj(); /* eslint-disable-next-line */ }, []);

  async function utworzBudowe() {
    const nazwa = nowaBudowa.trim();
    if (!nazwa) return;
    try {
      await dodajProjekt(nazwa);
      setNowaBudowa("");
      pokazToast(`Dodano inwestycję „${nazwa}”`);
      wczytaj();
    } catch (e) {
      console.error(e);
      pokazToast(String(e?.message || "").includes("duplicate") ? "Taka budowa już istnieje" : "Błąd dodawania budowy");
    }
  }

  // Jednorazowa kompresja istniejących zdjęć w Storage. Robimy to w przeglądarce
  // (admin jest zalogowany → ma prawo zapisu; sieć do Supabase dostępna) — pobieramy
  // każdy obiekt, przepakowujemy przez kompresujObraz i NADPISUJEMY tę samą ścieżkę
  // (URL-e w bazie bez zmian). Idempotentne: pomija pliki już małe / bez realnego zysku.
  function paramyKompresji(sciezka) {
    if (sciezka.includes("/grafika")) return { max: 2600, jakosc: 0.88 };
    if (sciezka.includes("/harmonogram")) return { max: 2000, jakosc: 0.85 };
    return { max: 1600, jakosc: 0.8 }; // zdjęcia dokumentacji
  }
  async function uruchomKompresje() {
    if (kompresja?.trwa) return;
    if (!window.confirm("Skompresować istniejące zdjęcia w bazie?\n\nOperacja nadpisuje pliki w Storage (linki i raporty pozostają bez zmian) i może chwilę potrwać. Można ją bezpiecznie powtórzyć.")) return;
    setKompresja({ trwa: true, i: 0, n: 0, przed: 0, po: 0, zmienione: 0, pominiete: 0, blad: 0, bledy: [] });
    try {
      const sciezki = await listaObrazowStorage();
      // przed/po liczymy TYLKO dla plików realnie przetworzonych (pominięte + skompresowane).
      // Błędy NIE wliczają się do bilansu — inaczej „oszczędność" była fałszywa.
      let przed = 0, po = 0, zmienione = 0, pominiete = 0, blad = 0;
      const bledy = []; // do 5 pierwszych komunikatów, do diagnozy
      for (let idx = 0; idx < sciezki.length; idx++) {
        const s = sciezki[idx];
        setKompresja((k) => ({ ...k, i: idx + 1, n: sciezki.length }));
        try {
          const blob = await pobierzObiektStorage(s);
          const oryg = blob.size || 0;
          if (oryg < 400 * 1024) { przed += oryg; po += oryg; pominiete++; continue; } // już małe
          const { max, jakosc } = paramyKompresji(s);
          const file = new File([blob], (s.split("/").pop() || "obraz"), { type: blob.type || "image/jpeg" });
          const { plik } = await kompresujObraz(file, max, jakosc);
          if (!plik || plik.size >= oryg * 0.85) { przed += oryg; po += oryg; pominiete++; continue; } // brak realnego zysku
          await nadpiszObiektStorage(s, plik);
          przed += oryg; po += plik.size; zmienione++;
        } catch (e) {
          console.error("Kompresja pliku", s, e);
          blad++;
          const msg = String(e?.message || e?.error || e?.statusCode || e || "nieznany");
          const wpis = `${msg} — ${s.split("/").slice(-2).join("/")}`;
          if (bledy.length < 5 && !bledy.includes(wpis)) bledy.push(wpis);
        }
        setKompresja((k) => ({ ...k, przed, po, zmienione, pominiete, blad, bledy: [...bledy] }));
      }
      setKompresja({ trwa: false, gotowe: true, i: sciezki.length, n: sciezki.length, przed, po, zmienione, pominiete, blad, bledy });
      pokazToast(blad ? `Kompresja: ${zmienione} zmienione, ${blad} błędów` : `Kompresja zakończona — zaoszczędzono ${((przed - po) / 1024 / 1024).toFixed(1)} MB`);
    } catch (e) {
      console.error(e);
      setKompresja((k) => ({ ...(k || {}), trwa: false, fatal: String(e?.message || e) }));
      pokazToast("Błąd kompresji: " + (e?.message || e));
    }
  }

  async function przelaczRole(u, nowa) {
    if (!nowa || nowa === u.rola) return;
    if (nowa === "handlowiec" && !window.confirm(`${nazwaOsoby(u)}: rola Handlowiec B2C — dostęp WYŁĄCZNIE do Narady (podgląd + wpisy „Zaawansowanie / stan”) i Wpływów (podgląd). Zmienić?`)) return;
    if (nowa === "ksiegowosc" && !window.confirm(`${nazwaOsoby(u)}: rola Księgowość — dostęp WYŁĄCZNIE do modułu „Wpływy od kontrahentów” (bez raportów i archiwum). Zmienić?`)) return;
    try {
      await ustawRole(u.id, nowa);
      pokazToast(`${u.email}: rola → ${ROLE[nowa] || nowa}`);
      wczytaj();
    } catch (e) {
      console.error(e);
      pokazToast("Błąd zmiany roli");
    }
  }

  async function zapiszImie(uzytkownikId, wartosc) {
    try {
      await ustawDanePM(uzytkownikId, { imie_nazwisko: wartosc.trim() || null });
      wczytaj();
    } catch (e) {
      console.error(e);
      pokazToast("Błąd zapisu imienia i nazwiska");
    }
  }

  async function przelaczPrzypisanie(projektId) {
    if (!wybranyPM) return;
    const istn = przypisania.find((p) => p.uzytkownik === wybranyPM && p.projekt_id === projektId);
    try {
      if (istn) {
        await usunPrzypisanie(istn.id);
      } else {
        await dodajPrzypisanie(wybranyPM, projektId);
      }
      wczytaj();
    } catch (e) {
      console.error(e);
      pokazToast("Błąd zmiany przypisania");
    }
  }

  const przypisaniaWybranego = new Set(
    przypisania.filter((p) => p.uzytkownik === wybranyPM).map((p) => p.projekt_id)
  );

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", background: C.jasny, minHeight: "100vh", color: C.czarny }}>
      <style>{globalCSS}</style>
      <PasekNawigacji
        aktywny="admin"
        jestAdmin={true}
        email={email}
        onForm={onForm}
        onArchiwum={onArchiwum}
        onCashflow={onCashflow}
        onKoordynacja={onKoordynacja}
        onAdmin={() => {}}
        onWyloguj={onWyloguj}
      />

      <main style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 24px 80px" }}>
        <NaglowekEkranu
          eyebrow="Administracja"
          tytul="Użytkownicy i uprawnienia"
          akcje={
            <button onClick={async () => { await wczytaj(); pokazToast("Odświeżono dane"); }}
              style={{ ...miniBtn, padding: "8px 14px", fontWeight: 600 }}>
              ↻ Odśwież
            </button>
          }
        />
        {/* Zakładki panelu */}
        <div style={{ display: "flex", alignItems: "flex-end", marginBottom: 22, borderBottom: `2px solid ${C.linia}`, gap: 4, flexWrap: "wrap" }}>
          {[["zarzadzanie", "Zarządzanie"], ["koordynacja", "Koordynacja PM"], ["inwestycje", "Koordynacja Inwestycji"]].map(([kod, et]) => (
            <button key={kod} onClick={() => setZakladka(kod)}
              style={{ border: "none", background: "transparent", padding: "10px 16px", fontFamily: C.mono, fontSize: 11, letterSpacing: "0.08em", textTransform: "uppercase", fontWeight: zakladka === kod ? 700 : 400, cursor: "pointer",
                color: zakladka === kod ? C.czarny : C.szary,
                borderBottom: zakladka === kod ? `3px solid ${C.zolty}` : "3px solid transparent", marginBottom: -2 }}>
              {et}
            </button>
          ))}
        </div>
        {ladowanie ? (
          <div style={{ textAlign: "center", padding: 40, color: C.szary }}>Wczytywanie…</div>
        ) : zakladka === "koordynacja" ? (
          <ZakladkaKoordynacja
            uzytkownicy={uzytkownicy} projektyAll={projektyAll} przypisania={przypisania} zakresy={zakresy}
            terminyDomyslne={terminyDomyslne} nieaktywne={nieaktywne}
            pokazToast={pokazToast} odswiez={wczytaj}
          />
        ) : zakladka === "inwestycje" ? (
          <ZakladkaKoordynacjaInwestycji
            projektyAll={projektyAll} przypisania={przypisania} uzytkownicy={uzytkownicy} zakresy={zakresy}
            terminyDomyslne={terminyDomyslne} raporty={raporty} nieaktywne={nieaktywne}
            pokazToast={pokazToast} odswiez={wczytaj}
          />
        ) : (
          <></>
        )}
        {ladowanie || zakladka !== "zarzadzanie" ? null : (
          <>
            {/* Użytkownicy i role */}
            <section style={card}>
              <div style={secTitle}><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>Użytkownicy i role</div>
              {uzytkownicy.some(czekaNaRole) && (
                <div style={{ marginBottom: 12, padding: "10px 14px", background: "#FBECEA", border: `1px solid ${C.czerwony}`, borderRadius: 6, fontSize: 13, color: C.czerwony }}>
                  <strong>Konta oczekujące na nadanie uprawnień: {uzytkownicy.filter(czekaNaRole).length}</strong> — {uzytkownicy.filter(czekaNaRole).map((u) => u.email).join(", ")}. Wybierz rolę w kolumnie po prawej; do tego czasu użytkownik widzi tylko komunikat o oczekiwaniu.
                </div>
              )}
              <p style={{ color: C.szary, fontSize: 12.5, marginTop: -4, marginBottom: 12 }}>
                <strong>PM</strong> — raporty i prognozy wpływów na swoich inwestycjach · <strong>Księgowość</strong> — wyłącznie „Wpływy od kontrahentów” (faktury i zapłaty), bez raportów i archiwum · <strong>Admin</strong> — wszystko.
              </p>
              <div className="tabela-scroll-own" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 520 }}>
                <thead>
                  <tr>
                    <th style={thAdm}>Imię i nazwisko</th>
                    <th style={thAdm}>E-mail</th>
                    <th style={{ ...thAdm, textAlign: "center" }}>Rola</th>
                  </tr>
                </thead>
                <tbody>
                  {uzytkownicy.map((u) => (
                    <tr key={u.id} style={{ borderBottom: `1px solid ${C.linia}` }}>
                      <td style={{ padding: "10px 12px" }}>
                        <input type="text" defaultValue={u.imie_nazwisko || ""} placeholder="—"
                          onBlur={(e) => zapiszImie(u.id, e.target.value)}
                          style={{ width: "100%", minWidth: 170, padding: "6px 8px", border: `1px solid ${C.linia}`, borderRadius: 6, fontSize: 13.5, background: "#FCFBF8" }} />
                      </td>
                      <td style={{ padding: "10px 12px", color: C.szary, fontFamily: C.mono, fontSize: 11.5 }}>{u.email}</td>
                      <td style={{ padding: "10px 12px", textAlign: "center" }}>
                        <select value={ROLE[u.rola] ? u.rola : "oczekuje"} onChange={(e) => przelaczRole(u, e.target.value)}
                          title="Admin — wszystko · PM — raporty i prognozy wpływów · Księgowość — wyłącznie Wpływy od kontrahentów"
                          style={{ padding: "5px 8px", border: `1px solid ${czekaNaRole(u) ? C.czerwony : C.linia}`, borderRadius: 6, fontFamily: C.mono, fontSize: 11, background: czekaNaRole(u) ? "#FBECEA" : u.rola === "pm" ? "#FCFBF8" : C.czarny, color: czekaNaRole(u) ? C.czerwony : u.rola === "pm" ? C.czarny : C.zoltyBright, fontWeight: 700, cursor: "pointer" }}>
                          {Object.entries(ROLE).map(([k, v]) => <option key={k} value={k} disabled={k === "oczekuje" && !czekaNaRole(u)}>{k === "oczekuje" ? "— oczekuje na nadanie —" : v}</option>)}
                        </select>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
              </div>
            </section>

            {/* Przypisania PM -> inwestycje */}
            <section style={card}>
              <div style={secTitle}><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>Przypisania PM do inwestycji</div>
              <p style={{ color: C.szary, fontSize: 13, marginTop: -6, marginBottom: 14 }}>
                Wybierz użytkownika, a następnie zaznacz budowy, dla których ma móc tworzyć raporty. Administrator ma dostęp do wszystkich budów niezależnie od przypisań.
              </p>
              <div style={{ display: "flex", gap: 10, marginBottom: 18, flexWrap: "wrap", paddingBottom: 16, borderBottom: `1px solid ${C.linia}` }}>
                <input style={{ ...inp, flex: "1 1 280px" }} value={nowaBudowa} onChange={(e) => setNowaBudowa(e.target.value)} placeholder="Nazwa nowej inwestycji" onKeyDown={(e) => { if (e.key === "Enter") utworzBudowe(); }} />
                <button style={btnPrimary} onClick={utworzBudowe}>+ Dodaj inwestycję</button>
              </div>
              <div style={{ marginBottom: 16 }}>
                <label style={lbl}>Użytkownik</label>
                <select style={inp} value={wybranyPM} onChange={(e) => setWybranyPM(e.target.value)}>
                  {uzytkownicy.map((u) => (
                    <option key={u.id} value={u.id}>{nazwaOsoby(u)}{u.rola !== "pm" ? ` (${(ROLE[u.rola] || u.rola).toLowerCase()})` : ""}</option>
                  ))}
                </select>
              </div>
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(220px, 1fr))", gap: 8 }}>
                {projektyAll.map((p) => {
                  const zazn = przypisaniaWybranego.has(p.id);
                  return (
                    <label key={p.id} style={{ display: "flex", alignItems: "center", gap: 8, padding: "8px 12px", border: `1px solid ${zazn ? C.zolty : C.linia}`, borderRadius: 6, cursor: "pointer", background: zazn ? C.zoltyJasny : C.bialy }}>
                      <input type="checkbox" checked={zazn} onChange={() => przelaczPrzypisanie(p.id)} />
                      <span style={{ fontSize: 13 }}>{p.nazwa}</span>
                    </label>
                  );
                })}
              </div>
            </section>

            {/* Asystent AI — reset dziennej analizy portfela + szacowany koszt */}
            <SekcjaAsystentaAI pokazToast={pokazToast} />

            {/* Konserwacja — jednorazowa kompresja zdjęć już zapisanych w bazie */}
            <section style={card}>
              <div style={secTitle}><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>Konserwacja — kompresja zdjęć</div>
              <p style={{ color: C.szary, fontSize: 13, marginTop: -6, marginBottom: 14 }}>
                Przepakowuje zdjęcia już zapisane w bazie do rozdzielczości druku (nadpisuje pliki w Storage — linki i raporty pozostają bez zmian). Zmniejsza wagę bazy i rozmiar PDF-ów. Można bezpiecznie powtórzyć — pomija pliki już zoptymalizowane. Nie zamykaj karty w trakcie.
              </p>
              <button style={btnPrimary} onClick={uruchomKompresje} disabled={kompresja?.trwa}>
                {kompresja?.trwa ? `Kompresuję… ${kompresja.i}/${kompresja.n}` : "Kompresuj zdjęcia w bazie"}
              </button>
              {kompresja && (
                <div style={{ marginTop: 14 }}>
                  {kompresja.trwa && kompresja.n > 0 && (
                    <div style={{ height: 6, background: C.linia, borderRadius: 999, overflow: "hidden", marginBottom: 10 }}>
                      <div style={{ height: "100%", width: `${Math.round((kompresja.i / kompresja.n) * 100)}%`, background: C.zolty, transition: "width .2s" }} />
                    </div>
                  )}
                  {(kompresja.trwa || kompresja.gotowe) && (
                    <div style={{ fontFamily: C.mono, fontSize: 12, color: C.szary }}>
                      Przetworzono {kompresja.i}/{kompresja.n} · skompresowane {kompresja.zmienione || 0} · pominięte {kompresja.pominiete || 0}{kompresja.blad ? ` · błędy ${kompresja.blad}` : ""}
                      {kompresja.przed > 0 && <> · {(kompresja.przed / 1024 / 1024).toFixed(1)} MB → {(kompresja.po / 1024 / 1024).toFixed(1)} MB (−{Math.max(0, Math.round((1 - kompresja.po / kompresja.przed) * 100))}%)</>}
                    </div>
                  )}
                  {kompresja.gotowe && !kompresja.blad && <div style={{ color: "#2E7D32", marginTop: 8, fontWeight: 700, fontSize: 13 }}>✓ Gotowe</div>}
                  {kompresja.bledy && kompresja.bledy.length > 0 && (
                    <div style={{ marginTop: 10, padding: "10px 12px", background: "#FDECEA", border: "1px solid #F3C7C1", borderRadius: 6, fontSize: 12.5, color: "#8A2018" }}>
                      <div style={{ fontWeight: 700, marginBottom: 4 }}>Komunikaty błędów (do diagnozy):</div>
                      {kompresja.bledy.map((b, bi) => (
                        <div key={bi} style={{ fontFamily: C.mono, fontSize: 11.5, marginTop: 2 }}>• {b}</div>
                      ))}
                    </div>
                  )}
                  {kompresja.fatal && <div style={{ color: "#B3261E", marginTop: 8, fontSize: 13 }}>Błąd: {kompresja.fatal}</div>}
                </div>
              )}
            </section>
          </>
        )}
      </main>
    </div>
  );
}

/* ---------- KARTY KIEROWNIKÓW — PUNKTY PM (koordynacja PM) ------------- */
// Grupowanie per kierownik: każdy PM = karta z jego inwestycjami. Wiersz pokazuje
// nazwę inwestycji, ZAKRES + jego DOMYŚLNĄ punktację oraz edytowalne pole punktów
// (puste = domyślne z zakresu). Krótkie, czytelne, bez pustych komórek.
// Przypisania PM↔inwestycja ustawia się w „Zarządzaniu"; zakres i domyślną
// punktację zakresu — w „Koordynacji Inwestycji".
function KompaktowaListaInwestycji({ projekty, przypisania, zakresMap, uzytMap, punktyLok, setPunktyLok, zapiszPunkty }) {
  const projMap = React.useMemo(() => Object.fromEntries((projekty || []).map((p) => [p.id, p])), [projekty]);
  // Grupy per kierownik — tylko przypisania do WIDOCZNYCH inwestycji (respektuje szukajkę).
  const grupy = React.useMemo(() => {
    const wg = {};
    for (const x of przypisania) {
      if (!projMap[x.projekt_id]) continue;
      (wg[x.uzytkownik] ||= []).push(x);
    }
    return Object.entries(wg)
      .map(([uid, przyp]) => ({ u: uzytMap[uid], przyp: przyp.sort((a, b) => (projMap[a.projekt_id]?.nazwa || "").localeCompare(projMap[b.projekt_id]?.nazwa || "", "pl")) }))
      .filter((g) => g.u)
      .sort((a, b) => nazwaOsoby(a.u).localeCompare(nazwaOsoby(b.u), "pl"));
  }, [przypisania, projMap, uzytMap]);

  // Efektywne punkty: wpisane, a gdy puste — domyślne z zakresu inwestycji.
  const efekt = (x, p) => {
    const raw = punktyLok[x.id] !== undefined ? punktyLok[x.id] : x.punkty;
    if (raw === "" || raw == null) { const zk = zakresMap[p.zakres]; return zk ? (Number(zk.punkty) || 0) : 0; }
    const n = parseFloat(raw); return isNaN(n) ? 0 : n;
  };
  const okr = (n) => Math.round(n * 10) / 10;

  if (grupy.length === 0) {
    return <div style={{ fontSize: 13, color: C.szary, fontStyle: "italic" }}>Brak przypisań PM do inwestycji — dodaj je w zakładce „Zarządzanie".</div>;
  }
  const numInp = { width: 58, padding: "6px 4px", border: `1px solid ${C.linia}`, borderRadius: 5, fontSize: 13, textAlign: "center", background: "#FCFBF8", fontFamily: "inherit" };

  return (
    <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(330px, 1fr))", gap: 16 }}>
      {grupy.map((g) => {
        const suma = g.przyp.reduce((s, x) => s + efekt(x, projMap[x.projekt_id]), 0);
        return (
          <div key={g.u.id} style={{ border: `1px solid ${C.linia}`, borderRadius: 10, background: C.bialy, padding: "16px 18px 12px" }}>
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 10 }}>
              <div style={{ minWidth: 0 }}>
                <div style={{ fontWeight: 700, fontSize: 15, color: C.czarny }}>{nazwaOsoby(g.u)}</div>
                <div style={{ fontFamily: C.mono, fontSize: 9, letterSpacing: "0.1em", textTransform: "uppercase", color: C.szary2, marginTop: 2 }}>{g.u.rola === "admin" ? "Administrator" : g.u.rola === "ksiegowosc" ? "Księgowość" : g.u.rola === "handlowiec" ? "Handlowiec B2C" : "Kierownik"}</div>
              </div>
              <span style={{ fontFamily: C.mono, fontSize: 10.5, fontWeight: 700, color: C.czarny, background: C.jasny, padding: "4px 9px", borderRadius: 999, whiteSpace: "nowrap" }}>Σ {okr(suma)} pkt</span>
            </div>
            <div style={{ marginTop: 12, borderTop: `1px solid ${C.linia}`, paddingTop: 4, display: "flex", flexDirection: "column" }}>
              {g.przyp.map((x, i) => {
                const p = projMap[x.projekt_id];
                const zk = zakresMap[p.zakres];
                const dom = zk ? zk.punkty : null;
                return (
                  <div key={x.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "9px 0", borderBottom: i === g.przyp.length - 1 ? "none" : `1px solid ${C.jasny}`, opacity: p.wstrzymana ? 0.55 : 1 }}>
                    <div style={{ minWidth: 0 }}>
                      <div style={{ fontSize: 13.5, fontWeight: 600, color: C.czarny }}>{p.nazwa}{p.wstrzymana && <span style={odznakaWstrzymana}>WSTRZ.</span>}</div>
                      <div style={{ fontFamily: C.mono, fontSize: 9.5, letterSpacing: "0.03em", color: C.szary2, marginTop: 2, textTransform: "uppercase" }}>
                        {zk ? zk.nazwa : "brak zakresu"}{dom != null ? ` · domyślnie ${dom} pkt` : ""}
                      </div>
                    </div>
                    <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                      <input type="number" min="0" step="0.5"
                        value={punktyLok[x.id] !== undefined ? punktyLok[x.id] : (x.punkty ?? "")}
                        placeholder={dom != null ? String(dom) : "—"}
                        onChange={(e) => setPunktyLok((s) => ({ ...s, [x.id]: e.target.value }))}
                        onBlur={(e) => zapiszPunkty(x.id, e.target.value)} style={numInp} />
                      <span style={{ fontFamily: C.mono, fontSize: 10, color: C.szary2 }}>pkt</span>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        );
      })}
    </div>
  );
}

/* ---------- ZAKŁADKA KOORDYNACJA PM (panel admina) ----------------------- */
function ZakladkaKoordynacja({ uzytkownicy, projektyAll, przypisania, zakresy, terminyDomyslne, nieaktywne, pokazToast, odswiez }) {
  // lokalny stan edycji (żeby pola reagowały płynnie); zapis do bazy on-blur
  const [punktyLok, setPunktyLok] = React.useState({});   // przypisanieId -> wartość
  const [pmLok, setPmLok] = React.useState({});           // uzytkownikId -> {pojemnosc, inne_obowiazki}
  const zakresMap = React.useMemo(() => Object.fromEntries(zakresy.map((z) => [z.kod, z])), [zakresy]);
  const uzytMap = React.useMemo(() => Object.fromEntries(uzytkownicy.map((u) => [u.id, u])), [uzytkownicy]);

  // Reguła widoczności w koordynacji: konto pokazujemy tylko wtedy, gdy ma co
  // najmniej jedno przypisanie do inwestycji AKTYWNEJ lub WSTRZYMANEJ (obie są
  // aktywny=true, więc siedzą w projektyAll). Samo istnienie wiersza w tabeli
  // przypisania nie wystarcza — przypisania do zakończonych inwestycji zostają
  // w bazie i wciągały na listę osoby bez bieżących inwestycji (m.in. konta
  // projektantów), pokazując ich z zerowym obciążeniem.
  const idProjektowWidocznych = React.useMemo(
    () => new Set(projektyAll.map((p) => p.id)), [projektyAll]
  );
  const idZPrzypisaniem = React.useMemo(
    () => new Set(przypisania.filter((p) => idProjektowWidocznych.has(p.projekt_id)).map((p) => p.uzytkownik)),
    [przypisania, idProjektowWidocznych]
  );
  const kierownicy = uzytkownicy.filter((u) => idZPrzypisaniem.has(u.id));

  // --- WIDOK ANALIZY: horyzont czasu + szukajka inwestycji ---
  const [horyzont, setHoryzont] = React.useState(0); // 0/30/60/90 dni
  const [szukaj, setSzukaj] = React.useState("");
  const projektMap = React.useMemo(() => Object.fromEntries(projektyAll.map((p) => [p.id, p])), [projektyAll]);

  // Efektywny termin inwestycji: ręczny (termin_zakonczenia) albo dociągnięty z harmonogramu.
  function terminProjektu(p) {
    return (p.termin_zakonczenia) || (terminyDomyslne?.[p.id]) || null;
  }

  // Obciążenie per kierownik dla wybranego horyzontu.
  // Inwestycja "schodzi", gdy jej termin < granica (dziś + horyzont). Inne obowiązki stałe.
  const analiza = React.useMemo(() => {
    const granica = new Date();
    granica.setHours(0, 0, 0, 0);
    granica.setDate(granica.getDate() + horyzont);
    const wynik = kierownicy.map((u) => {
      const mojePrzyp = przypisania.filter((x) => x.uzytkownik === u.id);
      const tematy = [];
      let pkt = 0;
      for (const x of mojePrzyp) {
        const p = projektMap[x.projekt_id];
        if (!p) continue; // inwestycja nieaktywna/zakończona — pomijamy
        const termin = terminProjektu(p);
        const schodzi = termin ? new Date(termin + "T00:00:00") < granica : false;
        const wstrzymana = !!p.wstrzymana; // wstrzymana zostaje na liście, ale bez punktów
        const punkty = x.punkty != null ? Number(x.punkty) : (zakresMap[p.zakres]?.punkty || 0);
        if (!schodzi && !wstrzymana) pkt += punkty;
        tematy.push({ nazwa: p.nazwa, zakres: p.zakres, punkty, termin, schodzi, wstrzymana });
      }
      const inne = Number(u.inne_obowiazki || 0);
      const razem = pkt + inne;
      const poj = Number(u.pojemnosc || 20);
      const proc = poj > 0 ? Math.round(razem / poj * 100) : 0;
      tematy.sort((a, b) => (a.schodzi - b.schodzi) || (a.wstrzymana - b.wstrzymana) || (b.punkty - a.punkty));
      return { u, tematy, pkt, inne, razem, poj, proc };
    });
    wynik.sort((a, b) => b.proc - a.proc);
    return wynik;
  }, [kierownicy, przypisania, projektMap, terminyDomyslne, zakresMap, horyzont]);

  const [rozwiniety, setRozwiniety] = React.useState(null); // id kierownika z rozwiniętymi tematami
  function kolorProc(p) { return p > 100 ? C.czerwony : p >= 80 ? "#B9791A" : "#1B7A3D"; }
  function stanProc(p) { return p > 100 ? ["przeciążony", C.czerwony, "#FBECEA"] : p >= 80 ? ["pełne obłożenie", "#B9791A", "#FBF0DC"] : ["ma zapas", "#1B7A3D", "#E6F3EA"]; }

  // Inwestycje przefiltrowane szukajką (do sekcji edycji)
  const projektyWidoczne = React.useMemo(() => {
    const q = szukaj.trim().toLowerCase();
    if (!q) return projektyAll;
    return projektyAll.filter((p) => p.nazwa.toLowerCase().includes(q));
  }, [projektyAll, szukaj]);

  async function zapiszPunkty(przypisanieId, wartosc) {
    try { await ustawPunktyPrzypisania(przypisanieId, wartosc); }
    catch (e) { console.error(e); pokazToast("Błąd zapisu punktów"); }
  }
  async function zapiszPM(uzytkownikId, pola) {
    try { await ustawDanePM(uzytkownikId, pola); }
    catch (e) { console.error(e); pokazToast("Błąd zapisu danych kierownika"); }
  }

  const td = { padding: "8px 10px", borderBottom: `1px solid ${C.jasny}`, fontSize: 13.5 };
  const numInp = { width: 70, padding: "6px 8px", border: `1px solid ${C.linia}`, borderRadius: 6, fontSize: 13, textAlign: "center" };

  return (
    <>
      {/* SEKCJA ANALIZY — OBCIĄŻENIE ZESPOŁU (na górze) */}
      <section style={card}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 16 }}>
          <TytulSekcji>Obciążenie zespołu</TytulSekcji>
          <PigulkaPrzelacznik opcje={[[0, "Dziś"], [30, "Za miesiąc"], [60, "Za 2 msc"], [90, "Za 3 msc"]]} wartosc={horyzont} onZmiana={setHoryzont} />
        </div>
        <div style={{ display: "flex", gap: 16, flexWrap: "wrap", fontFamily: C.mono, fontSize: 10, color: C.szary2, textTransform: "uppercase", letterSpacing: "0.06em", marginBottom: 14 }}>
          <span style={{ color: "#1B7A3D" }}>● <span style={{ color: C.szary2 }}>do 80% — zapas</span></span>
          <span style={{ color: "#B9791A" }}>● <span style={{ color: C.szary2 }}>80–100% — pełne</span></span>
          <span style={{ color: C.czerwony }}>● <span style={{ color: C.szary2 }}>ponad 100% — przeciążenie</span></span>
        </div>
        {analiza.length === 0 ? (
          <div style={{ color: C.szary, fontSize: 13, fontStyle: "italic" }}>Brak kierowników z przypisanymi inwestycjami.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {analiza.map((a) => {
              const [st, stCol, stBg] = stanProc(a.proc);
              const szer = Math.min(a.proc, 100);
              const otw = rozwiniety === a.u.id;
              return (
                <div key={a.u.id} style={{ border: `1px solid ${C.linia}`, borderRadius: 8, padding: "10px 14px", background: C.bialy, cursor: "pointer" }}
                  onClick={() => setRozwiniety(otw ? null : a.u.id)}>
                  <div style={{ display: "grid", gridTemplateColumns: "180px 1fr 110px", gap: 14, alignItems: "center" }}>
                    <div>
                      <div style={{ fontWeight: 700, fontSize: 14 }}>{nazwaOsoby(a.u)}</div>
                      <div style={{ fontSize: 11.5, color: C.szary, marginTop: 1 }}>{a.tematy.filter((t) => !t.schodzi && !t.wstrzymana).length} akt. · {a.razem} pkt{a.inne > 0 ? ` (w tym ${a.inne} inne)` : ""}</div>
                      <span style={{ display: "inline-flex", alignItems: "center", gap: 5, fontFamily: C.mono, fontSize: 9, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", padding: "3px 8px", borderRadius: 999, marginTop: 4, color: stCol, background: stBg }}>
                        <span style={{ width: 5, height: 5, borderRadius: "50%", background: "currentColor" }} />{st}</span>
                    </div>
                    <div style={{ position: "relative", height: 24, background: C.jasny, borderRadius: 6, overflow: "hidden", border: `1px solid ${C.linia}` }}>
                      <div style={{ position: "absolute", left: 0, top: 0, bottom: 0, width: `${Math.max(szer, 2)}%`, background: kolorProc(a.proc) }} />
                      <div style={{ position: "absolute", left: "100%", top: -2, bottom: -2, width: 2, background: C.czarny, opacity: .3 }} />
                      <div style={{ position: "absolute", right: 8, top: 0, bottom: 0, display: "flex", alignItems: "center", fontSize: 11.5, fontWeight: 700 }}>{a.razem}/{a.poj} pkt</div>
                    </div>
                    <div style={{ textAlign: "right", fontWeight: 800, fontSize: 19, color: kolorProc(a.proc) }}>{a.proc}%</div>
                  </div>
                  {otw && (
                    <div style={{ marginTop: 10, paddingTop: 10, borderTop: `1px dashed ${C.linia}` }}>
                      {a.tematy.length === 0 ? (
                        <div style={{ fontSize: 12.5, color: C.szary }}>Brak inwestycji.</div>
                      ) : a.tematy.map((t, i) => (
                        <div key={i} style={{ display: "flex", justifyContent: "space-between", fontSize: 12.5, padding: "3px 0", opacity: (t.schodzi || t.wstrzymana) ? .45 : 1 }}>
                          <span style={{ textDecoration: t.schodzi ? "line-through" : "none" }}>
                            {t.nazwa} <span style={{ fontSize: 10.5, color: C.szary, background: C.jasny, padding: "1px 6px", borderRadius: 4 }}>{zakresMap[t.zakres]?.nazwa || "—"}</span>
                            {t.wstrzymana && <span style={odznakaWstrzymana}>WSTRZYMANA</span>}
                          </span>
                          <span style={{ color: C.szary }}>{t.termin ? `do ${fmtPL(t.termin)}` : "bez terminu"} · <b style={{ color: C.czarny }}>{t.punkty} pkt</b>{t.schodzi ? " — zejdzie" : t.wstrzymana ? " — nie liczone" : ""}</span>
                        </div>
                      ))}
                      {a.inne > 0 && <div style={{ fontSize: 12.5, padding: "3px 0", color: C.szary }}>Inne obowiązki · <b style={{ color: C.czarny }}>{a.inne} pkt</b></div>}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </section>

      {/* SEKCJA 1 — PUNKTY PM: przypisywanie punktów obciążenia PM do inwestycji */}
      <section style={card}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 8 }}>
          <TytulSekcji>Punkty PM per inwestycja</TytulSekcji>
          <input type="text" value={szukaj} onChange={(e) => setSzukaj(e.target.value)} placeholder="Szukaj inwestycji…"
            style={{ padding: "7px 11px", border: `1px solid ${C.linia}`, borderRadius: 6, fontSize: 13, width: 220 }} />
        </div>
        <p style={{ fontSize: 12.5, color: C.szary, marginTop: -2, marginBottom: 14, lineHeight: 1.5 }}>
          Karta na kierownika z jego inwestycjami. Przy każdej widać zakres i domyślną punktację zakresu; w polu wpisujesz punkty obciążenia (puste = domyślne z zakresu). Przypisania nadajesz w „Zarządzaniu", a zakres i globalną domyślną punktację zakresów — w „Koordynacji Inwestycji".
        </p>
        <KompaktowaListaInwestycji
          projekty={projektyWidoczne} przypisania={przypisania} zakresMap={zakresMap}
          uzytMap={uzytMap} punktyLok={punktyLok} setPunktyLok={setPunktyLok} zapiszPunkty={zapiszPunkty}
        />
      </section>

      {/* SEKCJA 2 — KIEROWNICY: pojemność, inne obowiązki */}
      <section style={card}>
        <TytulSekcji>Kierownicy — pojemność i inne obowiązki</TytulSekcji>
        <p style={{ fontSize: 12.5, color: C.szary, marginTop: 6, marginBottom: 16, lineHeight: 1.5 }}>
          Pojemność to punkty odpowiadające pełnemu obłożeniu (100%). „Inne obowiązki" to punkty za zadania spoza inwestycji
          (gwarancje, usterki itp.). Widoczni są tylko kierownicy z przypisanymi inwestycjami aktywnymi lub wstrzymanymi — konta bez bieżących inwestycji nie są pokazywane.
        </p>
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <thead>
            <tr>
              <th style={thAdm}>Kierownik</th>
              <th style={{ ...thAdm, textAlign: "center" }}>Pojemność</th>
              <th style={{ ...thAdm, textAlign: "center" }}>Inne obowiązki</th>
            </tr>
          </thead>
          <tbody>
            {kierownicy.map((u) => {
              const lok = pmLok[u.id] || {};
              const poj = lok.pojemnosc !== undefined ? lok.pojemnosc : (u.pojemnosc ?? 20);
              const inne = lok.inne_obowiazki !== undefined ? lok.inne_obowiazki : (u.inne_obowiazki ?? 0);
              return (
                <tr key={u.id}>
                  <td style={td}>{nazwaOsoby(u)}{u.rola === "admin" ? <span style={{ fontSize: 10, color: C.szary }}> (admin)</span> : ""}</td>
                  <td style={{ ...td, textAlign: "center" }}>
                    <input type="number" min="1" step="1" value={poj}
                      onChange={(e) => setPmLok((s) => ({ ...s, [u.id]: { ...s[u.id], pojemnosc: e.target.value } }))}
                      onBlur={(e) => zapiszPM(u.id, { pojemnosc: Number(e.target.value) || 20 })}
                      style={numInp} />
                  </td>
                  <td style={{ ...td, textAlign: "center" }}>
                    <input type="number" min="0" step="0.5" value={inne}
                      onChange={(e) => setPmLok((s) => ({ ...s, [u.id]: { ...s[u.id], inne_obowiazki: e.target.value } }))}
                      onBlur={(e) => zapiszPM(u.id, { inne_obowiazki: Number(e.target.value) || 0 })}
                      style={numInp} />
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </section>

    </>
  );
}

/* ---------- ZAKŁADKA KOORDYNACJA INWESTYCJI (panel admina) --------------- */
/* Kokpit przekrojowy: wszystkie aktywne inwestycje w jednym miejscu — status
   z najnowszego raportu, opóźnienie, data ostatniego raportu, najbliższy termin
   i PnU, przypisani PM. Plus monitor kompletności: kto nie złożył raportu. */
function ZakladkaKoordynacjaInwestycji({ projektyAll, przypisania, uzytkownicy, zakresy, terminyDomyslne, raporty, nieaktywne, pokazToast, odswiez }) {
  const uzytMap = React.useMemo(() => Object.fromEntries(uzytkownicy.map((u) => [u.id, u])), [uzytkownicy]);
  const zakresMap = React.useMemo(() => Object.fromEntries(zakresy.map((z) => [z.kod, z])), [zakresy]);
  const [filtrStatus, setFiltrStatus] = React.useState("wszystkie"); // wszystkie | zagrozone | bez-raportu
  const [prog, setProg] = React.useState(30);                        // próg dni „bez aktualnego raportu"
  const [szukaj, setSzukaj] = React.useState("");
  const [otwarty, setOtwarty] = React.useState(null);                // id inwestycji z rozwiniętym panelem zarządzania
  const dzis = dzisISO();

  // --- Zarządzanie inwestycją (zakres, termin, wstrzymanie, zakończenie, przywrócenie) ---
  async function zapiszZakres(projektId, kod) {
    try { await ustawKoordynacjeProjektu(projektId, { zakres: kod || null }); odswiez?.(); }
    catch (e) { console.error(e); pokazToast?.("Błąd zapisu zakresu"); }
  }
  async function zapiszTermin(projektId, data) {
    try { await ustawKoordynacjeProjektu(projektId, { termin_zakonczenia: data || null }); odswiez?.(); }
    catch (e) { console.error(e); pokazToast?.("Błąd zapisu terminu"); }
  }
  async function zakonczInwestycje(projektId, nazwa) {
    if (!window.confirm(`Oznaczyć „${nazwa}" jako zakończoną?\n\nZniknie z listy aktywnych inwestycji i z przypisań. Możesz ją przywrócić w sekcji „Zakończone".`)) return;
    try { await ustawAktywnoscProjektu(projektId, false); odswiez?.(); pokazToast?.(`„${nazwa}" przeniesiona do zakończonych`); }
    catch (e) { console.error(e); pokazToast?.("Błąd archiwizacji inwestycji"); }
  }
  async function przelaczWstrzymanie(p) {
    const wstrzymac = !p.wstrzymana;
    try {
      await ustawKoordynacjeProjektu(p.id, { wstrzymana: wstrzymac });
      odswiez?.();
      pokazToast?.(wstrzymac ? `„${p.nazwa}" wstrzymana — punkty nie liczą się do obciążenia` : `„${p.nazwa}" aktywna — punkty znów się naliczają`);
    } catch (e) { console.error(e); pokazToast?.("Błąd zmiany statusu inwestycji"); }
  }
  async function przywrocInwestycje(projektId, nazwa) {
    try { await ustawAktywnoscProjektu(projektId, true); odswiez?.(); pokazToast?.(`„${nazwa}" przywrócona`); }
    catch (e) { console.error(e); pokazToast?.("Błąd przywracania inwestycji"); }
  }

  // Domyślna punktacja zakresów (globalny słownik). Lokalny stan edycji + zapis on-blur.
  const [zakresLok, setZakresLok] = React.useState({});
  async function zapiszPunktyZakresu(kod, wartosc) {
    try { await ustawPunktyZakresu(kod, wartosc); odswiez?.(); }
    catch (e) { console.error(e); pokazToast?.("Błąd zapisu punktacji zakresu"); }
  }

  // Najnowszy raport per projekt (klucz: projekt_id)
  const raportyProjektu = React.useMemo(() => {
    const mapa = {};
    for (const r of (raporty || [])) {
      (mapa[r.projekt_id] = mapa[r.projekt_id] || []).push(r);
    }
    return mapa;
  }, [raporty]);

  // Wiersz kokpitu dla każdej aktywnej inwestycji
  const dane = React.useMemo(() => {
    return projektyAll.map((p) => {
      const ost = najnowszyRaport(raportyProjektu[p.id]);
      const status = statusZRaportu(ost);
      const dniOd = ost ? dniMiedzy(dzis, ost.data_opracowania) : null;
      const opoz = ost ? opoznienieInwestycji(ost.harmonogram, ost.data_opracowania) : null;
      const opozDni = opoz && opoz.dni > 0 ? opoz.dni : 0;
      const postep = ost ? sredniPostep(ost.harmonogram) : null;
      const terminReczny = p.termin_zakonczenia || "";
      const terminAuto = terminyDomyslne?.[p.id] || "";
      const termin = terminReczny || terminAuto || "";
      const dniDoTerminu = termin ? dniMiedzy(termin, dzis) : null;
      const pnu = ost ? (ost.pnu_nie_dotyczy ? "—" : (ost.pnu || "")) : "";
      const pmy = przypisania.filter((x) => x.projekt_id === p.id).map((x) => nazwaOsoby(uzytMap[x.uzytkownik])).filter(Boolean);
      // sygnał kompletności: brak raportu w ogóle albo starszy niż próg
      const zalega = dniOd === null || dniOd > prog;
      return {
        projekt: p, status, ost, dniOd, opozDni, postep, termin, terminAuto: !terminReczny && !!terminAuto,
        dniDoTerminu, pnu, pnuNieDotyczy: !!ost?.pnu_nie_dotyczy, pmy, wstrzymana: !!p.wstrzymana, zalega,
      };
    });
  }, [projektyAll, raportyProjektu, terminyDomyslne, przypisania, uzytMap, prog, dzis]);

  const liczby = React.useMemo(() => ({
    razem: dane.length,
    zagrozone: dane.filter((d) => d.status.kod === "zagrozenie" && !d.wstrzymana).length,
    zalegle: dane.filter((d) => d.zalega && !d.wstrzymana).length,
    wstrzymane: dane.filter((d) => d.wstrzymana).length,
  }), [dane]);

  // Monitor kompletności: aktywne, niewstrzymane, zalegające; najgorsze na górze (nigdy → góra)
  const zalegle = React.useMemo(() => dane
    .filter((d) => d.zalega && !d.wstrzymana)
    .sort((a, b) => (a.dniOd === null ? Infinity : a.dniOd) < (b.dniOd === null ? Infinity : b.dniOd) ? 1 : -1),
    [dane]);

  // Kokpit: filtr + szukajka + sortowanie ryzykiem
  const widoczne = React.useMemo(() => {
    const q = szukaj.trim().toLowerCase();
    let lista = dane;
    if (filtrStatus === "zagrozone") lista = lista.filter((d) => d.status.kod === "zagrozenie");
    else if (filtrStatus === "bez-raportu") lista = lista.filter((d) => d.zalega);
    if (q) lista = lista.filter((d) => d.projekt.nazwa.toLowerCase().includes(q));
    const rank = (d) => (d.wstrzymana ? -1 : d.status.kod === "zagrozenie" ? 3 : d.zalega ? 2 : 1);
    return [...lista].sort((a, b) => (rank(b) - rank(a)) || (b.opozDni - a.opozDni) || ((b.dniOd || 0) - (a.dniOd || 0)) || a.projekt.nazwa.localeCompare(b.projekt.nazwa, "pl"));
  }, [dane, filtrStatus, szukaj]);

  const th = { textAlign: "left", padding: "9px 10px", color: C.szary, fontFamily: C.mono, fontSize: 9.5, fontWeight: 400, textTransform: "uppercase", letterSpacing: "0.1em", borderBottom: `2px solid ${C.czarny}` };
  const td = { padding: "8px 10px", borderBottom: `1px solid ${C.jasny}`, fontSize: 13, verticalAlign: "top" };
  // Chip statusu w stylu abyard.com: mono, uppercase, z kropką w kolorze tekstu.
  const chip = (txt, kolor, tlo) => (
    <span style={{ display: "inline-flex", alignItems: "center", gap: 6, fontFamily: C.mono, fontSize: 9.5, fontWeight: 700, letterSpacing: "0.06em", textTransform: "uppercase", padding: "4px 9px", borderRadius: 999, color: kolor, background: tlo, whiteSpace: "nowrap" }}>
      <span style={{ width: 6, height: 6, borderRadius: "50%", background: "currentColor", flexShrink: 0 }} />{txt}
    </span>
  );
  // Etykieta „ostatni raport": ile dni temu + numer, z kolorem wg zalegania
  function ostatniRaportKom(d) {
    if (d.dniOd === null) return <span style={{ color: "#C0392B", fontWeight: 700 }}>brak raportu</span>;
    const kol = d.zalega ? "#B9791A" : C.szary;
    return (
      <span style={{ color: kol }}>
        {d.dniOd === 0 ? "dziś" : `${d.dniOd} dni temu`}
        <span style={{ color: C.szary }}> · nr {d.ost.numer}</span>
      </span>
    );
  }

  return (
    <>
      {/* PASEK PODSUMOWUJĄCY */}
      <section style={{ ...card, display: "flex", flexWrap: "wrap", gap: 10, alignItems: "stretch" }}>
        {[
          ["Inwestycje aktywne", liczby.razem, C.czarny, C.jasny],
          ["Zagrożony termin", liczby.zagrozone, "#C0392B", "#FBECEA"],
          [`Bez raportu > ${prog} dni`, liczby.zalegle, "#B9791A", "#FBF0DC"],
          ["Wstrzymane", liczby.wstrzymane, C.szary, C.jasny],
        ].map(([et, n, kol, tlo]) => (
          <div key={et} style={{ flex: "1 1 160px", border: `1px solid ${C.linia}`, borderRadius: 8, padding: "12px 16px", background: tlo }}>
            <div style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontSize: 28, fontWeight: 900, color: kol, lineHeight: 1 }}>{n}</div>
            <div style={{ fontFamily: C.mono, fontSize: 10, color: C.szary, marginTop: 5, textTransform: "uppercase", letterSpacing: "0.1em" }}>{et}</div>
          </div>
        ))}
      </section>

      {/* MONITOR KOMPLETNOŚCI — KTO NIE ZŁOŻYŁ RAPORTU */}
      <section style={card}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 12, marginBottom: 8 }}>
          <TytulSekcji>Do uzupełnienia — brak aktualnego raportu</TytulSekcji>
          <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
            <span style={{ fontFamily: C.mono, fontSize: 10, color: C.szary2, textTransform: "uppercase", letterSpacing: "0.08em" }}>Próg</span>
            <PigulkaPrzelacznik opcje={[[30, "30 dni"], [45, "45 dni"], [60, "60 dni"]]} wartosc={prog} onZmiana={setProg} />
          </div>
        </div>
        <p style={{ fontSize: 12.5, color: C.szary, marginTop: -2, marginBottom: 14, lineHeight: 1.5 }}>
          Aktywne inwestycje bez żadnego raportu lub z raportem starszym niż {prog} dni. Wstrzymane pomijane.
        </p>
        {zalegle.length === 0 ? (
          <div style={{ fontSize: 13, color: "#1B7A3D", fontWeight: 600 }}>✓ Wszystkie aktywne inwestycje mają aktualny raport.</div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
            {zalegle.map((d) => (
              <div key={d.projekt.id} style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "9px 12px", border: `1px solid ${d.dniOd === null ? "#F0C0C0" : C.linia}`, borderRadius: 6, background: d.dniOd === null ? "#FCF3F3" : C.bialy }}>
                <div style={{ minWidth: 200, flex: "1 1 240px" }}>
                  <div style={{ fontWeight: 700, fontSize: 13.5 }}>{d.projekt.nazwa}</div>
                  <div style={{ fontSize: 11.5, color: C.szary, marginTop: 1 }}>{d.pmy.length ? d.pmy.join(", ") : "brak przypisanego PM"}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  {d.dniOd === null
                    ? chip("BRAK RAPORTU", "#C0392B", "#FBECEA")
                    : chip(`${d.dniOd} dni od raportu (nr ${d.ost.numer})`, "#B9791A", "#FBF0DC")}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* KOKPIT — WSZYSTKIE INWESTYCJE */}
      <section style={card}>
        <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
          <TytulSekcji>Kokpit inwestycji</TytulSekcji>
          <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
            <PigulkaPrzelacznik opcje={[["wszystkie", "Wszystkie"], ["zagrozone", "Zagrożone"], ["bez-raportu", "Bez raportu"]]} wartosc={filtrStatus} onZmiana={setFiltrStatus} />
            <input type="text" value={szukaj} onChange={(e) => setSzukaj(e.target.value)} placeholder="Szukaj inwestycji…"
              style={{ padding: "7px 11px", border: `1px solid ${C.linia}`, borderRadius: 6, fontSize: 13, width: 200 }} />
          </div>
        </div>
        {widoczne.length === 0 ? (
          <div style={{ fontSize: 13, color: C.szary, fontStyle: "italic" }}>Brak inwestycji spełniających kryteria.</div>
        ) : (
          <div className="tabela-scroll-own">
            <table style={{ width: "100%", borderCollapse: "collapse" }}>
              <thead>
                <tr>
                  <th style={th}>Inwestycja</th>
                  <th style={{ ...th, width: 140 }}>PM</th>
                  <th style={{ ...th, width: 130 }}>Status</th>
                  <th style={{ ...th, width: 90, textAlign: "center" }}>Opóźnienie</th>
                  <th style={{ ...th, width: 70, textAlign: "center" }}>Postęp</th>
                  <th style={{ ...th, width: 150 }}>Ostatni raport</th>
                  <th style={{ ...th, width: 130 }}>Termin / PnU</th>
                </tr>
              </thead>
              <tbody>
                {widoczne.map((d) => {
                  const p = d.projekt;
                  const otw = otwarty === p.id;
                  const auto = terminyDomyslne?.[p.id] || "";
                  const reczny = p.termin_zakonczenia || "";
                  const wartoscT = reczny || auto;
                  const zAuto = !reczny && !!auto;
                  return (
                  <React.Fragment key={p.id}>
                  <tr style={{ opacity: d.wstrzymana ? 0.6 : 1, background: otw ? C.jasny : "transparent" }}>
                    <td style={{ ...td, fontWeight: 700, cursor: "pointer" }} onClick={() => setOtwarty(otw ? null : p.id)} title="Kliknij, aby zarządzać inwestycją">
                      <span style={{ color: C.szary, marginRight: 6, fontSize: 11 }}>{otw ? "▼" : "▶"}</span>
                      {p.nazwa}
                      {d.wstrzymana && <span style={odznakaWstrzymana}>WSTRZYMANA</span>}
                    </td>
                    <td style={{ ...td, color: d.pmy.length ? C.czarny : C.szary, fontSize: 12.5 }}>{d.pmy.length ? d.pmy.join(", ") : "—"}</td>
                    <td style={td}>{chip(d.status.txt, d.status.kolor, d.status.tlo)}</td>
                    <td style={{ ...td, textAlign: "center", color: d.opozDni > 0 ? "#C0392B" : C.szary, fontWeight: d.opozDni > 0 ? 800 : 400 }}>{d.opozDni > 0 ? `${d.opozDni} dni` : "—"}</td>
                    <td style={{ ...td, textAlign: "center", fontWeight: 700 }}>{d.postep != null ? `${d.postep}%` : "—"}</td>
                    <td style={td}>{ostatniRaportKom(d)}</td>
                    <td style={{ ...td, fontSize: 12.5 }}>
                      {d.termin ? (
                        <span style={{ color: d.dniDoTerminu != null && d.dniDoTerminu < 0 ? "#C0392B" : (d.dniDoTerminu != null && d.dniDoTerminu <= 60 ? "#B9791A" : C.czarny), fontWeight: 600 }}>
                          {fmtPL(d.termin)}{d.terminAuto ? " ·auto" : ""}
                        </span>
                      ) : <span style={{ color: C.szary }}>—</span>}
                      <div style={{ fontSize: 11, color: C.szary, marginTop: 2 }}>
                        PnU: {d.pnuNieDotyczy ? "nie dotyczy" : (d.pnu ? fmtPL(d.pnu) : "—")}
                      </div>
                    </td>
                  </tr>
                  {otw && (
                    <tr>
                      <td colSpan={7} style={{ padding: "12px 14px 16px 30px", background: C.jasny, borderBottom: `1px solid ${C.linia}` }}>
                        <div style={{ display: "flex", flexWrap: "wrap", gap: 18, alignItems: "flex-end" }}>
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <label style={lbl}>Zakres</label>
                            <select value={p.zakres || ""} onChange={(e) => zapiszZakres(p.id, e.target.value)}
                              style={{ padding: "7px 9px", border: `1px solid ${C.linia}`, borderRadius: 6, fontSize: 13, minWidth: 180, background: C.bialy }}>
                              <option value="">— brak —</option>
                              {zakresy.map((z) => <option key={z.kod} value={z.kod}>{z.nazwa}</option>)}
                            </select>
                          </div>
                          <div style={{ display: "flex", flexDirection: "column", gap: 4 }}>
                            <label style={lbl}>Termin zakończenia</label>
                            <span style={{ display: "flex", alignItems: "center", gap: 6 }}>
                              <input type="date" defaultValue={wartoscT} onBlur={(e) => zapiszTermin(p.id, e.target.value)}
                                title={zAuto ? "Termin dociągnięty z harmonogramu — zapisz, by ustawić na stałe, lub zmień ręcznie" : ""}
                                style={{ padding: "6px 8px", border: `1px solid ${zAuto ? C.zolty : C.linia}`, borderRadius: 6, fontSize: 13, background: zAuto ? "#FFFDF5" : C.bialy }} />
                              {zAuto && <span style={{ fontSize: 9.5, color: "#B8860B", fontWeight: 700 }}>AUTO</span>}
                            </span>
                          </div>
                          <button onClick={() => przelaczWstrzymanie(p)}
                            title={p.wstrzymana ? "Wznów — punkty znów liczą się do obciążenia" : "Wstrzymaj — punkty przestają liczyć się do obciążenia"}
                            style={{ border: "none", cursor: "pointer", fontFamily: "inherit", fontSize: 12, fontWeight: 700, padding: "8px 14px", borderRadius: 6,
                              color: p.wstrzymana ? "#1B7A3D" : "#B9791A", background: p.wstrzymana ? "#E6F3EA" : "#FBF0DC" }}>
                            {p.wstrzymana ? "▶ Wznów inwestycję" : "⏸ Wstrzymaj inwestycję"}
                          </button>
                          <button onClick={() => zakonczInwestycje(p.id, p.nazwa)} title="Oznacz jako zakończoną (przenosi do sekcji Zakończone)"
                            style={{ border: `1px solid ${C.linia}`, background: C.bialy, borderRadius: 6, padding: "8px 14px", fontSize: 12, fontWeight: 600, cursor: "pointer", color: C.szary }}>
                            ✓ Zakończ inwestycję
                          </button>
                        </div>
                      </td>
                    </tr>
                  )}
                  </React.Fragment>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>

      {/* DOMYŚLNA PUNKTACJA ZAKRESÓW — globalny słownik */}
      <section style={card}>
        <TytulSekcji>Domyślna punktacja zakresów</TytulSekcji>
        <p style={{ fontSize: 12.5, color: C.szary, marginTop: 6, marginBottom: 14, lineHeight: 1.5 }}>
          Punkty domyślne dla każdego zakresu. Zmiana działa <strong>globalnie</strong> — dotyczy wszystkich inwestycji tego zakresu, dopóki przy konkretnym przypisaniu PM nie wpisano wartości nadpisującej.
        </p>
        {(!zakresy || zakresy.length === 0) ? (
          <div style={{ fontSize: 13, color: C.szary, fontStyle: "italic" }}>Brak zdefiniowanych zakresów.</div>
        ) : (
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(280px, 1fr))", gap: 10 }}>
            {zakresy.map((z) => (
              <div key={z.kod} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 10, padding: "10px 14px", border: `1px solid ${C.linia}`, borderRadius: 8, background: C.bialy }}>
                <span style={{ fontSize: 13.5, fontWeight: 600, color: C.czarny, minWidth: 0 }}>{z.nazwa}</span>
                <div style={{ display: "flex", alignItems: "center", gap: 6, flexShrink: 0 }}>
                  <input type="number" min="0" step="0.5"
                    value={zakresLok[z.kod] !== undefined ? zakresLok[z.kod] : (z.punkty ?? "")}
                    onChange={(e) => setZakresLok((s) => ({ ...s, [z.kod]: e.target.value }))}
                    onBlur={(e) => zapiszPunktyZakresu(z.kod, e.target.value)}
                    style={{ width: 64, padding: "6px 6px", border: `1px solid ${C.linia}`, borderRadius: 5, fontSize: 13, textAlign: "center", background: "#FCFBF8", fontFamily: "inherit" }} />
                  <span style={{ fontFamily: C.mono, fontSize: 10, color: C.szary2 }}>pkt</span>
                </div>
              </div>
            ))}
          </div>
        )}
      </section>

      {/* ZAKOŃCZONE INWESTYCJE — przywracanie */}
      {nieaktywne && nieaktywne.length > 0 && (
        <section style={card}>
          <TytulSekcji>Zakończone inwestycje</TytulSekcji>
          <p style={{ fontSize: 12.5, color: C.szary, marginTop: 6, marginBottom: 14, lineHeight: 1.5 }}>
            Inwestycje oznaczone jako zakończone. Nie liczą się do obciążenia i nie pojawiają się w przypisaniach. Możesz je przywrócić.
          </p>
          <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
            {nieaktywne.map((p) => (
              <div key={p.id} style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "8px 12px", border: `1px solid ${C.linia}`, borderRadius: 6, background: C.jasny }}>
                <span style={{ fontSize: 13.5, color: C.szary }}>{p.nazwa}</span>
                <button onClick={() => przywrocInwestycje(p.id, p.nazwa)}
                  style={{ border: `1px solid ${C.linia}`, background: C.bialy, borderRadius: 6, padding: "5px 12px", fontSize: 12, fontWeight: 600, cursor: "pointer" }}>
                  ↩ Przywróć
                </button>
              </div>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

/* ---------- ARCHIWUM ----------------------------------------------------- */
/* ---------- WIDOK "KTO CO PROWADZI" (dla wszystkich zalogowanych) --------- */
function WidokKtoCoProwadzi({ jestAdmin, email, onForm, onArchiwum, onCashflow, onAdmin, onWyloguj, pokazToast }) {
  const [ladowanie, setLadowanie] = React.useState(true);
  const [grupy, setGrupy] = React.useState([]);          // po PM
  const [wgInwestycji, setWgInwestycji] = React.useState([]); // po inwestycji
  const [tryb, setTryb] = React.useState("pm");          // "pm" | "inwestycje"
  const [blad, setBlad] = React.useState("");

  React.useEffect(() => {
    (async () => {
      try {
        const [uzyt, przyp, projekty, terminy] = await Promise.all([
          listaUzytkownikow(),
          listaPrzypisan(),
          listaAktywnychProjektow(),
          terminyZRaportow(),
        ]);
        const uzytMap = Object.fromEntries(uzyt.map((u) => [u.id, u]));
        const projMap = Object.fromEntries(projekty.map((p) => [p.id, p]));

        // --- Grupowanie 1: po użytkowniku (tylko aktywne inwestycje) ---
        const wg = {};
        for (const x of przyp) {
          const p = projMap[x.projekt_id];
          if (!p) continue; // nieaktywna/zakończona
          const termin = (p.termin_zakonczenia) || (terminy?.[p.id]?.koniec) || null;
          (wg[x.uzytkownik] ||= []).push({ nazwa: p.nazwa, termin, wstrzymana: !!p.wstrzymana });
        }
        const listaPM = Object.entries(wg)
          .map(([uid, tematy]) => ({
            osoba: nazwaOsoby(uzytMap[uid]),
            tematy: tematy.sort((a, b) => a.nazwa.localeCompare(b.nazwa, "pl")),
          }))
          .filter((g) => g.tematy.length > 0)
          .sort((a, b) => a.osoba.localeCompare(b.osoba, "pl"));
        setGrupy(listaPM);

        // --- Grupowanie 2: po inwestycji (wszystkie aktywne, także bez PM) ---
        // najpierw mapa projekt_id -> [nazwiska PM]
        const pmWgProjektu = {};
        for (const x of przyp) {
          if (!projMap[x.projekt_id]) continue;
          const u = uzytMap[x.uzytkownik];
          (pmWgProjektu[x.projekt_id] ||= []).push(nazwaOsoby(u));
        }
        const listaInw = projekty
          .map((p) => ({
            nazwa: p.nazwa,
            start: (terminy?.[p.id]?.start) || null,
            termin: (p.termin_zakonczenia) || (terminy?.[p.id]?.koniec) || null,
            wstrzymana: !!p.wstrzymana,
            pmowie: (pmWgProjektu[p.id] || []).sort((a, b) => a.localeCompare(b, "pl")),
          }))
          .sort((a, b) => a.nazwa.localeCompare(b.nazwa, "pl"));
        setWgInwestycji(listaInw);
      } catch (e) {
        console.error(e);
        setBlad("Nie udało się wczytać zestawienia.");
      } finally {
        setLadowanie(false);
      }
    })();
  }, []);

  // Eksport XLSX — zawsze przekrój WG INWESTYCJI (tak się to czyta na naradzie),
  // niezależnie od przełącznika na ekranie.
  function pobierzZestawienieXLSX() {
    if (wgInwestycji.length === 0) { pokazToast && pokazToast("Brak danych do eksportu"); return; }
    try { eksportKtoCoProwadzi({ wgInwestycji }); }
    catch (e) { console.error(e); pokazToast && pokazToast("Nie udało się zbudować pliku XLSX"); }
  }

  const th = { textAlign: "left", padding: "9px 12px", color: C.szary, fontFamily: C.mono, fontSize: 9.5, fontWeight: 400, textTransform: "uppercase", letterSpacing: "0.1em", borderBottom: `2px solid ${C.linia}` };
  const td = { padding: "9px 12px", borderBottom: `1px solid ${C.jasny}`, fontSize: 13.5 };

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", background: C.jasny, minHeight: "100vh", color: C.czarny }}>
      <style>{globalCSS}</style>
      <PasekNawigacji
        aktywny="koordynacja-pm"
        jestAdmin={jestAdmin}
        email={email}
        onForm={onForm}
        onArchiwum={onArchiwum}
        onCashflow={onCashflow}
        onKoordynacja={() => {}}
        onAdmin={onAdmin}
        onWyloguj={onWyloguj}
      />
      <main style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 24px 80px" }}>
        <NaglowekEkranu
          eyebrow="Koordynacja"
          tytul="Kto co prowadzi"
          sub={tryb === "pm"
            ? "Zestawienie kierowników i przypisanych im inwestycji. Data zakończenia pochodzi z harmonogramu (najpóźniejsza z terminów) lub z ręcznego wpisu w panelu koordynacji."
            : "Zestawienie inwestycji i przypisanych do nich kierowników. Data zakończenia pochodzi z harmonogramu (najpóźniejsza z terminów) lub z ręcznego wpisu w panelu koordynacji."}
          akcje={<>
            <div style={{ display: "inline-flex", border: `1px solid ${C.linia}`, borderRadius: 999, overflow: "hidden", fontFamily: C.mono, fontSize: 10.5, letterSpacing: "0.06em", textTransform: "uppercase" }}>
              {[["pm", "Wg kierownika"], ["inwestycje", "Wg inwestycji"]].map(([kod, et]) => (
                <button key={kod} onClick={() => setTryb(kod)}
                  style={{ border: "none", background: tryb === kod ? C.czarny : C.bialy, color: tryb === kod ? C.zoltyBright : C.szary,
                    fontWeight: tryb === kod ? 700 : 400, padding: "7px 14px", cursor: "pointer", fontFamily: "inherit", letterSpacing: "inherit", textTransform: "inherit" }}>
                  {et}
                </button>
              ))}
            </div>
            <button
              onClick={pobierzZestawienieXLSX}
              title={`Prosta tabela: inwestycja, kto prowadzi, rozpoczęcie, zakończenie — do wklejenia w notatkę z narady`}
              style={btnExcel}>
              {ETYKIETA_EXCEL}
            </button>
          </>}
        />

        {ladowanie ? (
          <div style={{ textAlign: "center", padding: 40, color: C.szary }}>Wczytywanie…</div>
        ) : blad ? (
          <div style={{ color: "#C0392B", fontSize: 14 }}>{blad}</div>
        ) : tryb === "pm" ? (
          grupy.length === 0 ? (
            <div style={{ color: C.szary, fontSize: 14, fontStyle: "italic" }}>Brak przypisanych inwestycji.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {grupy.map((g, i) => (
                <section key={i} style={{ ...card, padding: 0, overflow: "hidden" }}>
                  <div style={{ background: C.grafit, color: C.bialy, padding: "10px 16px", fontWeight: 700, fontSize: 14 }}>
                    {g.osoba} <span style={{ color: C.zolty, fontWeight: 600 }}>· {g.tematy.length}</span>
                  </div>
                  <table style={{ width: "100%", borderCollapse: "collapse" }}>
                    <thead>
                      <tr>
                        <th style={th}>Inwestycja</th>
                        <th style={{ ...th, width: 180 }}>Data zakończenia</th>
                      </tr>
                    </thead>
                    <tbody>
                      {g.tematy.map((t, j) => (
                        <tr key={j} style={{ opacity: t.wstrzymana ? 0.6 : 1 }}>
                          <td style={td}>
                            {t.nazwa}
                            {t.wstrzymana && <span style={odznakaWstrzymana} title="Inwestycja wstrzymana — nie liczy się do obciążenia">WSTRZYMANA</span>}
                          </td>
                          <td style={{ ...td, color: t.termin ? C.czarny : C.szary }}>{t.termin ? fmtPL(t.termin) : "—"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </section>
              ))}
            </div>
          )
        ) : (
          wgInwestycji.length === 0 ? (
            <div style={{ color: C.szary, fontSize: 14, fontStyle: "italic" }}>Brak aktywnych inwestycji.</div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 18 }}>
              {wgInwestycji.map((inw, i) => (
                <section key={i} style={{ ...card, padding: 0, overflow: "hidden" }}>
                  <div style={{ background: C.grafit, color: C.bialy, padding: "10px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12, flexWrap: "wrap" }}>
                    <span style={{ fontWeight: 700, fontSize: 14 }}>
                      {inw.nazwa}
                      {inw.wstrzymana && <span style={odznakaWstrzymana} title="Inwestycja wstrzymana — nie liczy się do obciążenia">WSTRZYMANA</span>}
                    </span>
                    <span style={{ fontSize: 12.5, color: inw.termin ? C.zolty : "#C89B3C", fontWeight: 600 }}>
                      {inw.termin ? `zakończenie: ${fmtPL(inw.termin)}` : "brak terminu"}
                    </span>
                  </div>
                  {inw.pmowie.length === 0 ? (
                    <div style={{ padding: "12px 16px", fontSize: 13, color: "#C0392B", fontStyle: "italic" }}>
                      brak przypisanego kierownika
                    </div>
                  ) : (
                    <table style={{ width: "100%", borderCollapse: "collapse" }}>
                      <thead>
                        <tr><th style={th}>Kierownik</th></tr>
                      </thead>
                      <tbody>
                        {inw.pmowie.map((osoba, j) => (
                          <tr key={j}><td style={td}>{osoba}</td></tr>
                        ))}
                      </tbody>
                    </table>
                  )}
                </section>
              ))}
            </div>
          )
        )}
      </main>
    </div>
  );
}

/* ---------- CASHFLOW GLOBALNY (dla wszystkich zalogowanych) --------------- */

// Kafelek liczby zarządczej: mono etykieta, duża kwota, podpis pod spodem.
// akcent nadaje kolor samej liczbie (zielony/czerwony przy odchyleniu od planu).
function KafelekKPI({ etykieta, wartosc, jednostka = "zł", podpis, akcent, tytul }) {
  return (
    <div title={tytul} style={{ background: C.bialy, border: `1px solid ${C.linia}`, borderRadius: 8, padding: "14px 16px", minWidth: 0 }}>
      <div style={{ fontFamily: C.mono, fontSize: 9.5, letterSpacing: "0.12em", textTransform: "uppercase", color: C.szary, marginBottom: 8 }}>
        {etykieta}
      </div>
      <div style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontWeight: 900, fontSize: 25, letterSpacing: "-0.02em", lineHeight: 1.1, color: akcent || C.czarny, whiteSpace: "nowrap" }}>
        {wartosc}{jednostka && <span style={{ fontSize: 14, fontWeight: 700, color: C.szary, marginLeft: 4 }}>{jednostka}</span>}
      </div>
      {podpis && <div style={{ fontSize: 11.5, color: C.szary, marginTop: 6, lineHeight: 1.45 }}>{podpis}</div>}
    </div>
  );
}

// Cashflow globalny — sprzedaż wszystkich inwestycji w ujęciu miesięcznym.
// Widok czyta się z góry na dół: liczby zarządcze → krzywa S → macierz
// inwestycje × miesiące → czego w tej sumie NIE MA (luki w danych).
function WidokCashflowGlobalny({ jestAdmin, email, onForm, onArchiwum, onKoordynacja, onAdmin, onWyloguj, pokazToast }) {
  const [ladowanie, setLadowanie] = React.useState(true);
  const [blad, setBlad] = React.useState("");
  const [dane, setDane] = React.useState(null);
  const [tylkoWToku, setTylkoWToku] = React.useState(false);
  // Domyślnie ROK KALENDARZOWY (bieżący) — tak się planuje i rozlicza sprzedaż,
  // a 12 kolumn czyta się bez przewijania. „Cała oś" zostaje jako opcja do
  // spojrzenia na całe życie portfela.
  const [rok, setRok] = React.useState(() => dzisISO().slice(0, 4));
  const [rozwiniete, setRozwiniete] = React.useState({}); // { klucz inwestycji: true }
  const dzis = dzisISO();

  const wczytaj = React.useCallback(async ({ ciche = false } = {}) => {
    if (!ciche) setLadowanie(true);
    try {
      const [raporty, aktywne, nieaktywne] = await Promise.all([
        listaWszystkichRaportow(),
        listaAktywnychProjektow(),
        listaNieaktywnychProjektow(),
      ]);
      const projekty = [
        ...aktywne.map((p) => ({ ...p, aktywna: true })),
        ...nieaktywne.map((p) => ({ ...p, aktywna: false })),
      ];
      setDane(cashflowGlobalny({ raporty, projekty }));
      setBlad("");
    } catch (e) {
      console.error(e);
      setBlad("Nie udało się wczytać danych harmonogramu finansowego.");
    } finally {
      setLadowanie(false);
    }
  }, []);

  React.useEffect(() => { wczytaj(); }, [wczytaj]);

  const p = React.useMemo(
    () => (dane ? przekrojCashflowu(dane, { tylkoWToku, rok }) : null),
    [dane, tylkoWToku, rok]
  );

  // Wybrany rok wypadł z osi — bo dane jeszcze go nie obejmują (bieżący rok na
  // starcie) albo zmiana zakresu go usunęła. Przeskakujemy na NAJBLIŻSZY rok
  // z danymi, a nie na pełną oś: ekran ma zostać rocznym przekrojem, tylko innego
  // roku. Pusty ekran bez wyjaśnienia byłby najgorszą z opcji.
  React.useEffect(() => {
    if (!p || rok === "wszystkie" || p.lata.length === 0 || p.lata.includes(rok)) return;
    const najblizszy = p.lata.reduce((a, b) => (Math.abs(Number(b) - Number(rok)) < Math.abs(Number(a) - Number(rok)) ? b : a));
    setRok(najblizszy);
  }, [p, rok]);

  const wiersze = React.useMemo(() => {
    if (!p) return [];
    return p.miesiace.map((m) => ({
      miesiac: m.klucz,
      etykieta: m.etykieta,
      kwota: p.sumaMies[m.klucz] || 0,
      skumulowana: p.sumaNaras[m.klucz] || 0,
    }));
  }, [p]);

  // Kolejność wierszy macierzy: najpierw inwestycje, które w WIDOCZNYCH miesiącach
  // realnie coś sprzedają. Przy przekroju rocznym budowa zamknięta w poprzednim
  // roku ma same kreski — niech nie zajmuje góry tabeli. Rzędów nie ukrywamy,
  // bo kolumna „Wartość umowy" jest sumą całego kontraktu i musi się spinać
  // z wierszem RAZEM.
  const wierszeMacierzy = React.useMemo(() => {
    if (!p) return [];
    const wWidoku = (i) => (p.miesiace.some((m) => i.komorki[m.klucz]) ? 1 : 0);
    return [...p.zKwotami].sort((a, b) => (wWidoku(b) - wWidoku(a)) || (b.kwotaUmowy - a.kwotaUmowy));
  }, [p]);
  const ileWWidoku = React.useMemo(
    () => (p ? wierszeMacierzy.filter((i) => p.miesiace.some((m) => i.komorki[m.klucz])).length : 0),
    [p, wierszeMacierzy]
  );

  const fmtZ = (n) => (n ? Math.round(n).toLocaleString("pl-PL") : "");
  const biezacyMies = dzis.slice(0, 7);
  const rokBiezacy = dzis.slice(0, 4);

  // --- Liczby zarządcze -------------------------------------------------------
  const plan = p ? planNaDzis(p.sumaMies, dzis) : 0;
  const odchylenie = p ? p.sumaWykonana - plan : 0;
  const rokKPI = rok !== "wszystkie" ? rok : rokBiezacy;
  const planRoku = p
    ? Object.entries(p.sumaMies).reduce((s, [k, v]) => (k.startsWith(`${rokKPI}-`) ? s + v : s), 0)
    : 0;
  const planMies = p ? (p.sumaMies[biezacyMies] || 0) : 0;
  // Gdzie portfel będzie na koniec wybranego roku — narastająco z całej osi,
  // czyli razem ze sprzedażą z lat wcześniejszych.
  const ostatniMiesRoku = p ? p.osPelna.filter((k) => k.startsWith(`${rokKPI}-`)).pop() : null;
  const narastajacoKoniecRoku = ostatniMiesRoku ? p.sumaNaras[ostatniMiesRoku] : null;

  const thBase = { padding: "6px 7px", border: "1px solid #D9D6CE", fontSize: 10, whiteSpace: "nowrap" };
  const thOpis = { ...thBase, background: C.czarny, color: C.zolty, textAlign: "left" };
  const thMies = { ...thBase, background: "#3A3A3A", color: "#FFF", textAlign: "right" };
  const tdBase = { padding: "5px 7px", border: "1px solid #E6E3DB", fontSize: 10.5 };
  const tdLepki = { position: "sticky", left: 0, background: C.bialy, zIndex: 1 };

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", background: C.jasny, minHeight: "100vh", color: C.czarny }}>
      <style>{globalCSS}</style>
      <PasekNawigacji
        aktywny="cashflow"
        jestAdmin={jestAdmin}
        email={email}
        onForm={onForm}
        onArchiwum={onArchiwum}
        onCashflow={() => {}}
        onKoordynacja={onKoordynacja}
        onAdmin={onAdmin}
        onWyloguj={onWyloguj}
      />
      <main style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 24px 80px" }}>
        <NaglowekEkranu
          eyebrow="Finanse"
          tytul="Harmonogram finansowy"
          sub="Prognozowana sprzedaż wszystkich inwestycji w ujęciu miesięcznym — wartości umowy z harmonogramów rozłożone kalendarzowo. Z każdej inwestycji liczy się NAJNOWSZY raport, więc kwoty nie dublują się między kolejnymi raportami tej samej budowy. Kwoty netto. To nie są wpływy od kontrahentów — te są w zakładce „Wpływy od kontrahentów”."
          akcje={<>
            <button onClick={() => wczytaj()} style={{ ...miniBtn, padding: "8px 14px", fontWeight: 600 }}>↻ Odśwież</button>
            <button
              onClick={() => {
                if (!p || p.zKwotami.length === 0) { pokazToast && pokazToast("Brak danych do eksportu"); return; }
                try { eksportCashflowGlobalny(p, { tylkoWToku }); }
                catch (e) { console.error(e); pokazToast && pokazToast("Nie udało się zbudować pliku XLSX"); }
              }}
              title={`Arkusze: „Całość" (pełna oś czasu), osobny arkusz na każdy rok (${p && p.lata.length ? p.lata.join(", ") : "wg danych"}) oraz „Inwestycje". Plik nie zależy od roku wybranego na ekranie.`}
              style={btnExcel}>
              {ETYKIETA_EXCEL}
            </button>
          </>}
        />

        {/* Zastrzeżenie o charakterze liczby — nad wszystkim, także w trakcie
            wczytywania i przy błędzie, żeby nikt nie zobaczył kwot bez kontekstu. */}
        <div style={{ padding: "11px 15px", background: C.zoltyJasny, borderLeft: `4px solid ${C.zolty}`, borderRadius: 4, marginBottom: 18 }}>
          <div style={{ fontFamily: C.mono, fontSize: 10, fontWeight: 700, letterSpacing: "0.1em", textTransform: "uppercase", color: C.zoltyDeep, marginBottom: 5 }}>
            Charakter zestawienia
          </div>
          <div style={{ fontSize: 13, lineHeight: 1.55, color: C.czarny }}>
            <strong>{NOTA_PROGNOZY}</strong>{" "}
            <span style={{ color: C.szary }}>{NOTA_PROGNOZY_DLUGA}</span>
          </div>
        </div>

        {ladowanie && <div style={{ textAlign: "center", padding: 40, color: C.szary }}>Wczytywanie z bazy…</div>}
        {!ladowanie && blad && <div style={{ color: C.czerwony, fontSize: 14 }}>{blad}</div>}

        {!ladowanie && !blad && p && (
          <>
            {/* --- Filtry: zakres inwestycji + rok --- */}
            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10, marginBottom: 16 }}>
              <PigulkaPrzelacznik
                opcje={[[false, `Wszystkie (${dane.inwestycje.length})`], [true, `W toku (${dane.inwestycje.filter((i) => i.wToku).length})`]]}
                wartosc={tylkoWToku}
                onZmiana={setTylkoWToku}
              />
              {/* Rok kalendarzowy jest domyślnym przekrojem, więc lata idą pierwsze,
                  a „Cała oś" zamyka listę jako wyjście poza pojedynczy rok. */}
              {p.lata.length > 0 && (
                <PigulkaPrzelacznik
                  opcje={[...p.lata.map((r) => [r, r]), ["wszystkie", "Cała oś"]]}
                  wartosc={rok}
                  onZmiana={setRok}
                />
              )}
              <span style={{ fontFamily: C.mono, fontSize: 10, color: C.szary2, letterSpacing: "0.06em" }}>
                stan na {fmtPL(dzis)}
              </span>
            </div>

            {p.zKwotami.length === 0 ? (
              <div style={{ ...card, textAlign: "center", padding: 50, color: C.szary }}>
                <div style={{ fontSize: 16, marginBottom: 8 }}>Brak danych do harmonogramu finansowego</div>
                <div style={{ fontSize: 13, lineHeight: 1.6 }}>
                  Żadna inwestycja w tym zakresie nie ma raportu z wypełnionymi wartościami umowy
                  przy pozycjach harmonogramu. Cashflow pojawi się, gdy kierownicy uzupełnią kwoty.
                </div>
              </div>
            ) : (
              <>
                {/* --- Liczby zarządcze --- */}
                <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(190px, 1fr))", gap: 12, marginBottom: 20 }}>
                  <KafelekKPI
                    etykieta="Portfel — wartość umów"
                    wartosc={fmtSkrot(p.sumaUmow)}
                    podpis={`${p.wiersze.length} ${odmiana(p.wiersze.length, ["inwestycja", "inwestycje", "inwestycji"])} z raportem · pozostało ${fmtSkrot(p.sumaUmow - p.sumaWykonana)} zł`}
                    tytul={`${fmtZ(p.sumaUmow)} zł · cały portfel, niezależnie od wybranego roku`}
                  />
                  <KafelekKPI
                    etykieta="Sprzedaż wykonana"
                    wartosc={fmtSkrot(p.sumaWykonana)}
                    akcent={C.zoltyDeep}
                    podpis={p.sumaUmow > 0 ? `${Math.round((p.sumaWykonana / p.sumaUmow) * 100)}% portfela · wg % zaawansowania zadań` : "—"}
                    tytul={`${fmtZ(p.sumaWykonana)} zł`}
                  />
                  <KafelekKPI
                    etykieta="Odchylenie od planu"
                    wartosc={(odchylenie >= 0 ? "+" : "") + fmtSkrot(odchylenie)}
                    akcent={odchylenie >= 0 ? C.zielony : C.czerwony}
                    podpis={`plan narastająco na dziś: ${fmtSkrot(plan)} zł`}
                    tytul="Sprzedaż wykonana minus plan narastająco na dziś (bieżący miesiąc liczony proporcjonalnie do minionych dni)"
                  />
                  <KafelekKPI
                    etykieta={`Plan ${biezacyMies.slice(5)}.${rokBiezacy}`}
                    wartosc={fmtSkrot(planMies)}
                    podpis="sprzedaż planowana w tym miesiącu"
                    tytul={`${fmtZ(planMies)} zł`}
                  />
                  <KafelekKPI
                    etykieta={`Plan na rok ${rokKPI}`}
                    wartosc={fmtSkrot(planRoku)}
                    akcent={C.zoltyDeep}
                    podpis={narastajacoKoniecRoku != null
                      ? `sprzedaż w roku kalendarzowym · narastająco na koniec ${rokKPI}: ${fmtSkrot(narastajacoKoniecRoku)} zł`
                      : "sprzedaż w roku kalendarzowym"}
                    tytul={`${fmtZ(planRoku)} zł`}
                  />
                </div>

                {/* --- Wykres: słupki miesięczne + krzywa S --- */}
                <section style={card}>
                  <TytulSekcji>
                    Prognoza sprzedaży w miesiącach {rok === "wszystkie" ? "— cała oś" : `— rok ${rok}`}
                  </TytulSekcji>
                  <WykresCashflow wiersze={wiersze} />
                  <div style={{ fontSize: 11.5, color: C.szary, marginTop: 8 }}>
                    Każdy słupek to sprzedaż prognozowana w danym miesiącu, ze stanem na koniec miesiąca rozliczeniowego.
                  </div>
                  {rok !== "wszystkie" && (
                    <div style={{ fontSize: 11.5, color: C.szary, marginTop: 8 }}>
                      Krzywa narastająca liczona jest od początku całej osi (nie od stycznia {rok}) —
                      pokazuje realny stan sprzedaży, a filtr roku przycina tylko widoczne miesiące.
                    </div>
                  )}
                </section>

                {/* --- Macierz: inwestycje × miesiące --- */}
                <section style={{ ...card, padding: 18 }}>
                  <div style={{ display: "flex", flexWrap: "wrap", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
                    <TytulSekcji>
                      Inwestycje × miesiące · {rok === "wszystkie"
                        ? p.zKwotami.length
                        : `${ileWWidoku} ze sprzedażą w ${rok}`}
                    </TytulSekcji>
                    <span style={{ fontSize: 11.5, color: C.szary, marginBottom: 14 }}>
                      kliknij nazwę inwestycji, aby rozwinąć jej zadania
                    </span>
                  </div>
                  <div className="tabela-scroll-own" style={{ width: "100%", overflowX: "auto" }}>
                    <table style={{ borderCollapse: "collapse", minWidth: 720, width: "100%" }}>
                      <thead>
                        <tr>
                          <th style={{ ...thOpis, position: "sticky", left: 0, zIndex: 2, minWidth: 210 }}>Inwestycja</th>
                          <th style={{ ...thOpis, textAlign: "right" }}>Wartość umowy</th>
                          <th style={{ ...thOpis, textAlign: "right" }}>Wykonana</th>
                          {p.miesiace.map((m) => <th key={m.klucz} style={{ ...thMies, background: m.klucz === biezacyMies ? C.zoltyDeep : "#3A3A3A" }}>{m.etykieta}</th>)}
                        </tr>
                      </thead>
                      <tbody>
                        {wierszeMacierzy.map((i) => {
                          const otwarta = !!rozwiniete[i.klucz];
                          return (
                            <React.Fragment key={i.klucz}>
                              <tr>
                                <td
                                  style={{ ...tdBase, ...tdLepki, textAlign: "left", cursor: "pointer" }}
                                  onClick={() => setRozwiniete((s) => ({ ...s, [i.klucz]: !s[i.klucz] }))}
                                  title={i.dataRaportu ? `Raport nr ${i.numer} · stan na ${fmtPL(i.dataRaportu)}` : "Brak daty raportu"}
                                >
                                  <span style={{ color: C.zoltyDeep, fontFamily: C.mono, marginRight: 6 }}>{otwarta ? "▾" : "▸"}</span>
                                  {i.nazwa}
                                  {!i.wToku && <span style={{ ...odznakaWstrzymana, color: C.szary, background: C.jasny }}>ZAKOŃCZONA</span>}
                                  {i.wstrzymana && <span style={odznakaWstrzymana}>WSTRZYMANA</span>}
                                </td>
                                <td style={{ ...tdBase, textAlign: "right", fontWeight: 600 }}>{fmtZ(i.kwotaUmowy)}</td>
                                <td style={{ ...tdBase, textAlign: "right", color: C.zoltyDeep }}>
                                  {fmtZ(i.wykonana)}
                                  {i.postep != null && <span style={{ color: C.szary2, marginLeft: 5 }}>{i.postep}%</span>}
                                </td>
                                {p.miesiace.map((m) => {
                                  const v = i.komorki[m.klucz];
                                  return <td key={m.klucz} style={{ ...tdBase, textAlign: "right", background: v ? "#FFF9E6" : "transparent" }}>{v ? fmtZ(v) : "–"}</td>;
                                })}
                              </tr>
                              {otwarta && i.zadania.map((z, j) => (
                                <tr key={`${i.klucz}-${j}`} style={{ background: "#FBFAF7" }}>
                                  <td style={{ ...tdBase, ...tdLepki, background: "#FBFAF7", textAlign: "left", paddingLeft: 26, color: C.szary }}>{z.nazwa}</td>
                                  <td style={{ ...tdBase, textAlign: "right", color: C.szary }}>{fmtZ(z.kwota)}</td>
                                  <td style={{ ...tdBase }}></td>
                                  {p.miesiace.map((m) => {
                                    const v = z.komorki[m.klucz];
                                    return <td key={m.klucz} style={{ ...tdBase, textAlign: "right", color: C.szary }}>{v ? fmtZ(v) : "–"}</td>;
                                  })}
                                </tr>
                              ))}
                            </React.Fragment>
                          );
                        })}
                      </tbody>
                      <tfoot>
                        <tr>
                          <td style={{ ...tdBase, ...tdLepki, background: "#F3F0E8", textAlign: "left", fontWeight: 700, border: "1px solid #C9C6BE" }}>RAZEM miesięcznie</td>
                          <td style={{ ...tdBase, textAlign: "right", fontWeight: 700, background: "#F3F0E8", border: "1px solid #C9C6BE" }}>{fmtZ(p.sumaUmow)}</td>
                          <td style={{ ...tdBase, textAlign: "right", fontWeight: 700, background: "#F3F0E8", border: "1px solid #C9C6BE" }}>{fmtZ(p.sumaWykonana)}</td>
                          {p.miesiace.map((m) => <td key={m.klucz} style={{ ...tdBase, textAlign: "right", fontWeight: 700, background: "#F3F0E8", border: "1px solid #C9C6BE" }}>{fmtZ(p.sumaMies[m.klucz])}</td>)}
                        </tr>
                        <tr>
                          <td style={{ ...tdBase, ...tdLepki, background: C.zolty, color: C.czarny, textAlign: "left", fontWeight: 700, border: "1px solid #C9C6BE" }}>Narastająco</td>
                          <td colSpan={2} style={{ background: C.zolty, border: "1px solid #C9C6BE" }}></td>
                          {p.miesiace.map((m) => <td key={m.klucz} style={{ ...tdBase, textAlign: "right", fontWeight: 700, background: C.zolty, color: C.czarny, border: "1px solid #C9C6BE" }}>{fmtZ(p.sumaNaras[m.klucz])}</td>)}
                        </tr>
                      </tfoot>
                    </table>
                  </div>
                  <div style={{ fontSize: 11.5, color: C.szary, marginTop: 10 }}>
                    Kolumny miesięcy to prognoza ze stanem na koniec miesiąca rozliczeniowego.
                    „Wartość umowy" i „Wykonana" dotyczą całego kontraktu, nie wybranego roku — „Wykonana" to wartość umowy
                    przemnożona przez % zaawansowania zadań z najnowszego raportu, czyli też szacunek z budowy, a nie faktura.
                    {rok !== "wszystkie" && p.zKwotami.length > ileWWidoku && (
                      <> Inwestycje z samymi kreskami nie sprzedają nic w {rok} — ich sprzedaż wypada w innych latach.</>
                    )}
                  </div>
                </section>

                {/* --- Czego w tej sumie NIE MA --- */}
                {(p.bezCashflowu.length > 0 || p.bezRaportu.length > 0 || p.wiersze.some((i) => i.rozjazd)) && (
                  <section style={{ ...card, borderColor: "#E8D9A8", background: "#FFFDF6" }}>
                    <TytulSekcji>Czego w tej sumie nie ma</TytulSekcji>
                    <div style={{ fontSize: 12.5, color: C.szary, marginBottom: 12, lineHeight: 1.55 }}>
                      Cashflow globalny jest tak kompletny, jak raporty, z których powstaje. Poniżej inwestycje,
                      które do sumy nie weszły w całości — warto je domknąć, zanim ktoś oprze na tej liczbie decyzję.
                    </div>
                    {p.bezRaportu.length > 0 && (
                      <div style={{ marginBottom: 10, fontSize: 13 }}>
                        <strong>Bez ani jednego raportu ({p.bezRaportu.length}):</strong>{" "}
                        <span style={{ color: C.szary }}>{p.bezRaportu.map((x) => x.nazwa).join(" · ")}</span>
                      </div>
                    )}
                    {p.bezCashflowu.length > 0 && (
                      <div style={{ marginBottom: 10, fontSize: 13 }}>
                        <strong>Raport bez wartości umowy ({p.bezCashflowu.length}):</strong>{" "}
                        <span style={{ color: C.szary }}>{p.bezCashflowu.map((x) => x.nazwa).join(" · ")}</span>
                      </div>
                    )}
                    {p.wiersze.filter((i) => i.rozjazd).length > 0 && (
                      <div style={{ fontSize: 13 }}>
                        <strong>Kwota bez kompletu dat — nie weszła do rozkładu miesięcznego:</strong>
                        <ul style={{ margin: "6px 0 0", paddingLeft: 20, color: C.szary }}>
                          {p.wiersze.filter((i) => i.rozjazd).map((i) => (
                            <li key={i.klucz} style={{ marginBottom: 2 }}>
                              {i.nazwa} — poza osią czasu {fmtZ(i.kwotaUmowy - i.rozlozone)} zł
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </section>
                )}
              </>
            )}
          </>
        )}
      </main>
    </div>
  );
}

/* ---------- ARCHIWUM ----------------------------------------------------- */

// Kafel jednej inwestycji w przeglądzie archiwum. Czyta się w dwóch osiach:
//  - GÓRNY PAS = kondycja raportowania (aktualny / zalega / brak / wstrzymana)
//    razem z nazwiskiem kierownika, który za raport odpowiada,
//  - DOLNA PLAKIETKA = status terminu z ostatniego raportu (zagrożenie / niezagrożony).
function KafelInwestycji({ kafel: k, aktywny, status, onKlik }) {
  const o = k.ostatni || {};
  const zalega = k.kondycja === "zalega" || k.kondycja === "brak";
  const T = {
    aktualny: { pas: "#E6F3EA", tekst: C.zielony, ramka: C.linia, tlo: C.bialy },
    zalega: { pas: "#FBF0DC", tekst: "#B9791A", ramka: "#E7C489", tlo: "#FFFDF7" },
    brak: { pas: "#FBECEA", tekst: C.czerwony, ramka: "#EEB6AE", tlo: "#FFFAF9" },
    wstrzymana: { pas: C.jasny, tekst: C.szary, ramka: C.linia, tlo: C.bialy },
  }[k.kondycja] || { pas: C.jasny, tekst: C.szary, ramka: C.linia, tlo: C.bialy };

  const etykietaPasa =
    k.kondycja === "brak" ? "Brak raportu"
    : k.kondycja === "wstrzymana" ? "Wstrzymana"
    : k.dniOd === 0 ? "Raport z dziś"
    : k.dniOd === 1 ? "1 dzień od raportu"
    : `${k.dniOd} dni od raportu`;

  // Przy zalegających piszemy „zalega: <nazwisko>", ale gdy inwestycja nie ma
  // przypisanego kierownika, nie ma kogo wskazać — wtedy sama informacja o braku.
  const osoby = k.pmy.length > 0 ? k.pmy.join(", ") : "";
  const podpisOsob = osoby ? (zalega ? `zalega: ${osoby}` : osoby) : "bez kierownika";
  const postep = sredniPostep(o.harmonogram);
  const opoz = opoznienieInwestycji(o.harmonogram, o.data_opracowania);
  const komorka = (etykieta, wartosc, kolor) => (
    <div style={{ flex: "1 1 calc(50% - 4px)", background: C.jasny, borderRadius: 6, padding: "6px 8px" }}>
      <div style={{ fontFamily: C.mono, fontSize: 9, fontWeight: 400, textTransform: "uppercase", letterSpacing: "0.08em", color: C.szary2 }}>{etykieta}</div>
      <div style={{ fontSize: 13, fontWeight: 700, color: kolor || C.czarny }}>{wartosc}</div>
    </div>
  );

  return (
    <div
      onClick={onKlik}
      title={k.ostatni ? "Kliknij, aby zawęzić listę raportów do tej inwestycji" : "Ta inwestycja nie ma jeszcze żadnego raportu"}
      style={{
        background: T.tlo,
        border: `2px solid ${aktywny ? C.zolty : T.ramka}`,
        borderRadius: 10,
        padding: 16,
        cursor: "pointer",
        transition: "border-color .15s",
        opacity: k.kondycja === "wstrzymana" ? 0.75 : 1,
      }}
    >
      {/* Pas kondycji raportowania — wychodzi na krawędzie kafla */}
      <div style={{ margin: "-16px -16px 12px", padding: "7px 12px", background: T.pas, borderRadius: "8px 8px 0 0",
        display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 6 }}>
        <span style={{ fontFamily: C.mono, fontSize: 9.5, fontWeight: 700, letterSpacing: "0.08em", textTransform: "uppercase", color: T.tekst, whiteSpace: "nowrap" }}>
          {etykietaPasa}
        </span>
        <span title={podpisOsob}
          style={{ fontSize: 11.5, fontWeight: zalega && osoby ? 700 : 400, color: zalega && osoby ? T.tekst : C.szary,
            maxWidth: "100%", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>
          {podpisOsob}
        </span>
      </div>

      <div style={{ fontWeight: 800, fontSize: 15, marginBottom: 6 }}>{k.nazwa}</div>
      <div style={{ fontFamily: C.mono, fontSize: 10, letterSpacing: "0.03em", color: C.szary2, textTransform: "uppercase", marginBottom: 12 }}>
        {k.ostatni
          ? `${k.liczba} ${odmiana(k.liczba, ["raport", "raporty", "raportów"])} · nr ${o.numer} · ${dataRaportu(o) ? fmtPL(dataRaportu(o)) : "—"}`
          : (k.dniOdDodania !== null ? `w bazie od ${k.dniOdDodania} dni · ani jednego raportu` : "ani jednego raportu")}
      </div>

      {k.ostatni && (<>
        {postep !== null && <div style={{ marginBottom: 10 }}><PasekPostepu proc={postep} etykieta="zaawansowanie" szer="100%" /></div>}
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8, marginBottom: 12 }}>
          {komorka(
            "Opóźnienie",
            opoz === null ? "—" : opoz.dni > 0 ? `${opoz.dni} dni` : "brak",
            opoz && opoz.dni > 0 ? C.czerwony : C.czarny
          )}
          {komorka("Zakończenie wg umowy", (() => {
            const zHarm = najpozniejszePlanowaneZakonczenie(o.harmonogram);
            if (zHarm) return fmtPL(zHarm);
            return o.zakonczenie_robot ? fmtPL(o.zakonczenie_robot) : "—";
          })())}
          {komorka("Pozwolenie (PNU)", o.pnu_nie_dotyczy ? "Nie dotyczy" : (o.pnu ? fmtPL(o.pnu) : "—"))}
        </div>
        <Chip wariant={status.wariant}>{status.txt}</Chip>
      </>)}
    </div>
  );
}

function WidokArchiwum({ raporty, inwestycje, przypisania, uzytkownicy, ladowanie, filtr, setFiltr, onOdswiez, onOtworz, onEdytuj, onUsun, mozeEdytowac, godzinyDoEdycji, onPozwolEdycje, onCofnijEdycje, onNowyRaport, jestAdmin, email, onForm, onCashflow, onKoordynacja, onAdmin, onWyloguj }) {
  // Status na plakietce (zagrożenie terminu) — ta sama logika, co w kokpicie koordynacji:
  // harmonogram opóźniający zakończenie całości ma pierwszeństwo, dalej pole „Podsumowanie".
  const statusInwestycji = (raport) => {
    const s = statusZRaportu(raport);
    return { ...s, wariant: wariantStatusu(s.kod) };
  };

  const [tylkoZalegajace, setTylkoZalegajace] = React.useState(false);
  const [pokazAnalize, setPokazAnalize] = React.useState(false); // panel „Analiza portfela (AI)" — tylko admin
  const lista = raporty || [];
  const widoczne = filtr ? lista.filter((r) => r.nazwaProjektu === filtr) : lista;

  // --- KAFLE INWESTYCJI ------------------------------------------------------
  // Źródłem kafli są AKTYWNE inwestycje (nie raporty), więc zakończone znikają
  // z przeglądu, a aktywne bez ani jednego raportu są od razu widoczne jako „brak".
  const dzis = dzisISO();
  const kafle = React.useMemo(() => {
    const zrodlo = (inwestycje && inwestycje.length > 0)
      ? kafleInwestycji({ projekty: inwestycje, raporty: lista, przypisania, uzytkownicy, dzis })
      : kafleZRaportow(lista, dzis);
    return [...zrodlo].sort(sortujKafle);
  }, [inwestycje, przypisania, uzytkownicy, lista, dzis]);

  // Świeżo dodane inwestycje bez raportu nie dostają kafla — nie ma jeszcze czego
  // na nim pokazać. Zostaje po nich tylko przypis pod przeglądem, żeby nikt nie
  // szukał budowy, której „nie ma".
  const nowe = React.useMemo(() => kafle.filter((k) => k.kondycja === "nowa"), [kafle]);
  const grupy = React.useMemo(() => ({
    aktualne: kafle.filter((k) => k.kondycja === "aktualny"),
    zalegajace: kafle.filter((k) => k.kondycja === "zalega" || k.kondycja === "brak"),
    wstrzymane: kafle.filter((k) => k.kondycja === "wstrzymana"),
  }), [kafle]);
  const widoczneKafle = grupy.aktualne.length + grupy.zalegajace.length + grupy.wstrzymane.length;
  const osobyZalegajace = React.useMemo(() => zalegajacyPM(grupy.zalegajace), [grupy.zalegajace]);
  // Gdy po odświeżeniu nikt już nie zalega, przełącznik znika — wracamy do pełnej listy.
  const sekcje = (tylkoZalegajace && grupy.zalegajace.length > 0)
    ? [["zalegajace", `Zalega z raportem — ponad ${PROG_ZALEGANIA_DNI} dni`, grupy.zalegajace]]
    : [
        ["aktualne", "Z aktualnym raportem", grupy.aktualne],
        ["zalegajace", `Zalega z raportem — ponad ${PROG_ZALEGANIA_DNI} dni`, grupy.zalegajace],
        ["wstrzymane", "Wstrzymane", grupy.wstrzymane],
      ];

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", background: C.jasny, minHeight: "100vh", color: C.czarny }}>
      <style>{globalCSS}</style>

      <PasekNawigacji
        aktywny="archiwum"
        jestAdmin={jestAdmin}
        email={email}
        onForm={onForm}
        onArchiwum={() => {}}
        onCashflow={onCashflow}
        onKoordynacja={onKoordynacja}
        onAdmin={onAdmin}
        onWyloguj={onWyloguj}
      />
      <main style={{ maxWidth: 1080, margin: "0 auto", padding: "28px 24px 80px" }}>
        <NaglowekEkranu
          eyebrow="Archiwum"
          tytul="Raporty z budów"
          sub={`Kafle to inwestycje w toku: najpierw te z aktualnym raportem, niżej realnie zalegające ponad ${PROG_ZALEGANIA_DNI} dni — z nazwiskiem kierownika. Kafla nie mają inwestycje zakończone ani świeżo dodane (mają ${PROG_ZALEGANIA_DNI} dni na pierwszy raport), a raporty zakończonych zostają na liście poniżej. Kliknij kafel, aby zawęzić listę.`}
          akcje={<>
            {jestAdmin && (
              <button onClick={() => setPokazAnalize((v) => !v)} aria-expanded={pokazAnalize}
                title="Przegląd portfela inwestycji przygotowany przez AI — widoczny dla administratorów"
                style={{ ...miniBtn, padding: "8px 14px", fontWeight: 700, background: pokazAnalize ? C.czarny : C.bialy, color: pokazAnalize ? C.zoltyBright : C.czarny, border: `1px solid ${pokazAnalize ? C.czarny : C.linia}` }}>
                ✦ Analiza portfela (AI)
              </button>
            )}
            <button onClick={onOdswiez} style={{ ...miniBtn, padding: "8px 14px", fontWeight: 600 }}>↻ Odśwież</button>
            <button onClick={onNowyRaport} style={{ background: C.zolty, color: C.czarny, border: "none", padding: "9px 16px", borderRadius: 6, fontWeight: 700, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit" }}>+ Nowy raport</button>
          </>}
        />
        {ladowanie && (
          <div style={{ textAlign: "center", padding: 40, color: C.szary }}>Wczytywanie z bazy…</div>
        )}

        {jestAdmin && pokazAnalize && !ladowanie && (
          <PanelAnalizyPortfela kafle={kafle} zKafliInwestycji={!!(inwestycje && inwestycje.length > 0)} />
        )}

        {!ladowanie && lista.length === 0 && kafle.length === 0 && (
          <div style={{ textAlign: "center", padding: 60, color: C.szary }}>
            <div style={{ fontSize: 16, marginBottom: 8 }}>Brak zapisanych raportów</div>
            <div style={{ fontSize: 13 }}>Gdy zapiszesz pierwszy raport w bazie, pojawi się tutaj.</div>
          </div>
        )}

        {!ladowanie && (lista.length > 0 || kafle.length > 0) && (
          <>
            {/* 1) Przegląd zbiorczy inwestycji w toku */}
            {grupy.zalegajace.length > 0 && (
              <div style={{ border: "1px solid #F0C0C0", background: "#FCF3F3", borderRadius: 8, padding: "11px 14px", marginBottom: 14,
                display: "flex", flexWrap: "wrap", alignItems: "center", gap: 10 }}>
                <Chip wariant="warn">
                  {grupy.zalegajace.length} {odmiana(grupy.zalegajace.length, ["inwestycja", "inwestycje", "inwestycji"])} bez aktualnego raportu
                </Chip>
                <span style={{ fontSize: 13, color: C.czarny, lineHeight: 1.5 }}>
                  Zalegają: <strong>{osobyZalegajace.join(" · ")}</strong>
                </span>
              </div>
            )}

            <div style={{ display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "space-between", gap: 10, marginBottom: 12 }}>
              <TytulSekcji>Inwestycje w toku · {widoczneKafle}</TytulSekcji>
              {grupy.zalegajace.length > 0 && (
                <PigulkaPrzelacznik
                  opcje={[[false, `Wszystkie (${widoczneKafle})`], [true, `Zalegające (${grupy.zalegajace.length})`]]}
                  wartosc={tylkoZalegajace}
                  onZmiana={setTylkoZalegajace}
                />
              )}
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fill, minmax(240px, 1fr))", gap: 14, marginBottom: 28 }}>
              {sekcje.map(([kod, tytul, pozycje]) => pozycje.length === 0 ? null : (
                <React.Fragment key={kod}>
                  <div style={{ gridColumn: "1 / -1", display: "flex", alignItems: "center", gap: 10, marginTop: kod === "aktualne" ? 0 : 6 }}>
                    <span style={{ fontFamily: C.mono, fontSize: 10, letterSpacing: "0.12em", textTransform: "uppercase", whiteSpace: "nowrap",
                      color: kod === "zalegajace" ? C.czerwony : kod === "wstrzymane" ? C.szary2 : C.szary }}>
                      {tytul} · {pozycje.length}
                    </span>
                    <span style={{ flex: 1, height: 1, background: C.linia }} />
                  </div>
                  {pozycje.map((k) => (
                    <KafelInwestycji
                      key={k.klucz}
                      kafel={k}
                      aktywny={filtr === k.nazwa}
                      status={statusInwestycji(k.ostatni)}
                      onKlik={() => setFiltr(filtr === k.nazwa ? "" : k.nazwa)}
                    />
                  ))}
                </React.Fragment>
              ))}
            </div>

            {/* Świeżo dodane inwestycje — bez kafla, tylko dyskretny przypis */}
            {nowe.length > 0 && (
              <div style={{ marginTop: -18, marginBottom: 24, fontSize: 11.5, color: C.szary2, lineHeight: 1.6 }}>
                Świeżo dodane, jeszcze bez kafla ({PROG_ZALEGANIA_DNI} dni na pierwszy raport):{" "}
                {nowe.map((k, i) => (
                  <span key={k.klucz}>
                    {i > 0 ? " · " : ""}
                    <span style={{ color: C.szary }}>{k.nazwa}</span>
                    {k.terminPierwszegoRaportu ? ` (do ${fmtPL(k.terminPierwszegoRaportu)})` : ""}
                  </span>
                ))}
              </div>
            )}

            {/* Filtr aktywny — informacja */}
            {filtr && (
              <div style={{ marginBottom: 14, fontSize: 13, color: C.szary }}>
                Filtr: <strong style={{ color: C.czarny }}>{filtr}</strong> ·{" "}
                <span onClick={() => setFiltr("")} style={{ color: C.zoltyDeep, fontWeight: 600, cursor: "pointer", textDecoration: "underline" }}>pokaż wszystkie</span>
              </div>
            )}

            {/* 2) Lista raportów — wiersze w stylu abyard.com (numbadge + meta mono + postęp + chip) */}
            <div style={{ background: C.bialy, border: `1px solid ${C.linia}`, borderRadius: 10, padding: "4px 20px" }}>
              {widoczne.length === 0 && (
                <div style={{ padding: "22px 4px", fontSize: 13, color: C.szary, fontStyle: "italic" }}>
                  Brak raportów dla wybranej inwestycji.
                </div>
              )}
              {widoczne.map((r, idx) => {
                const st = statusInwestycji(r);
                const postep = sredniPostep(r.harmonogram);
                const meta = [
                  r.okres_od ? `${fmtPL(r.okres_od)} – ${fmtPL(r.okres_do)}` : null,
                  r.data_opracowania ? fmtPL(r.data_opracowania) : null,
                  r.opracowal || null,
                ].filter(Boolean).join(" · ");
                return (
                  <div key={r.id} style={{ display: "flex", alignItems: "center", gap: 16, padding: "15px 4px", borderBottom: idx === widoczne.length - 1 ? "none" : `1px solid ${C.linia}`, flexWrap: "wrap" }}>
                    <div style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontWeight: 900, fontSize: 22, color: C.czarny, width: 66, flexShrink: 0 }}>
                      <span style={{ color: C.zolty }}>/</span>{String(r.numer).padStart(3, "0")}
                    </div>
                    <div style={{ flex: "1 1 200px", minWidth: 0 }}>
                      <div style={{ fontWeight: 700, fontSize: 15, color: C.czarny }}>{r.nazwaProjektu}</div>
                      <div style={{ fontFamily: C.mono, fontSize: 10.5, color: C.szary2, marginTop: 3, letterSpacing: "0.02em", textTransform: "uppercase" }}>{meta || "—"}</div>
                    </div>
                    {postep !== null && <PasekPostepu proc={postep} etykieta="zaawansowanie" szer={120} />}
                    <Chip wariant={st.wariant} title={st.txt}>{st.wariant === "warn" ? "Zagrożenie" : st.wariant === "ok" ? "Niezagrożony" : st.txt}</Chip>
                    <div className="arow-act" style={{ display: "flex", flexWrap: "wrap", gap: 6, justifyContent: "flex-end", alignItems: "center", flexShrink: 0 }}>
                      {mozeEdytowac && mozeEdytowac(r) && (() => {
                        const h = godzinyDoEdycji && godzinyDoEdycji(r);
                        return (
                          <>
                            <button onClick={() => onEdytuj(r.id)} style={{ ...miniBtn, background: C.bialy, border: `1px solid ${C.linia}`, fontWeight: 600 }}>Edytuj</button>
                            {h != null && (
                              <span style={{ fontFamily: C.mono, fontSize: 10, color: C.szary, whiteSpace: "nowrap" }} title="Czas, przez jaki możesz jeszcze edytować ten raport">~{h}h</span>
                            )}
                          </>
                        );
                      })()}
                      <button onClick={() => onOtworz(r.id)} title="Podgląd raportu — stamtąd zapiszesz PDF lub wygenerujesz link do raportu" style={{ ...miniBtn, background: C.zolty, border: "none", fontWeight: 700 }}>Otwórz</button>
                      {jestAdmin && onPozwolEdycje && (() => {
                        const aktywne = r.edycja_do && new Date(r.edycja_do).getTime() > Date.now();
                        if (aktywne) {
                          const h = Math.max(1, Math.ceil((new Date(r.edycja_do).getTime() - Date.now()) / (3600 * 1000)));
                          return (
                            <>
                              <span style={{ fontFamily: C.mono, fontSize: 10, color: "#1B7A3D", whiteSpace: "nowrap" }} title="Edycja odblokowana — autor i przypisani PM mogą edytować">otwarta ~{h}h</span>
                              <button onClick={() => onPozwolEdycje(r)} title="Przedłuż okno edycji o kolejne 24h" style={{ ...miniBtn, background: C.bialy, border: `1px solid ${C.linia}`, fontWeight: 600 }}>Przedłuż</button>
                              <button onClick={() => onCofnijEdycje(r)} title="Zamknij okno edycji od razu" style={{ ...miniBtn, background: C.bialy, border: `1px solid ${C.linia}`, fontWeight: 600 }}>Cofnij</button>
                            </>
                          );
                        }
                        return (
                          <button onClick={() => onPozwolEdycje(r)} title="Odblokuj edycję tego raportu na 24h — dla autora i PM przypisanych do budowy" style={{ ...miniBtn, background: C.bialy, border: `1px solid ${C.linia}`, fontWeight: 600 }}>Pozwól na edycję</button>
                        );
                      })()}
                      {jestAdmin && onUsun && (
                        <button onClick={() => onUsun(r)} title="Usuń raport wraz ze zdjęciami (nieodwracalne)"
                          style={{ ...miniBtn, background: C.bialy, border: `1px solid ${C.czerwony}`, color: C.czerwony, fontWeight: 600 }}>
                          Usuń
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
            <div style={{ marginTop: 12, fontSize: 12, color: C.szary, textAlign: "right" }}>
              Raportów w archiwum: {widoczne.length}{filtr ? ` (z ${lista.length})` : ""}
            </div>
          </>
        )}
      </main>
    </div>
  );
}

/* ---------- ASYSTENT AI (Claude API przez Edge Function `asystent-ai`) -----
   1) Analiza portfela — archiwum, tylko admin, raz dziennie (reset w panelu admina).
   2) Kontrola raportu przed zapisem — formularz, wszyscy.
   3) Redakcja stylu pól opisowych — przycisk w edytorze, wszyscy.
   Dane dla modelu przygotowujemy TU, tymi samymi funkcjami, które liczą
   opóźnienia i statusy na ekranie — model dostaje gotowe wskaźniki i ich nie
   przelicza. Wynik AI to zawsze propozycja: nic nie zapisuje się samo. */

// Sekcje opisowe raportu: [pole formularza, nazwa dla PM i dla modelu].
const SEKCJE_AI = [
  ["infoOgolne", "Stan zaawansowania względem harmonogramu"],
  ["opoznienia", "Opóźnienia"],
  ["wykonawcy", "Wykonawcy prac"],
  ["przetargi", "Przetargi"],
  ["sprawyBudowy", "Sprawy ogólne budowy"],
  ["sprawyInwestora", "Sprawy dotyczące Inwestora"],
  ["placBudowy", "Teren placu budowy"],
];
const NAZWA_SEKCJI_AI = Object.fromEntries(SEKCJE_AI);

const RE_POGRUBIENIE = /font-weight\s*:\s*(bold|[6-9]00)/i;

// HTML pola rich-text -> zwykły tekst dla modelu. Pogrubienie („nowe w tym
// raporcie") zostaje jako **...**. DOMParser tworzy dokument bezczynny —
// nic się nie ładuje ani nie wykonuje.
function htmlNaTekstAI(html) {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const wynik = [];
  const nowaLinia = () => { if (wynik.length && !wynik[wynik.length - 1].endsWith("\n")) wynik.push("\n"); };
  const przejdz = (n) => {
    if (n.nodeType === 3) { wynik.push(n.nodeValue); return; }
    if (n.nodeType !== 1) return;
    if (n.nodeName === "BR") { wynik.push("\n"); return; }
    const blok = ["DIV", "P", "LI"].includes(n.nodeName);
    const pogr = n.nodeName === "B" || n.nodeName === "STRONG" || RE_POGRUBIENIE.test(n.getAttribute("style") || "");
    if (blok) nowaLinia();
    if (pogr) wynik.push("**");
    n.childNodes.forEach(przejdz);
    if (pogr) wynik.push("**");
    if (blok) nowaLinia();
  };
  doc.body.firstChild.childNodes.forEach(przejdz);
  return wynik.join("")
    .replace(/ /g, " ")
    .replace(/\*\*(\s*)\*\*/g, "$1")
    .replace(/[ \t]+\n/g, "\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

// Sanitizer HTML dla edytora: zostawia wyłącznie <b>, <i>, <u>, <br> i tekst.
// Używany na wejściu (to, co wysyłamy) i — obowiązkowo — na odpowiedzi modelu,
// zanim trafi do formularza i do podglądu raportu (dangerouslySetInnerHTML).
function oczyscHtmlAI(html) {
  if (!html) return "";
  const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
  const esc = (t) => t.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
  const ZNACZNIK = { B: "b", STRONG: "b", I: "i", EM: "i", U: "u" };
  const wyjscie = (n) => {
    if (n.nodeType === 3) return esc(n.nodeValue);
    if (n.nodeType !== 1) return "";
    if (n.nodeName === "BR") return "<br>";
    if (["SCRIPT", "STYLE", "TEMPLATE"].includes(n.nodeName)) return "";
    let w = Array.from(n.childNodes).map(wyjscie).join("");
    const styl = n.getAttribute("style") || "";
    if (RE_POGRUBIENIE.test(styl)) w = `<b>${w}</b>`;
    if (/font-style\s*:\s*italic/i.test(styl)) w = `<i>${w}</i>`;
    if (/text-decoration[^;]*underline/i.test(styl)) w = `<u>${w}</u>`;
    const t = ZNACZNIK[n.nodeName];
    if (t) return w ? `<${t}>${w}</${t}>` : "";
    if (["DIV", "P", "LI"].includes(n.nodeName)) return `${w}<br>`;
    return w;
  };
  return Array.from(doc.body.firstChild.childNodes).map(wyjscie).join("").replace(/(<br>)+$/, "");
}

// Harmonogram jako fakty dla modelu: tylko pozycje z danymi, z opóźnieniem
// policzonym tak samo jak w tabeli harmonogramu.
function harmonogramDlaAI(harmonogram, dataOdn) {
  if (!Array.isArray(harmonogram) || harmonogram.length === 0) return null;
  const pozycje = [];
  for (const w of harmonogram) {
    const ef = efektywnyWiersz(w);
    const proc = parseInt(ef.proc, 10);
    if (!(ef.start || ef.koniec || ef.rzecz || !isNaN(proc))) continue;
    pozycje.push({
      zadanie: ef.zadanie || "(bez nazwy)",
      start: ef.start || null,
      koniec_wg_umowy: ef.koniec || null,
      koniec_prognoza_lub_rzeczywisty: ef.rzecz || null,
      zaawansowanie_proc: isNaN(proc) ? null : proc,
      opoznienie_dni: opoznienieDni(ef, dataOdn),
    });
  }
  if (pozycje.length === 0) return null;
  const opoz = opoznienieInwestycji(harmonogram, dataOdn);
  return {
    srednie_zaawansowanie_proc: sredniPostep(harmonogram),
    planowane_zakonczenie_wg_harmonogramu: najpozniejszePlanowaneZakonczenie(harmonogram) || null,
    opoznienie_zakonczenia_inwestycji_dni: opoz ? Math.max(0, opoz.dni) : null,
    termin_zakonczenia_zagrozony_wg_harmonogramu: harmonogramWymuszaZagrozenie(harmonogram, dataOdn),
    pozycje,
  };
}

// Raport (w kształcie formularza) -> dane dla modelu.
function raportDlaAI(f) {
  const sekcje = {};
  for (const [pole, nazwa] of SEKCJE_AI) sekcje[nazwa] = htmlNaTekstAI(f[pole]) || "(puste)";
  return {
    numer: f.numer,
    okres_od: f.okresOd || null,
    okres_do: f.okresDo || null,
    data_opracowania: f.dataOpracowania || null,
    opracowal: f.opracowal || null,
    rozpoczecie_budowy: f.rozpoczecie || null,
    zakonczenie_robot: f.zakonczenieRobot || null,
    pozwolenie_na_uzytkowanie: f.pnuNieDotyczy ? "nie dotyczy" : (f.pnu || null),
    sekcje,
    podsumowanie_pm: f.podsumowanie || null,
    harmonogram: harmonogramDlaAI(f.harmonogram, f.dataOpracowania),
  };
}

// Okno dialogowe asystenta. onZamknij = null blokuje zamykanie (np. w trakcie pracy).
function ModalAI({ tytul, onZamknij, children, stopka, szer = 760, eyebrow = "Asystent AI" }) {
  return (
    <div onClick={onZamknij || undefined}
      style={{ position: "fixed", inset: 0, background: "rgba(15,15,14,0.55)", zIndex: 60, display: "flex", alignItems: "flex-start", justifyContent: "center", padding: "6vh 16px", overflowY: "auto" }}>
      <div role="dialog" aria-modal="true" onClick={(e) => e.stopPropagation()}
        style={{ background: C.bialy, borderRadius: 10, width: "100%", maxWidth: szer, boxShadow: "0 12px 40px rgba(0,0,0,0.25)", fontFamily: "'Segoe UI', system-ui, sans-serif", color: C.czarny }}>
        <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12, padding: "16px 20px", borderBottom: `1px solid ${C.linia}` }}>
          <div>
            <div style={{ fontFamily: C.mono, fontSize: 10, letterSpacing: "0.14em", textTransform: "uppercase", color: C.zoltyDeep }}>
              <span style={{ color: C.zolty, fontWeight: 700 }}>/</span> {eyebrow}
            </div>
            <div style={{ fontWeight: 700, fontSize: 16, marginTop: 3 }}>{tytul}</div>
          </div>
          {onZamknij && (
            <button onClick={onZamknij} aria-label="Zamknij" style={{ ...miniBtn, fontSize: 16, lineHeight: 1, padding: "4px 10px" }}>×</button>
          )}
        </div>
        <div style={{ padding: "18px 20px" }}>{children}</div>
        {stopka && (
          <div style={{ display: "flex", justifyContent: "flex-end", gap: 10, flexWrap: "wrap", padding: "14px 20px", borderTop: `1px solid ${C.linia}` }}>{stopka}</div>
        )}
      </div>
    </div>
  );
}

function PracaAI({ tekst }) {
  return (
    <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "18px 0", color: C.szary, fontSize: 13.5 }}>
      <span className="ai-kolko" style={{ width: 18, height: 18, borderRadius: "50%", border: `2.5px solid ${C.linia}`, borderTopColor: C.zolty, flexShrink: 0 }} />
      {tekst}
    </div>
  );
}

function BladAI({ tekst }) {
  return (
    <div style={{ padding: "10px 12px", background: "#FDECEA", border: "1px solid #F3C7C1", borderRadius: 6, fontSize: 13, color: "#8A2018" }}>{tekst}</div>
  );
}

const NOTA_AI = "Wynik wygenerowany przez AI na podstawie treści raportów — traktuj jako podpowiedź i weryfikuj przed przekazaniem dalej.";

/* ---- 2) Kontrola raportu przed zapisem (okno wyniku) --------------------- */
function OknoKontroliAI({ stan, onZamknij }) {
  const wynik = stan?.wynik;
  const uwagi = wynik?.uwagi || [];
  return (
    <ModalAI tytul="Kontrola raportu" onZamknij={stan?.trwa ? null : onZamknij}
      stopka={stan?.trwa ? null : <button style={btnPrimary} onClick={onZamknij}>Zamknij</button>}>
      {stan?.trwa && <PracaAI tekst="Sprawdzam spójność raportu… (zwykle do minuty)" />}
      {stan?.blad && <BladAI tekst={stan.blad} />}
      {wynik && (
        <>
          <p style={{ fontSize: 14, lineHeight: 1.55, margin: "0 0 14px" }}>{wynik.ocena}</p>
          {uwagi.length === 0 ? (
            <div style={{ padding: "10px 12px", background: "#E6F3EA", borderRadius: 6, fontSize: 13.5, color: C.zielony, fontWeight: 600 }}>
              ✓ Asystent nie znalazł problemów do poprawy.
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {uwagi.map((u, i) => (
                <div key={i} style={{ padding: "10px 12px", border: `1px solid ${C.linia}`, borderLeft: `4px solid ${u.waga === "istotna" ? C.czerwony : C.zolty}`, borderRadius: 6 }}>
                  <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 4 }}>
                    <Chip wariant={u.waga === "istotna" ? "warn" : "hold"}>{u.waga}</Chip>
                    <span style={{ fontFamily: C.mono, fontSize: 10.5, color: C.szary, textTransform: "uppercase", letterSpacing: "0.06em" }}>{u.pole}</span>
                  </div>
                  <div style={{ fontSize: 13.5, lineHeight: 1.5 }}>{u.uwaga}</div>
                </div>
              ))}
            </div>
          )}
          <p style={{ fontSize: 11.5, color: C.szary2, margin: "14px 0 0", lineHeight: 1.5 }}>
            Uwagi nie blokują zapisu. {NOTA_AI}
          </p>
        </>
      )}
    </ModalAI>
  );
}

/* ---- 1) Analiza portfela (archiwum, tylko admin) ------------------------- */
const OPIS_KONDYCJI_AI = {
  aktualny: "raport aktualny",
  zalega: `zalega z raportem (ponad ${PROG_ZALEGANIA_DNI} dni)`,
  brak: "brak jakiegokolwiek raportu",
  nowa: "świeżo dodana, termin pierwszego raportu jeszcze nie minął",
  wstrzymana: "inwestycja wstrzymana",
};
// Spójne z Edge Function: „w_toku" bez zleconego batcha po 15 min = przerwana;
// zlecony batch czekamy do 6 h (zwykle kończy się w kilka minut).
const PRZETERMINOWANIE_AI_MS = 15 * 60 * 1000;
const MAKS_CZAS_BATCHA_AI_MS = 6 * 3600 * 1000;

function fmtDataGodz(iso) {
  if (!iso) return "";
  return new Date(iso).toLocaleString("pl-PL", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

// Stan wpływów od klientów (moduł „Wpływy od kontrahentów”) dla analizy AI.
// Wszystkie kwoty i dni liczy system — model ich nie przelicza.
function wplywyDlaAI(kontrakty, projekty, dzis) {
  const projMap = Object.fromEntries((projekty || []).map((p) => [p.id, p]));
  const r2 = (x) => Math.round((x || 0) * 100) / 100;
  const za4tyg = wplDodajDni(dzis, 28);
  const suma = { po_terminie_brutto: 0, po_terminie_liczba: 0, do_wplywu_4_tyg_brutto: 0, bez_daty_brutto: 0, bez_daty_liczba: 0, niepokryte_transzami_brutto: 0 };
  const lista = [];
  for (const k of kontrakty) {
    if (!wplKontraktAktywny(k, projMap)) continue;
    const ps = wplPodsumowanieKontraktu(k);
    const al = wplAlertyKontraktu(k, dzis, projMap);
    const otwarte = (k.pozycje || []).filter((p) => !wplZaplacona(p)).map((p) => {
      const b = wplBrutto(p, k) || 0, d = p.termin_platnosci || null;
      const dniPo = d && d < dzis ? wplDni(d, dzis) : 0;
      if (!d) { suma.bez_daty_brutto += b; suma.bez_daty_liczba++; }
      else if (d < dzis) { suma.po_terminie_brutto += b; suma.po_terminie_liczba++; }
      else if (d <= za4tyg) suma.do_wplywu_4_tyg_brutto += b;
      return { rodzaj: wplMaFv(p) ? `faktura ${p.nr_fv}` : "prognoza PM (bez FV)", opis: p.opis || "", termin_platnosci: d, brutto: r2(b), dni_po_terminie: dniPo };
    }).sort((a, b) => (a.termin_platnosci || "9999").localeCompare(b.termin_platnosci || "9999"));
    const niepokryte = Math.max(0, ps.wartBrutto - ps.zaplacono - ps.doZaplaty);
    if (niepokryte > 1) suma.niepokryte_transzami_brutto += niepokryte;
    lista.push({
      kontrakt: k.nazwa, klient: k.klient || "", inwestycja_w_generatorze: k.projekt_id ? projMap[k.projekt_id]?.nazwa || "" : "",
      wystawia_fv: k.strona, status: WPL_STATUS[k.status]?.nazwa || k.status,
      wartosc_brutto: r2(ps.wartBrutto), wplynelo_brutto: r2(ps.zaplacono),
      wplynelo_proc: ps.procZaplacono == null ? null : Math.round(ps.procZaplacono * 100),
      pozostalo_brutto: r2(ps.pozostalo), niepokryte_transzami_brutto: r2(niepokryte > 1 ? niepokryte : 0),
      alerty: [al.liczbaPoTerminie ? `${al.liczbaPoTerminie} transz(e) po terminie` : "", al.brakPrognozy || "", al.niepelne || ""].filter(Boolean),
      transze_niezaplacone: otwarte,
    });
  }
  for (const x of Object.keys(suma)) suma[x] = typeof suma[x] === "number" && x.endsWith("brutto") ? r2(suma[x]) : suma[x];
  return { data: dzis, opis: "Kwoty brutto w zł. Prognoza PM = transza bez numeru FV (spodziewana data i kwota wpływu). Faktura = wystawiona FV. Dni po terminie liczone od daty płatności.", podsumowanie: suma, kontrakty: lista };
}

function PanelAnalizyPortfela({ kafle, zKafliInwestycji }) {
  const [analizy, setAnalizy] = useState(null); // null = wczytywanie
  const [blad, setBlad] = useState("");
  const [startuje, setStartuje] = useState(false);

  const wczytaj = useCallback(async () => {
    try {
      setAnalizy(await ostatnieAnalizyPortfela());
      setBlad("");
    } catch (e) {
      console.error(e);
      setBlad("Nie udało się wczytać analiz (czy skrypt supabase/asystent_ai.sql jest zainstalowany?).");
      setAnalizy([]);
    }
  }, []);
  useEffect(() => { wczytaj(); }, [wczytaj]);

  const dzis = dzisPL();
  const swieza = (a) => Date.now() - new Date(a.utworzono).getTime() < (a.batch_id ? MAKS_CZAS_BATCHA_AI_MS : PRZETERMINOWANIE_AI_MS);
  const wToku = (analizy || []).find((a) => a.status === "w_toku" && !a.uniewazniona && swieza(a));
  const ostatnia = (analizy || []).find((a) => a.status === "gotowa");
  const blokujeDzis = (analizy || []).some((a) => a.dzien === dzis && !a.uniewazniona && (a.status === "gotowa" || (a.status === "w_toku" && swieza(a))));
  const ostatniBlad = analizy?.[0]?.status === "blad" ? analizy[0] : null;
  const mozna = analizy !== null && !blokujeDzis && zKafliInwestycji && kafle.length > 0 && !startuje;

  // Odpytywanie, dopóki analiza się generuje: Edge Function sprawdza zadanie
  // w Batch API i zapisuje wynik, a my wczytujemy tabelę na nowo.
  useEffect(() => {
    if (!wToku) return undefined;
    let aktywny = true;
    const krok = async () => {
      try { await odbierzAnalizePortfela(); } catch (e) { console.error(e); }
      if (aktywny) await wczytaj();
    };
    krok();
    const t = setInterval(krok, 15000);
    return () => { aktywny = false; clearInterval(t); };
  }, [wToku?.id, wczytaj]);

  async function generuj() {
    if (!mozna) return;
    if (!window.confirm(`Wygenerować analizę portfela (${kafle.length} ${odmiana(kafle.length, ["inwestycja", "inwestycje", "inwestycji"])})?\n\nAnaliza będzie widoczna dla wszystkich administratorów. Kolejną można wygenerować dopiero jutro (albo po resecie w panelu admina).`)) return;
    setStartuje(true);
    setBlad("");
    try {
      const pelne = await raportyDoAnalizy(kafle.map((k) => k.klucz));
      const inwestycje = kafle.map((k) => {
        const [ost, pop] = pelne[k.klucz] || [];
        return {
          nazwa: k.nazwa,
          kierownicy: k.pmy,
          kondycja_raportowania: OPIS_KONDYCJI_AI[k.kondycja] || k.kondycja,
          dni_od_ostatniego_raportu: k.dniOd,
          status_terminu: ost ? statusZRaportu(ost).txt : "brak raportu",
          najnowszy_raport: ost ? raportDlaAI(mapWierszNaForm(ost)) : null,
          poprzedni_raport: pop ? raportDlaAI(mapWierszNaForm(pop)) : null,
        };
      });
      // Wpływy od klientów — dodatek; gdy się nie wczytają, analiza idzie bez nich.
      let wplywy_od_klientow = null;
      try {
        const [kw, pw] = await Promise.all([listaWplywow(), projektyDoWplywow()]);
        wplywy_od_klientow = wplywyDlaAI(kw, pw, dzis);
      } catch (e) { console.error(e); }
      await generujAnalizePortfela({ data_analizy: dzis, inwestycje, ...(wplywy_od_klientow ? { wplywy_od_klientow } : {}) });
      await wczytaj();
    } catch (e) {
      console.error(e);
      setBlad(e.message || "Nie udało się uruchomić analizy.");
      await wczytaj();
    } finally {
      setStartuje(false);
    }
  }

  const t = ostatnia?.tresc;
  const KOLOR_OCENY = { krytyczna: "warn", uwaga: "hold", stabilna: "ok" };

  return (
    <section style={{ ...card, borderTop: `3px solid ${C.zolty}` }}>
      <div style={{ display: "flex", alignItems: "flex-start", justifyContent: "space-between", gap: 14, flexWrap: "wrap", marginBottom: 12 }}>
        <div>
          <TytulSekcji>Analiza portfela (AI)</TytulSekcji>
          <div style={{ fontSize: 12.5, color: C.szary, marginTop: -6, lineHeight: 1.5, maxWidth: 620 }}>
            Przegląd wszystkich inwestycji w toku na podstawie najnowszych raportów i stanu wpływów od klientów (moduł „Wpływy od kontrahentów”). Widoczna dla administratorów. Generowana raz dziennie — kolejną można utworzyć następnego dnia albo po resecie w panelu admina.
          </div>
        </div>
        <button style={mozna ? btnPrimary : { ...btnPrimary, opacity: 0.45, cursor: "not-allowed" }} onClick={generuj} disabled={!mozna}
          title={mozna ? "" : wToku ? "Analiza właśnie się generuje" : blokujeDzis ? "Dzisiejsza analiza już istnieje — kolejna jutro albo po resecie w panelu admina" : !zKafliInwestycji ? "Brak listy inwestycji — odśwież archiwum" : ""}>
          {startuje ? "Przygotowuję dane…" : wToku ? "Generowanie…" : "Wygeneruj analizę"}
        </button>
      </div>

      {analizy === null && <PracaAI tekst="Wczytywanie…" />}
      {blad && <div style={{ marginBottom: 12 }}><BladAI tekst={blad} /></div>}
      {wToku && <PracaAI tekst={`Analiza generuje się od ${fmtDataGodz(wToku.utworzono)} (${wToku.utworzyl_nazwa || "—"}). Zwykle trwa to kilka minut, wyjątkowo dłużej — wynik pojawi się tutaj sam. Możesz zamknąć stronę, analiza liczy się dalej.`} />}
      {ostatniBlad && !wToku && (
        <div style={{ marginBottom: 12 }}><BladAI tekst={`Ostatnia próba (${fmtDataGodz(ostatniBlad.utworzono)}) nie powiodła się: ${ostatniBlad.blad || "nieznany błąd"}. Można spróbować ponownie.`} /></div>
      )}

      {analizy !== null && !ostatnia && !wToku && (
        <div style={{ fontSize: 13, color: C.szary, fontStyle: "italic" }}>Nie wygenerowano jeszcze żadnej analizy.</div>
      )}

      {ostatnia && t && (
        <div>
          <div style={{ fontFamily: C.mono, fontSize: 10.5, color: C.szary2, letterSpacing: "0.03em", textTransform: "uppercase", marginBottom: 10 }}>
            Wygenerowano {fmtDataGodz(ostatnia.zakonczono || ostatnia.utworzono)} · {ostatnia.utworzyl_nazwa || "—"} · {ostatnia.liczba_inwestycji ?? "?"} inw.
            {ostatnia.dzien !== dzis && <span style={{ color: C.zoltyDeep }}> · analiza z poprzedniego dnia</span>}
            {ostatnia.dzien === dzis && ostatnia.uniewazniona && <span style={{ color: C.zoltyDeep }}> · zresetowana — można wygenerować nową</span>}
          </div>
          <p style={{ fontSize: 14, lineHeight: 1.6, margin: "0 0 16px" }}>{t.podsumowanie}</p>

          <div style={{ display: "flex", flexDirection: "column", gap: 10, marginBottom: 18 }}>
            {(t.inwestycje || []).map((i, idx) => (
              <div key={idx} style={{ padding: "11px 13px", border: `1px solid ${C.linia}`, borderRadius: 7, background: C.bialy }}>
                <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap", marginBottom: 5 }}>
                  <strong style={{ fontSize: 14.5 }}>{i.nazwa}</strong>
                  <Chip wariant={KOLOR_OCENY[i.ocena] || "neutral"}>{i.ocena}</Chip>
                </div>
                <div style={{ fontSize: 13.5, lineHeight: 1.55 }}>{i.kluczowe}</div>
                {i.zmiany && <div style={{ fontSize: 12.5, lineHeight: 1.5, color: C.szary, marginTop: 5 }}><strong style={{ color: C.czarny, fontWeight: 600 }}>Zmiany: </strong>{i.zmiany}</div>}
              </div>
            ))}
          </div>

          {t.wplywy && (t.wplywy.podsumowanie || (t.wplywy.sprawy || []).length > 0) && (
            <div style={{ marginBottom: 18 }}>
              <div style={lbl}>Wpływy od klientów</div>
              {t.wplywy.podsumowanie && <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: "0 0 8px" }}>{t.wplywy.podsumowanie}</p>}
              {(t.wplywy.sprawy || []).length > 0 && (
                <div className="tabela-scroll-own" style={{ overflowX: "auto" }}>
                  <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 520 }}>
                    <thead><tr><th style={thAdm}>Kontrakt</th><th style={thAdm}>Ocena</th><th style={thAdm}>Sprawa</th></tr></thead>
                    <tbody>
                      {t.wplywy.sprawy.map((w, idx) => (
                        <tr key={idx} style={{ borderBottom: `1px solid ${C.linia}` }}>
                          <td style={{ padding: "8px 12px", fontWeight: 600, verticalAlign: "top" }}>{w.kontrakt}</td>
                          <td style={{ padding: "8px 12px", verticalAlign: "top" }}><Chip wariant={KOLOR_OCENY[w.ocena] || "neutral"}>{w.ocena}</Chip></td>
                          <td style={{ padding: "8px 12px", lineHeight: 1.5 }}>{w.sprawa}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              )}
            </div>
          )}

          {(t.decyzje || []).length > 0 && (
            <div style={{ marginBottom: 18 }}>
              <div style={lbl}>Sprawy czekające na decyzję</div>
              <div className="tabela-scroll-own" style={{ overflowX: "auto" }}>
                <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13, minWidth: 520 }}>
                  <thead><tr><th style={thAdm}>Inwestycja</th><th style={thAdm}>Kto</th><th style={thAdm}>Sprawa</th></tr></thead>
                  <tbody>
                    {t.decyzje.map((d, idx) => (
                      <tr key={idx} style={{ borderBottom: `1px solid ${C.linia}` }}>
                        <td style={{ padding: "8px 12px", fontWeight: 600, verticalAlign: "top" }}>{d.inwestycja}</td>
                        <td style={{ padding: "8px 12px", whiteSpace: "nowrap", verticalAlign: "top" }}>{d.kto}</td>
                        <td style={{ padding: "8px 12px", lineHeight: 1.5 }}>{d.sprawa}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {(t.jakosc_raportowania || []).length > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={lbl}>Jakość raportowania</div>
              <ul style={{ margin: 0, paddingLeft: 18, fontSize: 13, lineHeight: 1.6 }}>
                {t.jakosc_raportowania.map((j, idx) => <li key={idx}><strong>{j.inwestycja}:</strong> {j.uwaga}</li>)}
              </ul>
            </div>
          )}
          <p style={{ fontSize: 11.5, color: C.szary2, margin: "10px 0 0", lineHeight: 1.5 }}>{NOTA_AI}</p>
        </div>
      )}
    </section>
  );
}

/* ---- Panel admina: reset dziennej analizy + koszt AI w miesiącu ---------- */
function SekcjaAsystentaAI({ pokazToast }) {
  const [analizy, setAnalizy] = useState(null);
  const [zuzycie, setZuzycie] = useState(null);
  const [blad, setBlad] = useState("");
  const [zapis, setZapis] = useState(false);

  const wczytaj = useCallback(async () => {
    try {
      const [a, z] = await Promise.all([ostatnieAnalizyPortfela(), zuzycieAIMiesiac()]);
      setAnalizy(a);
      setZuzycie(z);
      setBlad("");
    } catch (e) {
      console.error(e);
      setBlad("Nie udało się wczytać danych asystenta (czy skrypt supabase/asystent_ai.sql jest zainstalowany?).");
    }
  }, []);
  useEffect(() => { wczytaj(); }, [wczytaj]);

  const dzis = dzisPL();
  const dzisiejsze = (analizy || []).filter((a) => a.dzien === dzis && a.status === "gotowa");
  const aktywnaDzis = dzisiejsze.find((a) => !a.uniewazniona);
  const zresetowanaDzis = dzisiejsze.find((a) => a.uniewazniona && a.zresetowano);
  // Przełącznik „włączony" = dzisiejsza analiza zresetowana i nikt jeszcze nie wygenerował nowej.
  const wlaczony = !aktywnaDzis && !!zresetowanaDzis;
  const dostepny = !!aktywnaDzis || !!zresetowanaDzis;

  async function przelacz() {
    if (!dostepny || zapis) return;
    const nowy = !wlaczony;
    if (nowy && !window.confirm("Zresetować dzisiejszą analizę portfela?\n\nAnaliza zostanie w archiwum do wglądu, ale każdy administrator będzie mógł od razu wygenerować nową.")) return;
    setZapis(true);
    try {
      await ustawResetAnalizyPortfela(nowy);
      pokazToast(nowy ? "Reset włączony — można wygenerować nową analizę" : "Reset cofnięty — obowiązuje dzisiejsza analiza");
      await wczytaj();
    } catch (e) {
      console.error(e);
      pokazToast("Błąd zmiany ustawienia: " + (e.message || e));
    } finally {
      setZapis(false);
    }
  }

  const fmtUSD = (n) => `${(Number(n) || 0).toLocaleString("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} USD`;
  const NAZWY_TRYBOW = { portfel: "analiza portfela", kontrola: "kontrola raportu", styl: "redakcja stylu" };

  return (
    <section style={card}>
      <div style={secTitle}><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>Asystent AI</div>
      {blad && <div style={{ marginBottom: 12 }}><BladAI tekst={blad} /></div>}
      <div style={{ display: "flex", alignItems: "center", gap: 14, flexWrap: "wrap", paddingBottom: 14, borderBottom: `1px solid ${C.linia}` }}>
        <button type="button" role="switch" aria-checked={wlaczony} onClick={przelacz} disabled={!dostepny || zapis}
          style={{ width: 46, height: 26, borderRadius: 999, border: "none", padding: 3, cursor: dostepny ? "pointer" : "not-allowed", background: wlaczony ? C.zolty : C.linia, display: "flex", justifyContent: wlaczony ? "flex-end" : "flex-start", flexShrink: 0 }}>
          <span style={{ width: 20, height: 20, borderRadius: "50%", background: C.bialy, boxShadow: "0 1px 3px rgba(0,0,0,0.25)" }} />
        </button>
        <div style={{ flex: "1 1 320px", fontSize: 13, lineHeight: 1.5 }}>
          <strong>Reset dziennej analizy portfela</strong>
          <div style={{ color: C.szary, fontSize: 12.5 }}>
            {analizy === null ? "Wczytywanie…"
              : wlaczony ? "Włączony — dzisiejsza analiza jest unieważniona, w archiwum można wygenerować nową. Wyłącz, aby przywrócić blokadę do jutra."
              : aktywnaDzis ? `Dzisiejsza analiza z ${fmtDataGodz(aktywnaDzis.zakonczono || aktywnaDzis.utworzono)} blokuje kolejną do jutra. Włącz, aby pozwolić wygenerować nową już dziś.`
              : "Dziś nie wygenerowano analizy — generowanie w archiwum jest dostępne bez resetu."}
          </div>
        </div>
      </div>
      <div style={{ paddingTop: 14, fontSize: 13, lineHeight: 1.6 }}>
        <strong>Szacowany koszt w tym miesiącu: {zuzycie ? fmtUSD(zuzycie.suma) : "…"}</strong>
        {zuzycie && zuzycie.liczba > 0 && (
          <div style={{ color: C.szary, fontSize: 12.5 }}>
            {Object.entries(zuzycie.wgTrybu).map(([tr, v]) => `${NAZWY_TRYBOW[tr] || tr}: ${v.liczba} × (${fmtUSD(v.koszt)})`).join(" · ")}
          </div>
        )}
        <div style={{ color: C.szary2, fontSize: 11.5, marginTop: 4 }}>
          Szacunek wg cennika API na podstawie zużytych tokenów; faktyczne rozliczenie — w konsoli Anthropic.
        </div>
      </div>
    </section>
  );
}

/* ---------- Udostępnianie raportu linkiem ---------------------------------
   Panel zarządzania linkami (dla zalogowanych, w podglądzie z archiwum)
   + publiczny widok raportu otwieranego z linku (#r/<token>).
   Link pokazuje ŻYWĄ wersję raportu — po edycji inwestor widzi stan aktualny. */

function PanelLinkow({ raportId, jestAdmin }) {
  const [linki, setLinki] = useState(null); // null = wczytywanie
  const [robie, setRobie] = useState(false);
  const [info, setInfo] = useState("");

  const odswiez = useCallback(() => {
    listaUdostepnien(raportId)
      .then(setLinki)
      .catch((e) => { console.error(e); setInfo("Błąd wczytywania linków — czy tabela `udostepnienia` istnieje w Supabase?"); setLinki([]); });
  }, [raportId]);
  useEffect(() => { odswiez(); }, [odswiez]);

  const urlZTokenu = (t) => `${window.location.origin}${window.location.pathname}#r/${t}`;

  async function kopiuj(token) {
    const url = urlZTokenu(token);
    try {
      await navigator.clipboard.writeText(url);
      setInfo("Skopiowano link do schowka ✓");
    } catch {
      // clipboard bywa zablokowany (http / stare Safari) — pokaż link do ręcznego skopiowania
      setInfo(url);
    }
  }
  async function nowyLink() {
    setRobie(true);
    try {
      const u = await utworzUdostepnienie(raportId);
      await kopiuj(u.token);
      odswiez();
    } catch (e) {
      console.error(e);
      setInfo("Nie udało się utworzyć linku");
    } finally {
      setRobie(false);
    }
  }
  async function uniewaznij(id) {
    try { await wylaczUdostepnienie(id); setInfo("Link unieważniony"); odswiez(); }
    catch (e) { console.error(e); setInfo("Nie udało się unieważnić linku"); }
  }

  const aktywny = (l) => !l.wylaczony;
  const statusLinku = (l) => l.wylaczony
    ? { txt: "unieważniony", kolor: "#C0392B" }
    : { txt: "aktywny", kolor: "#1B7A3D" };

  return (
    <div className="noprint" style={{ maxWidth: 794, margin: "16px auto 0", background: C.bialy, borderRadius: 8, padding: "16px 20px", boxShadow: "0 4px 30px rgba(0,0,0,0.3)", fontSize: 13, color: C.czarny }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 10, flexWrap: "wrap", gap: 8 }}>
        <div style={{ fontWeight: 800, textTransform: "uppercase", letterSpacing: 1, fontSize: 12 }}>Linki do raportu</div>
        <button onClick={nowyLink} disabled={robie} style={{ background: C.zolty, color: C.czarny, border: "none", padding: "7px 16px", borderRadius: 6, fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" }}>
          {robie ? "Tworzę…" : "+ Nowy link (kopiuje do schowka)"}
        </button>
      </div>
      <p style={{ margin: "0 0 10px", color: C.szary, fontSize: 12, lineHeight: 1.4 }}>
        Osoba z linkiem widzi raport bez logowania (zawsze aktualną wersję) i może zapisać go jako PDF.
        Link działa bezterminowo{jestAdmin ? " — możesz go unieważnić w każdej chwili." : "; unieważnić może go administrator."}
      </p>
      {info && <div style={{ background: C.zoltyJasny, borderLeft: `3px solid ${C.zolty}`, padding: "6px 10px", marginBottom: 10, fontSize: 12, wordBreak: "break-all" }}>{info}</div>}
      {linki === null && <div style={{ color: C.szary }}>Wczytywanie…</div>}
      {linki !== null && linki.length === 0 && <div style={{ color: C.szary }}>Ten raport nie ma jeszcze żadnych linków.</div>}
      {linki !== null && linki.length > 0 && (
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 12 }}>
          <thead>
            <tr>
              {["Utworzony", "Otwarcia", "Ostatnio otwarty", "Status", ""].map((h, i, arr) => (
                <th key={i} style={{ textAlign: i === arr.length - 1 ? "right" : "left", padding: "4px 6px", borderBottom: `2px solid ${C.czarny}`, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.5 }}>{h}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {linki.map((l) => {
              const st = statusLinku(l);
              return (
                <tr key={l.id} style={{ borderBottom: `1px solid ${C.linia}` }}>
                  <td style={{ padding: "6px" }}>{fmtPL(l.utworzono?.slice(0, 10))}</td>
                  <td style={{ padding: "6px" }}>{l.otwarcia}</td>
                  <td style={{ padding: "6px" }}>{l.ostatnie_otwarcie ? fmtPL(l.ostatnie_otwarcie.slice(0, 10)) : "—"}</td>
                  <td style={{ padding: "6px", color: st.kolor, fontWeight: 700 }}>{st.txt}</td>
                  <td style={{ padding: "6px", textAlign: "right", whiteSpace: "nowrap" }}>
                    {aktywny(l) && (
                      <>
                        <button onClick={() => kopiuj(l.token)} style={{ ...miniBtn, background: C.bialy, border: `1px solid ${C.linia}`, fontWeight: 600, marginRight: jestAdmin ? 6 : 0 }}>Kopiuj</button>
                        {jestAdmin && (
                          <button onClick={() => uniewaznij(l.id)} style={{ ...miniBtn, background: C.bialy, border: `1px solid ${C.czerwony}`, color: C.czerwony, fontWeight: 600 }}>Unieważnij</button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
          </tbody>
        </table>
      )}
    </div>
  );
}

function WidokPubliczny({ token }) {
  const [stan, setStan] = useState("laduje"); // laduje | ok | brak | blad
  const [formPub, setFormPub] = useState(null);

  useEffect(() => {
    raportPoTokenie(token)
      .then((w) => {
        if (!w) { setStan("brak"); return; }
        const f = mapWierszNaForm(w);
        f.projekt = w.projekt_nazwa || "";
        setFormPub(f);
        setStan("ok");
      })
      .catch((e) => { console.error(e); setStan("blad"); });
  }, [token]);

  if (stan === "ok" && formPub) {
    return <PodgladPDF form={formPub} onBack={null} nazwaPliku={nazwaPliku(formPub)} publiczny />;
  }
  return (
    <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", background: C.czarny, fontFamily: "'Segoe UI', system-ui, sans-serif", padding: 20 }}>
      {stan === "laduje" ? (
        <div style={{ color: C.szary }}>Wczytywanie raportu…</div>
      ) : (
        <div style={{ background: C.bialy, borderRadius: 10, padding: "32px 36px", maxWidth: 440, textAlign: "center" }}>
          <div style={{ marginBottom: 10 }}><span style={{ color: C.zolty, fontWeight: 800, fontSize: 26 }}>/</span><span style={{ fontWeight: 800, fontSize: 24 }}>Abyard</span></div>
          <div style={{ fontWeight: 800, fontSize: 16, marginBottom: 8 }}>Ten link jest nieaktywny</div>
          <p style={{ color: C.szary, fontSize: 13, lineHeight: 1.5, margin: 0 }}>
            {stan === "brak"
              ? "Link został unieważniony lub nie istnieje. Poproś nadawcę o nowy link do raportu."
              : "Nie udało się wczytać raportu. Spróbuj ponownie za chwilę lub poproś nadawcę o nowy link."}
          </p>
        </div>
      )}
    </div>
  );
}

/* ---------- Podgląd / PDF ------------------------------------------------- */
/* ============================================================================
   EKSPORT PDF (pdfmake) — wektorowy plik budowany z danych raportu.
   Jeden klik „Pobierz PDF", ten sam plik za każdym razem, tekst zaznaczalny.
   Jedyna droga do PDF — układ i typografia odwzorowują podgląd (PodgladPDF).
   ========================================================================== */

// URL/dataURL -> dataURL (base64). Zwraca null przy błędzie (pomijamy obraz).
async function urlNaDataUrl(url) {
  if (!url) return null;
  if (url.startsWith("data:")) return url;
  try {
    const resp = await fetch(url);
    if (!resp.ok) return null;
    const blob = await resp.blob();
    return await new Promise((res, rej) => {
      const fr = new FileReader();
      fr.onload = () => res(fr.result);
      fr.onerror = () => rej(new Error("read"));
      fr.readAsDataURL(blob);
    });
  } catch { return null; }
}
function wczytajObrazek(dataUrl) {
  return new Promise((res) => {
    const img = new Image();
    img.onload = () => res(img);
    img.onerror = () => res(null);
    img.src = dataUrl;
  });
}
// Zwraca { dataUrl (PNG/JPEG — pdfmake nie przyjmuje innych), w, h } albo null.
// maxWymiar/jakosc: PDF osadza obraz 1:1, więc oryginały 4000 px (3–4 MB każdy)
// rozdymały plik do kilkudziesięciu MB. Skalujemy do rozsądnej rozdzielczości
// druku i przekodowujemy na JPEG — dotyczy też raportów, których zdjęcia leżą w
// Storage w pełnej rozdzielczości (podgląd był kompresowany, ale do Storage szedł
// oryginał). Obrazy już małe/JPEG-owe przepuszczamy bez rekompresji.
async function przygotujObraz(url, maxWymiar = 1600, jakosc = 0.82) {
  const dataUrl = await urlNaDataUrl(url);
  if (!dataUrl) return null;
  const img = await wczytajObrazek(dataUrl);
  if (!img) return null;
  const w = img.naturalWidth, h = img.naturalHeight;
  const mime = (dataUrl.slice(5, dataUrl.indexOf(";")) || "").toLowerCase();
  const jpegLubPng = mime === "image/png" || mime === "image/jpeg";
  const zaDuze = Math.max(w, h) > maxWymiar;
  // W rozsądnym rozmiarze i akceptowalnym formacie — osadzamy bez straty jakości.
  if (jpegLubPng && !zaDuze) return { dataUrl, w, h };
  // Node/harness (brak canvasu) — nie przeskalujemy; oddaj oryginał, jeśli to JPEG/PNG.
  if (typeof document === "undefined") return jpegLubPng ? { dataUrl, w, h } : null;
  try {
    const skala = zaDuze ? maxWymiar / Math.max(w, h) : 1;
    const dw = Math.max(1, Math.round(w * skala)), dh = Math.max(1, Math.round(h * skala));
    const cv = document.createElement("canvas");
    cv.width = dw; cv.height = dh;
    const ctx = cv.getContext("2d");
    ctx.fillStyle = "#FFFFFF"; ctx.fillRect(0, 0, dw, dh); // JPEG bez alfy — tło białe
    ctx.drawImage(img, 0, 0, dw, dh);
    return { dataUrl: cv.toDataURL("image/jpeg", jakosc), w: dw, h: dh };
  } catch { return jpegLubPng ? { dataUrl, w, h } : null; }
}

// Wpieka PRAWDZIWE (gładkie) gradienty w grafikę okładki: górny (ciemnienie pod
// pasek nagłówka) i dolny (wtopienie w czerń strony #0F0F0E). Robimy to na canvasie,
// bo pdfmake nie ma pionowego gradientu — a rysowanie go stosem półprzezroczystych
// prostokątów dawało widoczne poziome pasy na jednolitym niebie. Zwraca dataURL JPEG.
async function komponujOkladke(dataUrl) {
  if (typeof document === "undefined") return dataUrl; // Node/SSR — bez kompozycji
  try {
    const img = await wczytajObrazek(dataUrl);
    if (!img) return dataUrl;
    const w = img.naturalWidth, h = img.naturalHeight;
    const cv = document.createElement("canvas");
    cv.width = w; cv.height = h;
    const ctx = cv.getContext("2d");
    ctx.drawImage(img, 0, 0, w, h);
    // Górny gradient — czytelność białego paska nad jasnym niebem.
    const gt = ctx.createLinearGradient(0, 0, 0, h * 0.20);
    gt.addColorStop(0, "rgba(15,15,14,0.55)");
    gt.addColorStop(1, "rgba(15,15,14,0)");
    ctx.fillStyle = gt; ctx.fillRect(0, 0, w, Math.ceil(h * 0.20));
    // Dolny gradient — bezszwowe wtopienie dołu grafiki w czerń strony.
    const gb = ctx.createLinearGradient(0, h * 0.70, 0, h);
    gb.addColorStop(0, "rgba(15,15,14,0)");
    gb.addColorStop(1, "#0F0F0E");
    ctx.fillStyle = gb; ctx.fillRect(0, Math.floor(h * 0.70), w, Math.ceil(h * 0.30));
    return cv.toDataURL("image/jpeg", 0.92);
  } catch { return dataUrl; }
}

// HTML z edytora (b/i/u/span/listy/br/div/p) -> tablica „runs" dla pdfmake.
// Pogrubienia, kursywę i podkreślenia wykrywamy zarówno ze znaczników
// (b/strong, i/em, u/s), jak i ze STYLI INLINE (font-weight/style/text-decoration) —
// przeglądarki (i execCommand ze styleWithCSS, oraz wklejenia) często zapisują
// formatowanie właśnie jako style, a wcześniej takie pogrubienia „ginęły" w PDF.
function htmlNaPdfmake(html) {
  const runs = [];
  const dopisz = (t, st) => { if (t) runs.push({ text: t, ...st }); };
  // Zwraca stan formatowania rozszerzony o cechy danego elementu (znaczniki + style).
  const cechy = (el, st) => {
    const s = { ...st };
    const tag = el.tagName.toLowerCase();
    if (tag === "b" || tag === "strong") s.bold = true;
    if (tag === "i" || tag === "em") s.italics = true;
    if (tag === "u" || tag === "ins") s.decoration = "underline";
    if (tag === "s" || tag === "strike" || tag === "del") s.decoration = "lineThrough";
    const stl = el.style || {};
    const fw = String(stl.fontWeight || "").toLowerCase();
    if (fw === "bold" || fw === "bolder" || parseInt(fw, 10) >= 600) s.bold = true;
    if (String(stl.fontStyle || "").toLowerCase() === "italic") s.italics = true;
    const dec = (String(stl.textDecoration || "") + " " + String(stl.textDecorationLine || "")).toLowerCase();
    if (dec.includes("underline")) s.decoration = "underline";
    else if (dec.includes("line-through")) s.decoration = "lineThrough";
    return s;
  };
  if (html && typeof DOMParser !== "undefined") {
    const doc = new DOMParser().parseFromString(`<div>${html}</div>`, "text/html");
    const walk = (node, st) => {
      node.childNodes.forEach((ch) => {
        if (ch.nodeType === 3) {
          dopisz(ch.textContent, st);
        } else if (ch.nodeType === 1) {
          const tag = ch.tagName.toLowerCase();
          if (tag === "br") { runs.push({ text: "\n" }); return; }
          const s = cechy(ch, st);
          // Listy — każde <li> w osobnym wierszu, z wypunktowaniem/numeracją.
          if (tag === "ul" || tag === "ol") {
            let i = 0;
            ch.childNodes.forEach((li) => {
              if (li.nodeType === 1 && li.tagName.toLowerCase() === "li") {
                i += 1;
                dopisz(tag === "ol" ? `${i}.  ` : "•  ", s);
                walk(li, s);
                runs.push({ text: "\n" });
              }
            });
            return;
          }
          walk(ch, s);
          if (tag === "div" || tag === "p" || tag === "li") runs.push({ text: "\n" });
        }
      });
    };
    if (doc.body.firstChild) walk(doc.body.firstChild, {});
  } else if (html) {
    runs.push({ text: String(html).replace(/<[^>]+>/g, "") });
  }
  return { text: runs.length ? runs : [{ text: "—" }] };
}
function htmlBlok(html) {
  return { ...htmlNaPdfmake(html), fontSize: 10.5, lineHeight: 1.4, margin: [2, 0, 2, 0] };
}

// Czy pole rich-text ma realną treść? Puste akapity (<div><br></div>), same
// spacje lub &nbsp; nie liczą się — inaczej „pusta" sekcja rysowała sam
// nagłówek bez treści (w PDF i w podglądzie).
function maTresc(html) {
  if (!html) return false;
  return html.replace(/<[^>]*>/g, "").replace(/&nbsp;/gi, " ").replace(/\s+/g, "").length > 0;
}

// Paleta redesignu (spójna z abyard.com): ciepła czerń + złocisty amber jako
// jedyny akcent, ciepłe hairline'y, kolory semantyczne dla stanu.
const PDF_KOL = {
  ink: "#0F0F0E", ink2: "#191917", czarny: "#0F0F0E",
  zolty: "#F2A900", zoltyBright: "#FBC441", zoltyDeep: "#C8880B", zoltyJasny: "#FFF6DF",
  szary: "#6E6A62", szary2: "#9A958B", linia: "#E4E1D9",
  czerwony: "#C0392B", zielony: "#1B7A3D", stopka: "#FBF3DF",
};
const PDF_SZER = 515; // szerokość treści A4 przy marginesach 40

// Overline sekcji: „/ TYTUŁ" w monospace (amber) + cienki hairline pod spodem.
// idx — opcjonalny podpis po prawej (numer sekcji / etykieta, np. „TYS. ZŁ").
function overlineStack(tytul, idx, width) {
  return [
    { columns: [
      { text: [{ text: "/ ", color: PDF_KOL.zolty, bold: true }, { text: String(tytul).toUpperCase(), color: PDF_KOL.zoltyDeep }], font: "Mono", fontSize: 11.5, characterSpacing: 1.2, width: "*" },
      idx ? { text: String(idx), font: "Mono", fontSize: 10, color: PDF_KOL.szary2, alignment: "right", width: "auto", margin: [0, 3, 0, 0] } : {},
    ] },
    { canvas: [{ type: "line", x1: 0, y1: 4, x2: width || PDF_SZER, y2: 4, lineWidth: 0.8, lineColor: PDF_KOL.linia }], margin: [0, 4, 0, 0] },
  ];
}

function pdfNaglowekSekcji(tytul, idx) {
  return {
    // headlineLevel — używane przez pageBreakBefore, by nagłówek nie został
    // sam na dole strony (przenosimy go wtedy na następną, do swojej treści).
    headlineLevel: 1,
    stack: overlineStack(tytul, idx),
    margin: [0, 22, 0, 10],
  };
}

// Nagłówek sekcji jako KOMÓRKA (overline) do zagnieżdżenia w tabeli
// keepWithHeaderRows — używane przez pdfSekcjaTekst / pushSekcjaTabela.
function pdfNaglowekKomorka(tytul, idx) {
  return {
    border: [false, false, false, false],
    stack: overlineStack(tytul, idx),
    margin: [0, 0, 0, 2],
  };
}

// Sekcja tekstowa z nagłówkiem TRWALE związanym z pierwszą linią treści.
// Zamiast liczyć pozycję (zawodne pageBreakBefore), wkładamy nagłówek i pierwszą
// linię do jednej tabeli z keepWithHeaderRows — pdfmake nie może ich rozdzielić,
// więc nagłówek nigdy nie zostaje sam/ucięty na dole strony. Reszta treści płynie
// jako osobny węzeł (bez ryzyka ucięcia długich sekcji).
function pdfSekcjaTekst(content, tytul, val) {
  if (!maTresc(val)) return;
  const blok = htmlBlok(val);
  const runs = Array.isArray(blok.text) ? blok.text : [blok.text];
  const iNl = runs.findIndex((r) => r && r.text === "\n");
  const pierwsza = iNl < 0 ? runs : runs.slice(0, iNl);   // pierwsza linia (bez \n)
  const reszta = iNl < 0 ? [] : runs.slice(iNl + 1);      // reszta (podział daje granica węzła)
  content.push({
    table: {
      headerRows: 1,
      keepWithHeaderRows: 1,
      widths: ["*"],
      body: [
        [pdfNaglowekKomorka(tytul)],
        [{ text: pierwsza.length ? pierwsza : [{ text: "" }], fontSize: 10.5, lineHeight: 1.4, margin: [2, 6, 2, 0], border: [false, false, false, false] }],
      ],
    },
    layout: "noBorders",
    margin: [0, 16, 0, 0],
  });
  if (reszta.length) content.push({ text: reszta, fontSize: 10.5, lineHeight: 1.4, margin: [2, 0, 2, 0] });
}

// Sekcja tabelaryczna (harmonogram, cashflow) z nagłówkiem sekcji TRWALE
// związanym z początkiem tabeli. Pierwsza tabela (keepWithHeaderRows) trzyma
// razem: nagłówek sekcji + nagłówek kolumn + pierwszy wiersz danych — pdfmake
// nie może ich rozdzielić, więc nagłówek nie zostaje sam na dole strony. Reszta
// wierszy płynie jako druga tabela z powtarzanym nagłówkiem kolumn.
// body[0] = wiersz nagłówka kolumn; body[1..] = dane (+ podsumowanie).
function pushSekcjaTabela(content, tytul, widths, body, layout) {
  const n = widths.length;
  const naglRow = [{ ...pdfNaglowekKomorka(tytul), colSpan: n }];
  for (let i = 1; i < n; i++) naglRow.push({});
  const colH = body[0];
  const dane = body.slice(1);
  const first = dane.length ? [dane[0]] : [];
  const rest = dane.slice(1);
  // W tabeli-kluczu chowamy górną linię nad paskiem nagłówka sekcji.
  const layKey = { ...layout, hLineWidth: (i, node) => (i === 0 ? 0 : (layout.hLineWidth ? layout.hLineWidth(i, node) : 0.5)) };
  content.push({
    table: { widths, headerRows: 2, keepWithHeaderRows: 1, body: [naglRow, colH, ...first] },
    layout: layKey,
    margin: [0, 16, 0, 0],
  });
  if (rest.length) content.push({ table: { headerRows: 1, widths, body: [colH, ...rest] }, layout });
}

async function pdfHarmonogram(content, form) {
  const { ink, zolty, zoltyBright, zoltyJasny, szary, szary2, linia, czerwony, zielony, stopka } = PDF_KOL;
  if (form.harmonogramObrazy && form.harmonogramObrazy.length > 0) {
    content.push(pdfNaglowekSekcji("Harmonogram budowy"));
    for (const o of form.harmonogramObrazy) {
      // Harmonogram bywa zrzutem ekranu z tekstem — trochę wyższy limit dla czytelności.
      const im = await przygotujObraz(o.dataUrl || o.url, 2000, 0.85);
      if (im) content.push({ image: im.dataUrl, fit: [PDF_SZER, 700], alignment: "center", margin: [0, 0, 0, 10] });
    }
    return;
  }
  const wiersze = (form.harmonogram || []).map((r, idx) => ({ ...r, nr: idx + 1 }))
    .filter((r) => { const ef = efektywnyWiersz(r); return ef.start || ef.koniec || ef.rzecz || ef.proc !== ""; });
  if (wiersze.length === 0) return;

  // Kolumna „Progn./rzecz." (kluczowa data) wyróżniona: amber-band + pogrubienie.
  // Daty umowne (Start/Koniec) przygaszone na szaro, żeby się cofnęły — inaczej
  // trzy identyczne kolumny dat zlewały się w oczach.
  const th = (t, al, col) => ({ text: String(t).toUpperCase(), font: "Mono", fontSize: 7, color: col || "#FFFFFF", fillColor: ink, alignment: al || "left", margin: [3, 7, 3, 7], border: [false, false, false, false] });
  const dot = { text: "●", font: "Mono", color: zolty, fontSize: 5.5 };
  const umowa = (t) => ({ text: t, font: "Mono", fontSize: 7, color: szary2, alignment: "center", margin: [3, 7, 3, 7] });
  const rzeczCell = (t, main) => ({ text: t, font: "Mono", fontSize: 7.5, bold: true, color: main ? ink : "#6B6552", alignment: "center", fillColor: zoltyJasny, margin: [3, 7, 3, 7] });

  const body = [[ th("#", "left"), th("Zadanie", "left"), th("Start", "center"), th("Koniec um.", "center"), th("Progn./rzecz.", "center", zoltyBright), th("%", "right"), th("Opóźn.", "right") ]];
  for (const r of wiersze) {
    const ef = efektywnyWiersz(r);
    const op = obliczOpoznienie(ef, form.dataOpracowania);
    const pctN = parseInt(ef.proc, 10);
    const pod = maPodpozycje(r) ? r.pod.filter((p) => p && (p.zadanie || p.start || p.koniec || p.rzecz || p.proc)) : [];
    body.push([
      { text: String(r.nr), font: "Mono", fontSize: 7.5, color: ink, margin: [3, 7, 3, 7] },
      { text: [dot, { text: "  " + (r.zadanie || "—"), bold: true, color: ink, font: "Roboto" }], fontSize: 8.5, margin: [3, 6, 3, 6] },
      umowa(fmtPL(ef.start) || "—"), umowa(fmtPL(ef.koniec) || "—"), rzeczCell(fmtPL(ef.rzecz) || "—", true),
      { text: ef.proc !== "" ? `${ef.proc}%` : "—", font: "Mono", fontSize: 7, bold: true, color: (ef.proc !== "" && pctN >= 100) ? zielony : ink, alignment: "right", margin: [3, 7, 3, 7] },
      { text: op || "—", font: "Mono", fontSize: 7, bold: !!op, color: op ? czerwony : zielony, alignment: "right", margin: [3, 7, 3, 7] },
    ]);
    for (let j = 0; j < pod.length; j++) {
      const p = pod[j]; const opP = obliczOpoznienie(p, form.dataOpracowania); const ppN = parseInt(p.proc, 10);
      body.push([
        { text: `${r.nr}.${j + 1}`, font: "Mono", fontSize: 6.5, color: szary2, margin: [3, 7, 3, 7] },
        { text: p.zadanie || "—", fontSize: 7.5, color: szary, margin: [14, 6, 3, 6] },
        umowa(fmtPL(p.start) || "—"), umowa(fmtPL(p.koniec) || "—"), rzeczCell(fmtPL(p.rzecz) || "—", false),
        { text: (p.proc !== "" && p.proc != null) ? `${p.proc}%` : "—", font: "Mono", fontSize: 7, color: (p.proc !== "" && ppN >= 100) ? zielony : szary, alignment: "right", margin: [3, 7, 3, 7] },
        { text: opP || "—", font: "Mono", fontSize: 7, bold: !!opP, color: opP ? czerwony : zielony, alignment: "right", margin: [3, 7, 3, 7] },
      ]);
    }
  }
  const konce = [], starty = [];
  for (const w of (form.harmonogram || [])) { const ef = efektywnyWiersz(w); if (ef.start) starty.push(ef.start); const kon = ef.rzecz || ef.koniec; if (kon) konce.push(kon); }
  const dataMin = starty.sort()[0] || ""; const dataMax = konce.sort()[konce.length - 1] || "";
  const opoz = opoznienieInwestycji(form.harmonogram, form.dataOpracowania);
  const maKwoty = harmonogramMaKwoty(form.harmonogram); const sumaKwot = sumaWartosciUmowy(form.harmonogram);
  const sf = (t, o = {}) => ({ text: t, font: o.font || "Mono", fontSize: o.fs || 7.5, bold: o.bold !== false, fillColor: stopka, alignment: o.al || "center", color: o.color, margin: [3, 8, 3, 8] });
  body.push([
    sf("Σ", { fs: 8 }),
    sf(`PODSUMOWANIE INWESTYCJI${maKwoty ? ` · ${Math.round(sumaKwot).toLocaleString("pl-PL")} zł` : ""}`, { font: "Roboto", fs: 8.5, al: "left" }),
    sf(fmtPL(dataMin) || "—", { bold: false, fs: 7 }),
    { ...sf(fmtPL(dataMax) || "—", { bold: false, fs: 7 }), colSpan: 2 }, {},
    sf((() => { const sp = sredniPostep(form.harmonogram); return sp == null ? "" : `${sp}%`; })()), sf(opoz ? (opoz.dni > 0 ? `${opoz.dni} dni` : "brak") : "—", { color: opoz && opoz.dni > 0 ? czerwony : zielony }),
  ]);
  // Overline sekcji + pojedyncza tabela z headerRows:1 — nagłówek kolumn
  // powtarza się na kolejnych stronach, bez duplikatu-paska w środku tabeli.
  content.push(pdfNaglowekSekcji("Harmonogram budowy"));
  content.push({ table: { headerRows: 1, widths: [24, "*", 52, 52, 56, 28, 46], body }, layout: {
    hLineColor: () => linia, vLineColor: () => linia, hLineWidth: (i) => (i === 1 ? 0 : 0.5), vLineWidth: () => 0,
    paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0,
  }, margin: [0, 2, 0, 0] });
}

function pdfCashflow(content, form) {
  const { ink, zolty, zoltyBright, zoltyJasny, szary2, linia } = PDF_KOL;
  if (!harmonogramMaKwoty(form.harmonogram)) return;
  const m = macierzCashflow(form.harmonogram);
  if (!m.zadania.length || !m.miesiace.length) return;
  const { miesiace, zadania, sumaMies, sumaNaras, sumaCalosc } = m;
  const nM = miesiace.length;
  // Strona cashflow w POZIOMIE (landscape). Kwoty ZAWSZE w pełnych złotych
  // (bez skracania do „tys. zł") — szerokości kolumn liczone z faktycznej
  // długości najdłuższej kwoty (font Mono = stała szerokość znaku), font
  // dobierany tak, by wszystko mieściło się na szerokości strony. Gdy miesięcy
  // jest tyle, że nawet przy minimalnym foncie się nie zmieszczą — oś miesięcy
  // dzielimy na kolejne tabele (Zadanie/Netto/Start/Koniec powtarzane).
  const CW_L = 762;                            // szerokość treści A4 poziomo (842 − 2·40)
  const CH = 0.602;                            // szerokość znaku DejaVu Sans Mono (1233/2048 em)
  const PADX = 3;                              // margines poziomy komórki (z każdej strony)
  const FS_MAX = 9, FS_MIN = 6.5;
  const fixZ = 118;                            // kolumna „Zadanie" (nazwa się zawija)
  const fmtZ = (n) => !n ? "" : Math.round(n).toLocaleString("pl-PL");
  const fmtMY = (iso) => { if (!iso) return "—"; const p = String(iso).split("-"); return p.length >= 2 ? `${p[1]}.${p[0].slice(2)}` : (fmtPL(iso) || "—"); };
  const dl = (n) => fmtZ(n).length;
  let znMies = 2;                              // min. „05"/„26" z nagłówka
  for (const mi of miesiace) {
    znMies = Math.max(znMies, dl(sumaMies[mi.klucz]), dl(sumaNaras[mi.klucz]));
    for (const z of zadania) znMies = Math.max(znMies, dl(z.komorki[mi.klucz]));
  }
  let znNetto = Math.max(5, dl(sumaCalosc));   // „Netto"
  for (const z of zadania) znNetto = Math.max(znNetto, dl(z.kwota));
  const znData = 6;                            // „Koniec" (wartości „05.26" są krótsze)
  // +2 pt zapasu na zaokrąglenia i linie siatki.
  const szer = (zn, f) => Math.ceil(zn * CH * f + 2 * PADX + 2);
  const stale = (f) => fixZ + szer(znNetto, f) + 2 * szer(znData, f);
  const ileMies = (f) => Math.floor((CW_L - stale(f)) / szer(znMies, f));
  let fs = FS_MAX;
  while (fs > FS_MIN && ileMies(fs) < nM) fs -= 0.25;
  const naTabele = Math.max(1, Math.min(nM, ileMies(fs)));
  const nTabel = Math.ceil(nM / naTabele);
  const porcja = Math.ceil(nM / nTabel);       // równy podział miesięcy między tabele
  const wN = szer(znNetto, fs), wD = szer(znData, fs);
  // Wolne miejsce rozdajemy kolumnom miesięcy (do 70 pt), by tabela wypełniała stronę.
  const monthW = Math.max(szer(znMies, fs), Math.min(70, Math.floor((CW_L - stale(fs)) / porcja)));
  const tytulCash = "Harmonogram finansowy — sprzedaż wg harmonogramu robót (zł netto)";
  const th = (t, al, col) => ({ text: t, font: "Mono", fillColor: ink, color: col || "#FFFFFF", fontSize: fs, alignment: al || "right", noWrap: al !== "left", margin: [PADX, 6, PADX, 6], border: [false, false, false, false] });
  const c = (t, o = {}) => ({ text: t, font: "Mono", fontSize: fs, alignment: o.al || "right", noWrap: o.al !== "left", fillColor: o.fill, color: o.color, bold: o.bold, margin: [PADX, 5, PADX, 5] });
  // Nagłówki miesięcy dwuwierszowo („10" nad „24") — mieszczą się w wąskich kolumnach.
  const thM = (mi) => ({ text: String(mi.etykieta).replace(".", "\n"), font: "Mono", fillColor: ink, color: zoltyBright, fontSize: fs, alignment: "center", lineHeight: 0.95, margin: [PADX, 4, PADX, 4], border: [false, false, false, false] });
  // Overline sekcji na osobnej stronie POZIOMEJ (hairline na pełną szerokość landscape).
  content.push({ headlineLevel: 1, stack: overlineStack(tytulCash, null, CW_L), margin: [0, 0, 0, 10], pageBreak: "before", pageOrientation: "landscape" });
  for (let t = 0; t < nTabel; t++) {
    const mies = miesiace.slice(t * porcja, (t + 1) * porcja);
    const body = [[th("Zadanie", "left"), th("Netto", "right", zoltyBright), th("Start", "center", zoltyBright), th("Koniec", "center", zoltyBright), ...mies.map(thM)]];
    for (const z of zadania) {
      body.push([
        c(z.nazwa, { al: "left", color: "#26251F" }), c(fmtZ(z.kwota), { color: "#26251F" }),
        c(fmtMY(z.start), { al: "center", color: szary2 }), c(fmtMY(z.koniec), { al: "center", color: szary2 }),
        ...mies.map((mi) => { const v = z.komorki[mi.klucz]; return c(v ? fmtZ(v) : "–", { fill: v ? zoltyJasny : undefined, color: v ? "#26251F" : szary2 }); }),
      ]);
    }
    body.push([c("RAZEM mies.", { al: "left", bold: true, fill: "#F3F0E8" }), c(fmtZ(sumaCalosc), { bold: true, fill: "#F3F0E8" }), c("", { fill: "#F3F0E8" }), c("", { fill: "#F3F0E8" }), ...mies.map((mi) => c(fmtZ(sumaMies[mi.klucz]), { bold: true, fill: "#F3F0E8" }))]);
    body.push([c("Narastająco", { al: "left", bold: true, fill: zolty, color: ink }), c("", { fill: zolty }), c("", { fill: zolty }), c("", { fill: zolty }), ...mies.map((mi) => c(fmtZ(sumaNaras[mi.klucz]), { bold: true, fill: zolty, color: ink }))]);
    const widths = [fixZ, wN, wD, wD, ...mies.map(() => monthW)];
    content.push({ table: { headerRows: 1, keepWithHeaderRows: 1, dontBreakRows: true, widths, body }, layout: {
      hLineColor: () => linia, vLineColor: () => linia, hLineWidth: (i) => (i === 1 ? 0 : 0.4), vLineWidth: () => 0.3,
      paddingLeft: () => 0, paddingRight: () => 0, paddingTop: () => 0, paddingBottom: () => 0,
    }, margin: [0, t === 0 ? 2 : 16, 0, 0] });
  }
}

// Wysokość obszaru druku A4 po marginesach (~757 pt) i przybliżone wysokości
// nagłówka sekcji oraz wiersza podpisu — używane do pionowego rozmieszczania
// zdjęć na stronie (wyśrodkowanie pojedynczego, wspólna wysokość pary).
const FOTO_USABLE_H = 750;
const FOTO_HEADER_H = 54;
const FOTO_CAPTION_H = 22;

// Podpis pod zdjęciem: mono „FOT. NN" (amber) + opcjonalny opis użytkownika.
function fotoPodpis(nr, opis) {
  const labelText = "FOT. " + String(nr).padStart(2, "0");
  const label = { text: labelText, font: "Mono", fontSize: 8, color: PDF_KOL.zoltyDeep, characterSpacing: 1 };
  // Podpis wyśrodkowany pod zdjęciem (label „FOT. NN" + opcjonalny opis w jednej linii).
  if (!opis) return { ...label, alignment: "center", margin: [0, 4, 0, 6] };
  return {
    text: [
      { text: labelText + "   ", font: "Mono", fontSize: 8, color: PDF_KOL.zoltyDeep, characterSpacing: 1 },
      { text: opis, fontSize: 9.5, bold: true, color: "#26251F" },
    ],
    alignment: "center",
    margin: [0, 4, 0, 6],
  };
}

async function pdfZdjecia(content, form) {
  if (!form.zdjecia || form.zdjecia.length === 0) return;
  // Wczytujemy wszystkie zdjęcia z wymiarami. Orientację bierzemy z RZECZYWISTEJ
  // proporcji obrazu (a = szer./wys.), a NIE z zapisanego flagu `pion` — dzięki temu
  // dwa faktycznie poziome zdjęcia zawsze łączą się 2/str., niezależnie od (bywa
  // błędnego) flagu. Poziome (a ≥ 1) po 2 na stronę; pionowe 1 na stronę.
  const items = [];
  for (const z of form.zdjecia) {
    const im = await przygotujObraz(z.dataUrl || z.url);
    if (im) items.push({ z, im, a: im.w / im.h });
  }
  if (items.length === 0) return;
  const strony = []; let bufor = [];
  for (const it of items) {
    const poziome = it.a >= 1;
    if (!poziome) { if (bufor.length) { strony.push(bufor); bufor = []; } strony.push([it]); }
    else { bufor.push(it); if (bufor.length === 2) { strony.push(bufor); bufor = []; } }
  }
  if (bufor.length) strony.push(bufor);

  let pierwszaGrupa = true;
  let fotoNr = 0;
  for (const zdj of strony) {
    if (zdj.length === 0) continue;

    const naglowekTu = pierwszaGrupa;
    const podpisy = zdj.length; // każde zdjęcie ma teraz podpis „FOT. NN"
    const dostepna = FOTO_USABLE_H - (naglowekTu ? FOTO_HEADER_H : 0) - podpisy * FOTO_CAPTION_H;

    const elems = [];
    if (zdj.length >= 2) {
      // Dwa poziome zdjęcia na stronie — WSPÓLNA SZEROKOŚĆ, wyśrodkowane.
      // Ta sama szerokość = wyrównane krawędzie i jednakowy „rozmiar" na oko
      // (dla zdjęć o zbliżonych proporcjach wychodzą wręcz identyczne).
      // Szerokość dobrana tak, by suma wysokości (Σ szer/proporcja) zmieściła
      // się w dostępnej przestrzeni; nigdy nie przekracza szerokości strony.
      const sumaOdwrProp = zdj.reduce((s, x) => s + 1 / x.a, 0);
      const W = Math.max(120, Math.min(PDF_SZER, Math.floor((dostepna - 24) / sumaOdwrProp)));
      zdj.forEach((x, i) => {
        elems.push({ image: x.im.dataUrl, width: W, alignment: "center", margin: [0, i === 0 ? 6 : 10, 0, 2] });
        elems.push(fotoPodpis(++fotoNr, x.z.opis));
      });
    } else {
      // Pojedyncze zdjęcie — wyśrodkowane w pionie na stronie.
      const x = zdj[0];
      const maxH = Math.min(dostepna, 640);
      const skala = Math.min(PDF_SZER / x.im.w, maxH / x.im.h);
      const renderH = x.im.h * skala;
      const wolne = Math.max(0, dostepna - renderH - (x.z.opis ? FOTO_CAPTION_H : 0));
      const gora = Math.min(Math.floor(wolne / 2), 240); // wyśrodkowanie, z limitem bezpieczeństwa
      elems.push({ image: x.im.dataUrl, fit: [PDF_SZER, Math.floor(maxH)], alignment: "center", margin: [0, 6 + gora, 0, 2] });
      elems.push(fotoPodpis(++fotoNr, x.z.opis));
    }

    if (naglowekTu) {
      const nag = pdfNaglowekSekcji("Dokumentacja fotograficzna");
      nag.pageBreak = "before";
      nag.pageOrientation = "portrait"; // powrót do pionu po poziomym cashflow
      content.push(nag);
      pierwszaGrupa = false;
    } else {
      elems[0].pageBreak = "before";
    }
    content.push(...elems);
  }
}

// Buduje definicję dokumentu pdfmake z formularza raportu (bez pobierania).
async function budujDocDefinition(form) {
  const { ink, ink2, zolty, zoltyBright, zoltyDeep, szary, szary2, czerwony, zielony } = PDF_KOL;
  const content = [];

  // ——— OKŁADKA (wariant „magazynowy": grafika inwestycji pełnoklatkowa u góry,
  //     pod nią wielki numer, projekt i tytuł; kluczowe daty przypięte do dołu) ———
  const PW = 595.28, PH = 841.89;
  // Grafika inwestycji → pełna szerokość strony; wysokość z proporcji (maks 58% strony).
  // Trzymana w domknięciu — rysowana w `background` (bleeduje do krawędzi).
  let coverImg = null, coverH = 0;
  if (form.grafikaInwestycji && (form.grafikaInwestycji.dataUrl || form.grafikaInwestycji.url)) {
    // Okładka to bohater strony (jeden plik powielany we wszystkich raportach) —
    // trzymamy ją w wyższej rozdzielczości/jakości niż zwykłe zdjęcia.
    const g = await przygotujObraz(form.grafikaInwestycji.dataUrl || form.grafikaInwestycji.url, 2600, 0.9);
    if (g && g.w && g.h) { coverImg = await komponujOkladke(g.dataUrl); coverH = Math.min(PH * 0.58, PW * g.h / g.w); }
  }

  // Treść okładki (flow) zaczyna się tuż pod grafiką (margines uwzględnia margines strony 40).
  const coverGora = coverImg ? Math.max(18, coverH - 40 + 8) : 62;
  content.push({ text: [{ text: "/ ", color: zolty }, { text: `OKRES ${fmtPL(form.okresOd) || "…"} — ${fmtPL(form.okresDo) || "…"}`, color: zoltyDeep }], font: "Mono", fontSize: 9, characterSpacing: 1.2, margin: [0, coverGora, 0, 0] });
  content.push({ text: [{ text: "/", color: zolty }, { text: String(form.numer).padStart(3, "0"), color: "#FFFFFF" }], font: "RobotoBlack", fontSize: 96, lineHeight: 0.85, margin: [-3, 4, 0, 0] });
  content.push({ text: form.projekt || "", color: "#FFFFFF", font: "RobotoBlack", fontSize: 34, margin: [0, 2, 0, 0] });
  if (form.adres) content.push({ text: String(form.adres).toUpperCase(), color: szary2, font: "Mono", fontSize: 8.5, characterSpacing: 1, margin: [0, 9, 0, 0] });
  if (form.tytulZadania) content.push({ text: `„${form.tytulZadania}”`, color: "#B9B4AA", italics: true, fontSize: 9.5, lineHeight: 1.4, margin: [0, 12, 70, 0] });

  // Kluczowe daty (linia + 3 kolumny) i stopka (opracował / data) są przypięte do
  // DOŁU strony tytułowej i rysowane w callbacku `background` strony 1 — dzięki temu
  // NIGDY nie przeskakują na kolejną stronę (absolutePosition w treści potrafił je
  // zepchnąć na str. 2 przy dłuższym tytule/adresie).

  // Strona tytułowa kończy się na kluczowych datach — reszta od nowej strony
  const nagInfo = pdfNaglowekSekcji("Informacje ogólne");
  nagInfo.pageBreak = "before";
  content.push(nagInfo);
  content.push(htmlBlok(form.infoOgolne));
  if (maTresc(form.opoznienia)) {
    content.push({ table: { widths: [3, "*"], body: [[
      { text: "", fillColor: zolty, border: [false, false, false, false] },
      { stack: [
        { text: "⚠ OPÓŹNIENIA I DZIAŁANIA NAPRAWCZE", font: "Mono", fontSize: 8.5, characterSpacing: 1, color: zoltyDeep, margin: [0, 0, 0, 5] },
        htmlBlok(form.opoznienia),
      ], fillColor: "#FFF8EC", margin: [12, 10, 12, 10], border: [false, false, false, false] },
    ]] }, layout: "noBorders", margin: [0, 12, 0, 0] });
  }
  pdfSekcjaTekst(content, "Wykonawcy prac", form.wykonawcy);
  pdfSekcjaTekst(content, "Przetargi", form.przetargi);
  pdfSekcjaTekst(content, "Sprawy ogólne budowy", form.sprawyBudowy);
  pdfSekcjaTekst(content, "Sprawy dotyczące Inwestora", form.sprawyInwestora);
  pdfSekcjaTekst(content, "Teren placu budowy", form.placBudowy);

  // Podsumowanie = werdykt raportu. Wyróżnione, ale gustownie: miękki kafelek w tonie
  // statusu + cienki pasek w kolorze (czerwony = zagrożenie, zielony = niezagrożony),
  // tekst 11.5 pt bold (nie ciężkie RobotoBlack 14 pt).
  const stPods = statusZRaportu({ harmonogram: form.harmonogram, data_opracowania: form.dataOpracowania, podsumowanie: form.podsumowanie });
  const zagrPods = stPods.kod === "zagrozenie";
  content.push(pdfNaglowekSekcji("Podsumowanie"));
  content.push({ table: { widths: [3, "*"], body: [[
    { text: "", fillColor: zagrPods ? czerwony : zielony, border: [false, false, false, false] },
    { text: form.podsumowanie || "—", fontSize: 11.5, bold: true, lineHeight: 1.4, color: ink, fillColor: zagrPods ? "#FBECEA" : "#E9F4EC", margin: [13, 11, 14, 11], border: [false, false, false, false] },
  ]] }, layout: "noBorders", margin: [0, 4, 0, 0] });

  await pdfHarmonogram(content, form);
  pdfCashflow(content, form);
  await pdfZdjecia(content, form);

  const marginesGora = 40;
  // Min. wolne miejsce POD początkiem nagłówka (belka ~28 pt + kilka wierszy),
  // by nagłówek nie został sam/ucięty na dole strony.
  const MIN_MIEJSCE_NAGL = 80;
  return {
    pageSize: "A4",
    pageMargins: [40, marginesGora, 40, 40],
    defaultStyle: { font: "Roboto", fontSize: 10, color: ink, lineHeight: 1.25 },
    // Strona 1 (okładka „magazynowa"): ciepła czerń + grafika inwestycji
    // pełnoklatkowa u góry, z gradientami (górny — pod pasek, dolny — wtopienie w czerń).
    background: (page) => {
      if (page !== 1) return null;
      const bg = [{ canvas: [{ type: "rect", x: 0, y: 0, w: PW, h: PH, color: ink }] }];
      if (coverImg) {
        // Grafika ma już wpieczone gładkie gradienty (komponujOkladke) — bez pasków.
        bg.push({ image: coverImg, width: PW, absolutePosition: { x: 0, y: 0 } });
      }
      // Pasek górny nad grafiką: overline + plakietka numeru.
      bg.push({ text: [{ text: "/ ", color: zoltyBright }, { text: "RAPORT Z BUDOWY · ABYARD", color: "#FFFFFF" }], font: "Mono", fontSize: 9, characterSpacing: 1.4, absolutePosition: { x: 40, y: 41 } });
      bg.push({ table: { body: [[{ text: `NR ${String(form.numer).padStart(3, "0")}`, font: "Mono", fontSize: 9, bold: true, color: "#161512", fillColor: zolty, margin: [9, 4, 9, 4], border: [false, false, false, false] }]] }, layout: "noBorders", absolutePosition: { x: 497, y: 34 } });
      // Dół okładki: złota hairline + kluczowe daty (3 kolumny) + stopka (opracował / data).
      // W tle strony 1 — zawsze na stronie tytułowej, bez ryzyka przeskoku na str. 2.
      bg.push({ canvas: [{ type: "line", x1: 0, y1: 0, x2: PW - 80, y2: 0, lineWidth: 1, lineColor: "#3A3A36" }], absolutePosition: { x: 40, y: 724 } });
      [["Rozpoczęcie", fmtPL(form.rozpoczecie) || "—"],
       ["Zakończenie robót", fmtPL(form.zakonczenieRobot) || "—"],
       ["Pozwolenie na użytkowanie", form.pnuNieDotyczy ? "Nie dotyczy" : (fmtPL(form.pnu) || "—")]
      ].forEach(([l, v], i) => {
        bg.push({ stack: [
          { text: String(l).toUpperCase(), font: "Mono", fontSize: 7.5, characterSpacing: 0.8, color: szary2 },
          { text: v, font: "RobotoBlack", fontSize: 14, color: "#FFFFFF", margin: [0, 6, 0, 0] },
        ], width: 170, absolutePosition: { x: 40 + i * 172, y: 740 } });
      });
      bg.push({ text: `OPRACOWAŁ · ${(form.opracowal || "—").toUpperCase()}`, font: "Mono", fontSize: 8, characterSpacing: 0.6, color: szary2, absolutePosition: { x: 40, y: 802 } });
      // Data: alignment:"right" + absolutePosition kotwiczyło ją do KRAWĘDZI strony
      // (pdfmake ignoruje width przy absolutePosition) — wystawała poza hairline.
      // Font Mono (DejaVuSansMono) jest równoszerokowy, więc liczymy x tak, by prawa
      // krawędź trafiła dokładnie w koniec hairline (PW-40), równo z 3. kolumną dat.
      const dataTxt = `DATA · ${fmtPL(form.dataOpracowania) || "—"}`;
      const monoZnak = 8 * (1233 / 2048) + 0.6; // szer. znaku DejaVuSansMono @8pt + characterSpacing
      const dataSzer = dataTxt.length * monoZnak - 0.6; // bez odstępu za ostatnim znakiem
      bg.push({ text: dataTxt, font: "Mono", fontSize: 8, characterSpacing: 0.6, color: szary2, absolutePosition: { x: Math.round((PW - 40) - dataSzer), y: 802 } });
      return bg;
    },
    content,
    // Nagłówek sekcji (headlineLevel:1) nie może zostać sam na dole strony ani
    // rozłamać się (samo tło belki na jednej stronie, tekst na drugiej).
    // Warunek foll.length===0 zawodzi w pdfmake 0.2.10 (kolejny węzeł bywa liczony
    // jako „na stronie", choć przechodzi dalej), więc wykrywamy sierotę po
    // pozycji: ile miejsca zostaje pod początkiem nagłówka do dołu obszaru druku.
    // Jeśli za mało — pageBreakBefore przenosi nagłówek na następną stronę, do
    // jego treści. Odpowiednik CSS break-after: avoid z podglądu.
    pageBreakBefore: (cur) => {
      if (cur.headlineLevel !== 1 || !cur.startPosition) return false;
      const pozostaje = (marginesGora + cur.startPosition.pageInnerHeight) - cur.startPosition.top;
      return pozostaje < MIN_MIEJSCE_NAGL;
    },
    footer: (cur, total) => cur === 1 ? null : ({ text: `${cur} / ${total}`, alignment: "center", font: "Mono", fontSize: 7.5, color: szary2, margin: [0, 8, 0, 0] }),
  };
}

// Leniwe wczytanie biblioteki pdfmake z osobnego pliku dist/pdfmake-lib.js.
// Ładowane dopiero przy pierwszym eksporcie — nie obciąża startu aplikacji.
// Zwraca instancję pdfMake (z podpiętym vfs fontów) spod window.__pdfmakeLib.
let _pdfmakePromise = null;
function zaladujPdfmake() {
  if (typeof window !== "undefined" && window.__pdfmakeLib) return Promise.resolve(window.__pdfmakeLib);
  if (_pdfmakePromise) return _pdfmakePromise;
  _pdfmakePromise = new Promise((res, rej) => {
    const s = document.createElement("script");
    s.src = "pdfmake-lib.js"; // serwowany z katalogu dist/ obok index.html
    s.async = true;
    s.onload = () => window.__pdfmakeLib ? res(window.__pdfmakeLib) : rej(new Error("pdfmake-lib.js wczytany, ale biblioteka niedostępna"));
    s.onerror = () => { _pdfmakePromise = null; rej(new Error("Nie udało się wczytać modułu PDF (pdfmake-lib.js)")); };
    document.head.appendChild(s);
  });
  return _pdfmakePromise;
}

// Buduje i pobiera plik PDF raportu. form: stan formularza (jak w PodgladPDF).
async function pobierzPDF(form, nazwaPliku) {
  const [dd, pdfMake] = await Promise.all([budujDocDefinition(form), zaladujPdfmake()]);
  pdfMake.createPdf(dd).download(`${nazwaPliku}.pdf`);
}

function PodgladPDF({ form, onBack, nazwaPliku, raportId, publiczny, jestAdmin }) {
  const [pokazLinki, setPokazLinki] = useState(false);
  const [pobieranie, setPobieranie] = useState(false);
  async function pobierzPlikPDF() {
    if (pobieranie) return;
    setPobieranie(true);
    try {
      await pobierzPDF(form, nazwaPliku);
    } catch (e) {
      console.error(e);
      alert("Nie udało się wygenerować pliku PDF: " + (e?.message || e) + "\n\nSprawdź połączenie i spróbuj ponownie.");
    } finally {
      setPobieranie(false);
    }
  }
  return (
    <div style={{ background: "#2A2926", minHeight: "100vh", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <style>{printCSS}</style>
      <div className="noprint" style={{ position: "sticky", top: 0, background: C.czarny, padding: "12px 24px", display: "flex", justifyContent: "space-between", alignItems: "center", zIndex: 10, flexWrap: "wrap", gap: 10 }}>
        <span style={{ color: C.bialy, fontSize: 14 }}>Podgląd raportu — <strong>{nazwaPliku}.pdf</strong></span>
        <div style={{ display: "flex", gap: 10, alignItems: "center" }}>
          {onBack && <button style={btnGhostDark} onClick={onBack}>← Wróć do edycji</button>}
          {!publiczny && (raportId ? (
            <button style={btnGhostDark} onClick={() => setPokazLinki((v) => !v)}>
              {pokazLinki ? "Zamknij linki" : "🔗 Linki do raportu"}
            </button>
          ) : (
            <button style={{ ...btnGhostDark, opacity: 0.45, cursor: "not-allowed" }} disabled
              title="Najpierw zapisz raport w bazie — link musi wskazywać zapisany raport">
              🔗 Linki do raportu
            </button>
          ))}
          <button style={{ ...btnPrimary, opacity: pobieranie ? 0.6 : 1, cursor: pobieranie ? "wait" : "pointer" }} disabled={pobieranie}
            onClick={pobierzPlikPDF} title="Pobierz gotowy plik PDF raportu">
            {pobieranie ? "Generowanie…" : "⬇ Pobierz PDF"}
          </button>
        </div>
      </div>

      {pokazLinki && raportId && !publiczny && <PanelLinkow raportId={raportId} jestAdmin={jestAdmin} />}

      <div className="pdf-page" style={{ background: CR.card, maxWidth: 794, margin: "20px auto", boxShadow: "0 4px 30px rgba(0,0,0,0.3)", color: CR.ink, fontFamily: "'Roboto', 'Segoe UI', system-ui, sans-serif", overflow: "hidden" }}>
        {/* ——— OKŁADKA — wariant „magazynowy" (jak strona 1 PDF) ——— */}
        <div className="pdf-cover" style={{ background: CR.ink, color: "#fff", padding: 0, position: "relative" }}>
          {/* Grafika inwestycji — pełnoklatkowa u góry, z gradientami (górny pod pasek, dolny wtopienie) */}
          {form.grafikaInwestycji && (
            <div style={{ position: "relative" }}>
              <img className="cover-foto" src={form.grafikaInwestycji.dataUrl} alt="" style={{ display: "block", width: "100%", maxHeight: "150mm", objectFit: "cover" }} />
              <div style={{ position: "absolute", top: 0, left: 0, right: 0, height: 96, background: "linear-gradient(180deg, rgba(15,15,14,0.55) 0%, rgba(15,15,14,0) 100%)" }} />
              <div style={{ position: "absolute", bottom: 0, left: 0, right: 0, height: 110, background: `linear-gradient(180deg, rgba(15,15,14,0) 0%, ${CR.ink} 100%)` }} />
            </div>
          )}
          {/* Pasek górny nad grafiką (lub na czerni, gdy brak grafiki) */}
          <div className="cover-bar" style={{ position: "absolute", top: 0, left: 0, right: 0, display: "flex", justifyContent: "space-between", alignItems: "center", padding: "26px 40px" }}>
            <span style={{ fontFamily: CR.mono, fontSize: 10.5, letterSpacing: "0.16em", textTransform: "uppercase", color: "#fff" }}><span style={{ color: CR.goldBright }}>/ </span>Raport z budowy · Abyard</span>
            <span style={{ fontFamily: CR.mono, fontSize: 10.5, fontWeight: 700, letterSpacing: "0.1em", color: "#161512", background: CR.gold, padding: "4px 10px", borderRadius: 3 }}>NR {String(form.numer).padStart(3, "0")}</span>
          </div>
          {/* Treść okładki */}
          <div className="cover-body" style={{ padding: form.grafikaInwestycji ? "6px 40px 34px" : "88px 40px 34px" }}>
            <div style={{ fontFamily: CR.mono, fontSize: 11, letterSpacing: "0.12em", textTransform: "uppercase", color: CR.goldDeep }}><span style={{ color: CR.gold }}>/ </span>Okres {fmtPL(form.okresOd) || "…"} — {fmtPL(form.okresDo) || "…"}</div>
            <div className="cover-num" style={{ fontWeight: 900, fontSize: 100, lineHeight: 0.85, marginTop: 6, letterSpacing: "-0.03em" }}><span style={{ color: CR.gold }}>/</span>{String(form.numer).padStart(3, "0")}</div>
            <h2 className="cover-proj" style={{ fontWeight: 900, fontSize: 38, margin: "4px 0 0", lineHeight: 1.03, letterSpacing: "-0.02em" }}>{form.projekt}</h2>
            {form.adres && <p style={{ fontFamily: CR.mono, fontSize: 9.5, letterSpacing: "0.08em", textTransform: "uppercase", color: CR.muted, margin: "10px 0 0" }}>{form.adres}</p>}
            {form.tytulZadania && <p style={{ color: "#B9B4AA", fontStyle: "italic", fontSize: 12, margin: "12px 0 0", maxWidth: 620, lineHeight: 1.42 }}>„{form.tytulZadania}”</p>}
            <div style={{ height: 1, background: "rgba(255,255,255,0.14)", margin: "36px 0 0" }} />
            <div className="cover-daty" style={{ display: "grid", gridTemplateColumns: "repeat(3, 1fr)", gap: 16, marginTop: 20 }}>
              {[["Rozpoczęcie", fmtPL(form.rozpoczecie) || "—"], ["Zakończenie robót", fmtPL(form.zakonczenieRobot) || "—"], ["Pozwolenie na użytkowanie", form.pnuNieDotyczy ? "Nie dotyczy" : (fmtPL(form.pnu) || "—")]].map(([l, v], i) => (
                <div key={i}>
                  <div style={{ fontFamily: CR.mono, fontSize: 8.5, letterSpacing: "0.12em", color: CR.muted2, textTransform: "uppercase" }}>{l}</div>
                  <div style={{ fontWeight: 900, fontSize: 16, marginTop: 6 }}>{v}</div>
                </div>
              ))}
            </div>
            <div style={{ display: "flex", justifyContent: "space-between", flexWrap: "wrap", gap: 8, marginTop: 24, fontFamily: CR.mono, fontSize: 9, letterSpacing: "0.06em", textTransform: "uppercase", color: CR.muted }}>
              <span>Opracował · {form.opracowal || "—"}</span>
              <span>Data · {fmtPL(form.dataOpracowania) || "—"}</span>
            </div>
          </div>
        </div>

        {/* Twardy podział strony po okładce (druk) */}
        <div className="lamanie-strony" style={{ breakBefore: "page", pageBreakBefore: "always" }} />

        {/* ——— TREŚĆ (biała) ——— */}
        <div className="pdf-content" style={{ padding: "10px 56px 56px" }}>

        <BlokPDF tytul="Informacje ogólne">
          <Tekst v={form.infoOgolne} />
          {maTresc(form.opoznienia) && (
            <div style={{ marginTop: 14, background: CR.callout, borderLeft: `3px solid ${CR.gold}`, padding: "12px 16px", breakInside: "avoid", pageBreakInside: "avoid" }}>
              <div style={{ fontFamily: CR.mono, fontSize: 10.5, letterSpacing: "0.08em", color: CR.goldDeep, marginBottom: 6 }}>⚠ OPÓŹNIENIA I DZIAŁANIA NAPRAWCZE</div>
              <Tekst v={form.opoznienia} />
            </div>
          )}
        </BlokPDF>

        {maTresc(form.wykonawcy) && <BlokPDF tytul="Wykonawcy prac"><Tekst v={form.wykonawcy} /></BlokPDF>}
        {maTresc(form.przetargi) && <BlokPDF tytul="Przetargi"><Tekst v={form.przetargi} /></BlokPDF>}
        {maTresc(form.sprawyBudowy) && <BlokPDF tytul="Sprawy ogólne budowy"><Tekst v={form.sprawyBudowy} /></BlokPDF>}
        {maTresc(form.sprawyInwestora) && <BlokPDF tytul="Sprawy dotyczące Inwestora"><Tekst v={form.sprawyInwestora} /></BlokPDF>}
        {maTresc(form.placBudowy) && <BlokPDF tytul="Teren placu budowy"><Tekst v={form.placBudowy} /></BlokPDF>}

        <BlokPDF tytul="Podsumowanie">
          {(() => {
            const zagr = statusZRaportu({ harmonogram: form.harmonogram, data_opracowania: form.dataOpracowania, podsumowanie: form.podsumowanie }).kod === "zagrozenie";
            return (
              <div style={{ background: zagr ? "#FBECEA" : "#E9F4EC", borderLeft: `3px solid ${zagr ? CR.danger : CR.ok}`, padding: "13px 16px" }}>
                <div style={{ fontWeight: 700, fontSize: 13.5, lineHeight: 1.45, color: CR.ink }}>{form.podsumowanie}</div>
              </div>
            );
          })()}
        </BlokPDF>

        {(() => {
          const maObrazy = form.harmonogramObrazy && form.harmonogramObrazy.length > 0;
          const wiersze = (form.harmonogram || [])
            .map((r, idx) => ({ ...r, nr: idx + 1 }))
            .filter((r) => {
              const ef = efektywnyWiersz(r);
              return ef.start || ef.koniec || ef.rzecz || ef.proc !== "";
            });
          // Gdy są obrazy harmonogramu — używamy ich ZAMIAST tabeli ZZK.
          if (maObrazy) {
            return (
              <BlokPDF tytul="Harmonogram budowy">
                <div>
                  {form.harmonogramObrazy.map((o, i) => (
                    <img key={i} className="harm-pdf" src={o.dataUrl} alt="" style={{ width: "100%", maxHeight: "230mm", objectFit: "contain", borderRadius: 4, display: "block", marginBottom: 12, breakInside: "avoid", pageBreakInside: "avoid" }} />
                  ))}
                </div>
              </BlokPDF>
            );
          }
          // Brak obrazów — pokazujemy tabelę ZZK, o ile cokolwiek wypełniono.
          if (wiersze.length === 0) return null;
          const hth = (al) => ({ background: CR.ink, color: "#fff", fontFamily: CR.mono, fontSize: 8.5, fontWeight: 400, letterSpacing: "0.04em", textTransform: "uppercase", padding: "9px 6px", textAlign: al, whiteSpace: "nowrap" });
          const htd = { padding: "9px 6px", borderBottom: `1px solid ${CR.line}`, textAlign: "center", fontSize: 10, fontFamily: CR.mono, color: CR.muted2 };
          const htdRz = { ...htd, background: CR.band, fontWeight: 700, color: CR.ink };
          return (
            <BlokPDF tytul="Harmonogram budowy">
              <div className="tabela-scroll-own" style={{ overflowX: "auto" }}>
              <table style={{ width: "100%", borderCollapse: "collapse" }}>
                <thead>
                  <tr>
                    <th style={hth("left")}>#</th>
                    <th style={hth("left")}>Zadanie</th>
                    <th style={hth("center")}>Start</th>
                    <th style={hth("center")}>Koniec um.</th>
                    <th style={{ ...hth("center"), color: CR.goldBright }}>Progn./rzecz.</th>
                    <th style={hth("right")}>%</th>
                    <th style={hth("right")}>Opóźn.</th>
                  </tr>
                </thead>
                <tbody>
                  {wiersze.map((r) => {
                    const ef = efektywnyWiersz(r);
                    const op = obliczOpoznienie(ef, form.dataOpracowania);
                    const pctN = parseInt(ef.proc, 10);
                    const pod = maPodpozycje(r) ? r.pod.filter((p) => p && (p.zadanie || p.start || p.koniec || p.rzecz || p.proc)) : [];
                    return (
                      <React.Fragment key={r.nr}>
                        {/* Pozycja główna (zadanie) — kropka + pogrubienie */}
                        <tr>
                          <td style={{ ...htd, color: CR.ink }}>{r.nr}</td>
                          <td style={{ ...htd, textAlign: "left", fontFamily: "'Roboto', sans-serif", fontWeight: 700, color: CR.ink }}><span style={{ color: CR.gold, marginRight: 7, fontSize: 8 }}>●</span>{r.zadanie}</td>
                          <td style={htd}>{fmtPL(ef.start) || "—"}</td>
                          <td style={htd}>{fmtPL(ef.koniec) || "—"}</td>
                          <td style={htdRz}>{fmtPL(ef.rzecz) || "—"}</td>
                          <td style={{ ...htd, textAlign: "right", fontWeight: 700, color: (ef.proc !== "" && pctN >= 100) ? CR.ok : CR.ink }}>{ef.proc !== "" ? `${ef.proc}%` : "—"}</td>
                          <td style={{ ...htd, textAlign: "right", fontWeight: 700, color: op ? CR.danger : CR.ok }}>{op || "—"}</td>
                        </tr>
                        {/* Podpozycje — cieńsze, wcięte, przygaszone */}
                        {pod.map((p, j) => {
                          const opP = obliczOpoznienie(p, form.dataOpracowania);
                          const ppN = parseInt(p.proc, 10);
                          return (
                            <tr key={`${r.nr}-${j}`}>
                              <td style={{ ...htd, color: CR.muted2, fontSize: 9 }}>{r.nr}.{j + 1}</td>
                              <td style={{ ...htd, textAlign: "left", fontFamily: "'Roboto', sans-serif", paddingLeft: 20, color: CR.muted }}>{p.zadanie || "—"}</td>
                              <td style={htd}>{fmtPL(p.start) || "—"}</td>
                              <td style={htd}>{fmtPL(p.koniec) || "—"}</td>
                              <td style={{ ...htdRz, color: "#6B6552" }}>{fmtPL(p.rzecz) || "—"}</td>
                              <td style={{ ...htd, textAlign: "right", color: (p.proc !== "" && ppN >= 100) ? CR.ok : CR.muted }}>{p.proc !== "" && p.proc != null ? `${p.proc}%` : "—"}</td>
                              <td style={{ ...htd, textAlign: "right", color: opP ? CR.danger : CR.ok }}>{opP || "—"}</td>
                            </tr>
                          );
                        })}
                      </React.Fragment>
                    );
                  })}
                </tbody>
                {(() => {
                  const konce = [], starty = [];
                  for (const w of (form.harmonogram || [])) {
                    const ef = efektywnyWiersz(w);
                    if (ef.start) starty.push(ef.start);
                    const kon = ef.rzecz || ef.koniec;
                    if (kon) konce.push(kon);
                  }
                  const dataMin = starty.sort()[0] || "";
                  const dataMax = konce.sort()[konce.length - 1] || "";
                  const opoz = opoznienieInwestycji(form.harmonogram, form.dataOpracowania);
                  const sumaKwot = sumaWartosciUmowy(form.harmonogram);
                  const maKwoty = harmonogramMaKwoty(form.harmonogram);
                  const st = { padding: "10px 6px", background: CR.foot, fontFamily: CR.mono, fontWeight: 700, fontSize: 10, borderTop: `2px solid ${CR.ink}`, textAlign: "center" };
                  return (
                    <tfoot>
                      <tr>
                        <td style={st}>Σ</td>
                        <td style={{ ...st, textAlign: "left", fontFamily: "'Roboto', sans-serif" }}>PODSUMOWANIE INWESTYCJI{maKwoty ? ` · ${Math.round(sumaKwot).toLocaleString("pl-PL")} zł` : ""}</td>
                        <td style={{ ...st, fontWeight: 400 }}>{fmtPL(dataMin) || "—"}</td>
                        <td style={{ ...st, fontWeight: 400 }} colSpan={2}>{fmtPL(dataMax) || "—"}</td>
                        <td style={st}>{(() => { const sp = sredniPostep(form.harmonogram); return sp == null ? "" : `${sp}%`; })()}</td>
                        <td style={{ ...st, textAlign: "right", color: opoz && opoz.dni > 0 ? CR.danger : CR.ok }}>{opoz ? (opoz.dni > 0 ? `${opoz.dni} dni` : "brak") : "—"}</td>
                      </tr>
                    </tfoot>
                  );
                })()}
              </table>
              </div>
            </BlokPDF>
          );
        })()}

        {/* CASHFLOW — macierz na osobnej stronie PDF (poziomo/landscape) */}
        {harmonogramMaKwoty(form.harmonogram) && (() => {
          const macierz = macierzCashflow(form.harmonogram);
          if (!macierz.zadania.length || !macierz.miesiace.length) return null;
          const { miesiace, zadania, sumaMies, sumaNaras, sumaCalosc } = macierz;
          const nM = miesiace.length;
          // Skalowanie do szerokości pionowej A4 (~182mm po marginesach).
          // Im więcej miesięcy, tym mniejsza czcionka/padding. Kwoty zawsze w pełnych zł
          // (jak w eksporcie PDF — pdfCashflow); szersza tabela przewija się w poziomie.
          const fs = nM > 20 ? 6 : nM > 16 ? 6.5 : nM > 12 ? 7.5 : nM > 8 ? 8.5 : 9.5;
          const pad = nM > 16 ? "4px 2px" : nM > 12 ? "5px 3px" : "6px 5px";
          const fmtZ = (n) => n ? Math.round(n).toLocaleString("pl-PL") : "";
          const fmtMY = (iso) => { if (!iso) return "—"; const p = String(iso).split("-"); return p.length >= 2 ? `${p[1]}.${p[0].slice(2)}` : (fmtPL(iso) || "—"); };
          const thO = { padding: pad, fontFamily: CR.mono, fontSize: fs, whiteSpace: "nowrap", background: CR.ink, color: "#fff" };
          const thM = { padding: pad, fontFamily: CR.mono, fontSize: fs, whiteSpace: "nowrap", background: CR.ink, color: CR.goldBright, textAlign: "center", lineHeight: 1.05 };
          const td = { padding: pad, borderBottom: `1px solid ${CR.line}`, borderRight: `1px solid ${CR.line}`, fontFamily: CR.mono, fontSize: fs, whiteSpace: "nowrap" };
          const tdZ = { ...td, whiteSpace: "normal", minWidth: 120, maxWidth: 170 };
          return (
            <div className="strona-cashflow">
            <BlokPDF tytul="Harmonogram finansowy — sprzedaż wg harmonogramu robót (zł netto)">
              <div style={{ overflowX: "auto", maxWidth: "100%" }}>
              <table style={{ borderCollapse: "collapse", width: "auto" }}>
                <thead>
                  <tr>
                    <th style={{ ...thO, textAlign: "left" }}>Zadanie</th>
                    <th style={{ ...thO, textAlign: "right", color: CR.goldBright }}>Netto</th>
                    <th style={{ ...thO, textAlign: "center", color: CR.goldBright }}>Start</th>
                    <th style={{ ...thO, textAlign: "center", color: CR.goldBright }}>Koniec</th>
                    {miesiace.map((m) => { const [mm, yy] = String(m.etykieta).split("."); return <th key={m.klucz} style={thM}>{mm}<br />{yy}</th>; })}
                  </tr>
                </thead>
                <tbody>
                  {zadania.map((z, i) => (
                    <tr key={i}>
                      <td style={{ ...tdZ, textAlign: "left", color: "#26251F" }}>{z.nazwa}</td>
                      <td style={{ ...td, textAlign: "right", color: "#26251F" }}>{fmtZ(z.kwota)}</td>
                      <td style={{ ...td, textAlign: "center", color: CR.muted2 }}>{fmtMY(z.start)}</td>
                      <td style={{ ...td, textAlign: "center", color: CR.muted2 }}>{fmtMY(z.koniec)}</td>
                      {miesiace.map((m) => {
                        const v = z.komorki[m.klucz];
                        return <td key={m.klucz} style={{ ...td, textAlign: "right", background: v ? CR.band : "transparent", color: v ? "#26251F" : CR.muted2 }}>{v ? fmtZ(v) : "–"}</td>;
                      })}
                    </tr>
                  ))}
                </tbody>
                <tfoot>
                  <tr>
                    <td style={{ ...td, textAlign: "left", fontWeight: 800, background: "#F3F0E8" }}>RAZEM mies.</td>
                    <td style={{ ...td, textAlign: "right", fontWeight: 800, background: "#F3F0E8" }}>{fmtZ(sumaCalosc)}</td>
                    <td colSpan={2} style={{ ...td, background: "#F3F0E8" }}></td>
                    {miesiace.map((m) => <td key={m.klucz} style={{ ...td, textAlign: "right", fontWeight: 700, background: "#F3F0E8" }}>{fmtZ(sumaMies[m.klucz])}</td>)}
                  </tr>
                  <tr>
                    <td style={{ ...td, textAlign: "left", fontWeight: 800, background: CR.gold, color: CR.ink }}>Narastająco</td>
                    <td colSpan={3} style={{ ...td, background: CR.gold }}></td>
                    {miesiace.map((m) => <td key={m.klucz} style={{ ...td, textAlign: "right", fontWeight: 700, background: CR.gold, color: CR.ink }}>{fmtZ(sumaNaras[m.klucz])}</td>)}
                  </tr>
                </tfoot>
              </table>
              </div>
            </BlokPDF>
            </div>
          );
        })()}

        {form.zdjecia.length > 0 && (() => {
          // Grupujemy zdjęcia w "strony fotograficzne":
          //  - pionowe (lub bez orientacji): 1 na stronę
          //  - poziome: 2 na stronę
          // Każda strona wypełnia wysokość druku; zdjęcia skalują się równo (bez cięcia, bez pustek).
          const strony = [];
          let bufor = [];
          for (const z of form.zdjecia) {
            const poziome = z.pion === false;
            if (!poziome) {
              if (bufor.length) { strony.push(bufor); bufor = []; }
              strony.push([z]);
            } else {
              bufor.push(z);
              if (bufor.length === 2) { strony.push(bufor); bufor = []; }
            }
          }
          if (bufor.length) strony.push(bufor);

          let fotoNr = 0;
          const naglowek = <div style={{ marginBottom: 4, width: "100%" }}><Overline tytul="Dokumentacja fotograficzna" /></div>;

          // Strona fotograficzna: kontener flex w pionie wypełniający wysokość druku.
          // pierwszaZNaglowkiem = trochę niższy, bo dzieli miejsce z nagłówkiem sekcji.
          const stronaFoto = (zdj, key, zNaglowkiem) => (
            <div key={key} className={`foto-strona foto-n${zdj.length}${zNaglowkiem ? "" : " foto-strona-break"}`}
              style={{ display: "flex", flexDirection: "column", gap: 12, justifyContent: "center", alignItems: "center", height: 900, marginBottom: 8 }}>
              {zNaglowkiem && naglowek}
              {zdj.map((z, k) => {
                const nr = ++fotoNr;
                return (
                <figure key={k} className="foto-fig" style={{ margin: 0, flex: "1 1 0", minHeight: 0, width: "100%", display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center" }}>
                  {/* Obraz w osobnym elastycznym kontenerze (flex:1, minHeight:0), by podpis
                      (flexShrink:0) ZAWSZE dostał swoją wysokość. Wcześniej img z maxHeight:100%
                      zajmował całą połowę strony i podpis GÓRNEGO zdjęcia (przy dwóch na stronie)
                      był wypychany poza kadr i przycinany. */}
                  <div style={{ flex: "1 1 0", minHeight: 0, width: "100%", display: "flex", alignItems: "center", justifyContent: "center" }}>
                    <img src={z.dataUrl} alt="" style={{ maxWidth: "100%", maxHeight: "100%", width: "auto", height: "auto", objectFit: "contain", borderRadius: 4, display: "block" }} />
                  </div>
                  <figcaption style={{ marginTop: 6, textAlign: "center", flexShrink: 0, alignSelf: "center" }}>
                    <span style={{ fontFamily: CR.mono, fontSize: 9.5, color: CR.goldDeep, letterSpacing: "0.08em" }}>FOT. {String(nr).padStart(2, "0")}</span>
                    {z.opis && <span style={{ fontWeight: 700, color: "#26251F", marginLeft: 8, fontSize: 12.5 }}>{z.opis}</span>}
                  </figcaption>
                </figure>
                );
              })}
            </div>
          );

          return (
            <div style={{ marginTop: 20 }} className="foto-sekcja">
              {strony.map((zdj, idx) => stronaFoto(zdj, `s${idx}`, idx === 0))}
            </div>
          );
        })()}
        </div>{/* /pdf-content */}
      </div>
    </div>
  );
}

/* ---------- Komponenty pomocnicze ---------------------------------------- */
function Sekcja({ tytul, children }) {
  return (
    <section style={card}>
      <div style={{ display: "flex", alignItems: "flex-end", gap: 12, marginBottom: 16 }}>
        <div className="sekcja-tytul" style={{ fontFamily: C.mono, fontSize: 12, letterSpacing: "0.13em", textTransform: "uppercase", color: C.zoltyDeep, whiteSpace: "nowrap" }}>
          <span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>{tytul}
        </div>
        <div style={{ flex: 1, height: 1, background: C.linia, marginBottom: 4 }} />
      </div>
      {children}
    </section>
  );
}
function Pole({ label, children }) {
  return (<div style={{ marginBottom: 12 }}><label style={lbl}>{label}</label>{children}</div>);
}
function BlokPDF({ tytul, idx, children }) {
  return (
    <div className="blokpdf" style={{ marginTop: 26 }}>
      <Overline tytul={tytul} idx={idx} />
      <div style={{ padding: "2px 0" }}>{children}</div>
    </div>
  );
}
function Tekst({ v }) {
  // v może być HTML (z edytora rich-text) — renderujemy bezpiecznie jako sformatowany
  return <div style={{ whiteSpace: "pre-wrap", fontSize: 12.5, lineHeight: 1.55 }} dangerouslySetInnerHTML={{ __html: v || "—" }} />;
}

/* Edytor rich-text: zaznacz fragment i kliknij B / I / U aby sformatować */
function RichEdytor({ value, onChange, placeholder, minHeight = 84, poleAI }) {
  const ref = useRef(null);
  const [pusty, setPusty] = useState(!value);
  const [ai, setAi] = useState(null); // redakcja stylu: {trwa} | {przed, po, zmiany} | {blad}

  useEffect(() => {
    if (ref.current && ref.current.innerHTML !== (value || "")) {
      ref.current.innerHTML = value || "";
      setPusty(!value);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [value]);

  function format(komenda) {
    document.execCommand(komenda, false, null);
    ref.current?.focus();
    handleInput();
  }
  function handleInput() {
    const html = ref.current?.innerHTML || "";
    setPusty(!ref.current?.innerText.trim());
    onChange(html);
  }

  // Wklejanie: bierzemy CZYSTY tekst (bez obcego HTML), a złamania linii
  // zamieniamy na jednolite <br>, by odstępy między wierszami były równe.
  function handlePaste(e) {
    e.preventDefault();
    const tekst = (e.clipboardData || window.clipboardData).getData("text/plain");
    if (!tekst) return;
    // normalizujemy końce linii i zamieniamy na <br>; puste linie też = pojedynczy <br>
    const html = tekst
      .replace(/\r\n?/g, "\n")
      .split("\n")
      .map((linia) => linia.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;") || "")
      .join("<br>");
    document.execCommand("insertHTML", false, html);
    handleInput();
  }

  // Enter wstawia pojedyncze <br> (zamiast nowego bloku <div>/<p>),
  // dzięki czemu każdy nowy wiersz ma taki sam, równy odstęp.
  function handleKeyDown(e) {
    if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      document.execCommand("insertLineBreak");
      handleInput();
    }
  }

  // Redakcja stylu przez asystenta AI: propozycja w oknie, PM decyduje, czy ją przyjąć.
  async function poprawStyl() {
    const przed = oczyscHtmlAI(ref.current?.innerHTML || value || "");
    if (!htmlNaTekstAI(przed)) return;
    setAi({ trwa: true });
    try {
      const w = await poprawStylAI(poleAI, przed);
      setAi({ przed, po: oczyscHtmlAI(w.html), zmiany: w.zmiany });
    } catch (e) {
      console.error(e);
      setAi({ blad: e.message || "Nie udało się zredagować tekstu." });
    }
  }
  function zastosujStyl() {
    onChange(ai.po);
    setAi(null);
  }

  const btn = (etykieta, komenda, tytul, styl) => (
    <button type="button" onMouseDown={(e) => { e.preventDefault(); format(komenda); }}
      style={{ width: 30, height: 26, border: `1px solid ${C.linia}`, borderRadius: 4, background: C.bialy, cursor: "pointer", fontSize: 14, ...styl }}
      title={tytul}>{etykieta}</button>
  );

  return (
    <div style={{ border: `1px solid #C9C2B2`, borderRadius: 5, background: "#FCFBF8", overflow: "hidden" }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4, padding: "5px 6px", borderBottom: `1px solid ${C.linia}`, background: "#F3F0E8" }}>
        {btn("B", "bold", "Pogrub zaznaczony tekst (np. nowe informacje w tym raporcie)", { fontWeight: 800 })}
        {btn("I", "italic", "Pochyl zaznaczony tekst (kursywa)", { fontStyle: "italic", fontFamily: "Georgia, serif" })}
        {btn("U", "underline", "Podkreśl zaznaczony tekst", { textDecoration: "underline" })}
        <span style={{ fontSize: 11, color: C.szary, alignSelf: "center", marginLeft: 4 }}>zaznacz fragment i kliknij B / I / U</span>
        {poleAI && (
          <button type="button" onClick={poprawStyl} disabled={pusty || ai?.trwa}
            title="Asystent AI poprawi język i styl tego pola (bez zmiany faktów). Zobaczysz propozycję przed zastosowaniem."
            style={{ marginLeft: "auto", height: 26, padding: "0 10px", border: `1px solid ${C.zoltyDeep}`, borderRadius: 4, background: C.bialy, cursor: "pointer", fontSize: 11.5, fontWeight: 600, fontFamily: "inherit", color: C.czarny }}>
            ✦ Popraw styl (AI)
          </button>
        )}
      </div>
      <div style={{ position: "relative" }}>
        {pusty && placeholder && (
          <div style={{ position: "absolute", top: 9, left: 11, color: "#A09A88", fontSize: 14, pointerEvents: "none" }}>{placeholder}</div>
        )}
        <div
          ref={ref}
          contentEditable
          suppressContentEditableWarning
          onInput={handleInput}
          onPaste={handlePaste}
          onKeyDown={handleKeyDown}
          style={{ minHeight, padding: "9px 11px", fontSize: 14, lineHeight: 1.5, outline: "none", fontFamily: "inherit" }}
        />
      </div>
      {ai && (
        <ModalAI tytul={`Redakcja: ${poleAI}`} onZamknij={ai.trwa ? null : () => setAi(null)} szer={900}
          stopka={ai.trwa ? null : ai.po !== undefined ? (
            <>
              <button style={btnGhost} onClick={() => setAi(null)}>Zostaw obecny tekst</button>
              <button style={btnPrimary} onClick={zastosujStyl}>Zastosuj propozycję</button>
            </>
          ) : <button style={btnPrimary} onClick={() => setAi(null)}>Zamknij</button>}>
          {ai.trwa && <PracaAI tekst="Redaguję tekst…" />}
          {ai.blad && <BladAI tekst={ai.blad} />}
          {ai.po !== undefined && (
            <>
              {ai.zmiany && <p style={{ fontSize: 13.5, margin: "0 0 12px", lineHeight: 1.5 }}><strong>Co zmieniono:</strong> {ai.zmiany}</p>}
              <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(260px, 1fr))", gap: 14 }}>
                {[["Obecnie", ai.przed], ["Propozycja AI", ai.po]].map(([et, html]) => (
                  <div key={et}>
                    <div style={lbl}>{et}</div>
                    <div style={{ border: `1px solid ${et === "Obecnie" ? C.linia : C.zolty}`, background: et === "Obecnie" ? "#FCFBF8" : C.zoltyJasny, borderRadius: 6, padding: "10px 12px", fontSize: 13.5, lineHeight: 1.55, maxHeight: "50vh", overflowY: "auto" }}
                      dangerouslySetInnerHTML={{ __html: html || "—" }} />
                  </div>
                ))}
              </div>
              <p style={{ fontSize: 11.5, color: C.szary2, margin: "12px 0 0", lineHeight: 1.5 }}>
                Sprawdź, czy liczby, daty i nazwy zgadzają się z oryginałem. Po zastosowaniu możesz dalej edytować tekst; zmiana trafi do bazy dopiero przy zapisie raportu.
              </p>
            </>
          )}
        </ModalAI>
      )}
    </div>
  );
}


/* ---------- Style --------------------------------------------------------- */
/* ============================================================================
   WPŁYWY OD KONTRAHENTÓW — model „jak w Excelu” (dawny plik „CASH FLOW WPŁYWY Z FV”).
   NIE MYLIĆ z „Harmonogramem finansowym” (rozkład wartości robót z raportów).
   ----------------------------------------------------------------------------
   Jedna transza = jeden wiersz: data płatności + kwota netto/brutto.
     • bez numeru FV  → PROGNOZA PM-a (data i kwota spodziewanej zapłaty),
     • z numerem FV   → FAKTURA (Księgowość wpisuje nr, datę wystawienia,
                        datę płatności i kwotę wg FV),
     • Zapłacono TAK  → pieniądze wpłynęły (data płatności = data wpływu).
   Uprawnienia egzekwuje baza (supabase/wplywy.sql) — UI tylko je odzwierciedla:
     PM          — transze bez FV i niezapłacone, na kontraktach swoich inwestycji,
     Księgowość  — wszystko (kontrakty, FV, zapłaty, historia zmian),
     Admin       — jak Księgowość.
============================================================================ */

const WPL_STATUS = {
  wewnetrzny: { nazwa: "Kontrakt wewnętrzny", kolor: "#C5E0B4", xl: [STYLE.KONTR_WEWN, STYLE.KONTR_WEWN_ZL] },
  niepodpisany_szansa: { nazwa: "Niepodpisany – wysoka szansa", kolor: "#FFC000", xl: [STYLE.KONTR_NIEPODP, STYLE.KONTR_NIEPODP_ZL] },
  podpisany: { nazwa: "Podpisany", kolor: "#E9EDF3", xl: [STYLE.KONTR_PODPISANY, STYLE.KONTR_PODPISANY_ZL] },
  podpisany_pnb: { nazwa: "Podpisany – oczekuje na PnB", kolor: "#00B0F0", xl: [STYLE.KONTR_PNB, STYLE.KONTR_PNB_ZL] },
};
const WPL_STRONY = ["ABYARD", "MABUDO", "URBA"];
const WPL_TYGODNIE = 26;
// Kto wypełnia które dane — jeden kolor w całym module.
const WPL_KTO = {
  pm: { nazwa: "PM", kolor: "#2B5C8A", tlo: "#EEF4FA" },
  ks: { nazwa: "Księgowość", kolor: "#A86A12", tlo: "#FCF5E8" },
};
// Stan transzy — jedno słowo, jeden kolor.
const WPL_STAN = {
  zaplacono: { nazwa: "Zapłacono", kolor: C.zielony, tlo: "#E6F3EA" },
  fv: { nazwa: "Faktura", kolor: "#A86A12", tlo: "#FCF5E8" },
  prognoza: { nazwa: "Prognoza", kolor: "#2B5C8A", tlo: "#EEF4FA" },
};

const wplNum = (v) => (v === null || v === undefined || v === "" ? null : Number(v));
const wplZl = (n, d = 0) => (n == null || isNaN(n) ? "—" : Number(n).toLocaleString("pl-PL", { minimumFractionDigits: d, maximumFractionDigits: d }));
const wplVat = (poz, k) => wplNum(poz.stawka_vat) ?? wplNum(k?.stawka_vat) ?? 8;
const wplMaFv = (poz) => !!(poz.nr_fv && String(poz.nr_fv).trim());
const wplZaplacona = (poz) => poz.status_zaplaty === "TAK";
const wplBrutto = (poz, k) => wplNum(poz.brutto) ?? (wplNum(poz.netto) != null ? Math.round(wplNum(poz.netto) * (1 + wplVat(poz, k) / 100) * 100) / 100 : null);
// Zapłacona transza jest zafakturowana, nawet gdy numeru FV nie wpisano. Liczone na bieżąco:
// odznaczenie „Zapłacono” bez numeru FV przywraca prognozę.
// Data i godzina z timestamptz w strefie przeglądarki: „DD.MM.RRRR GG:MM”.
const wplDataCzas = (ts) => {
  const d = new Date(ts);
  if (isNaN(d)) return "";
  const z = (n) => String(n).padStart(2, "0");
  return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()} ${z(d.getHours())}:${z(d.getMinutes())}`;
};
const WPL_DNI_WPLAT = 14;
const WPL_DNI_CHIPU = 7;
const wplJestFv = (poz) => wplMaFv(poz) || wplZaplacona(poz);
const wplStanPozycji = (poz) => (wplZaplacona(poz) ? "zaplacono" : wplMaFv(poz) ? "fv" : "prognoza");

// Data ISO + n dni (bez stref czasowych — operujemy na samych datach).
function wplDodajDni(iso, n) {
  const d = new Date(iso + "T00:00:00Z");
  d.setUTCDate(d.getUTCDate() + n);
  return d.toISOString().slice(0, 10);
}
function wplPoniedzialek(iso) {
  const d = new Date(iso + "T00:00:00Z");
  return wplDodajDni(iso, -((d.getUTCDay() + 6) % 7));
}
function wplTydzienISO(iso) {
  const d = new Date(iso + "T00:00:00Z");
  const dzien = (d.getUTCDay() + 6) % 7;
  d.setUTCDate(d.getUTCDate() - dzien + 3);
  const rok = d.getUTCFullYear();
  const pierwszyCzw = new Date(Date.UTC(rok, 0, 4));
  const tydz = 1 + Math.round(((d - pierwszyCzw) / 86400000 - 3 + ((pierwszyCzw.getUTCDay() + 6) % 7)) / 7);
  return { rok, tydz };
}
function wplEtykietaTygodnia(pon) { return `W${String(wplTydzienISO(pon).tydz).padStart(2, "0")}`; }
function wplDni(a, b) { return Math.round((new Date(b + "T00:00:00Z") - new Date(a + "T00:00:00Z")) / 86400000); }

// Sposób rozliczenia kontraktu (ustawia Księgowość / Admin):
//   transze       — harmonogram płatności; wymagana prognoza najbliższej wpłaty,
//   zaawansowanie — FV co miesiąc wg zaawansowania robót; wymagana prognoza na
//                   najbliższy otwarty miesiąc, reszta wartości = „przyszłe płatności”.
const WPL_ROZLICZANIE = { transze: "Transze (harmonogram płatności)", zaawansowanie: "Wg zaawansowania robót (FV co miesiąc)" };
const wplZaawansowanie = (k) => k?.rozliczanie === "zaawansowanie";
const wplMiesiacPL = (ym) => new Intl.DateTimeFormat("pl-PL", { month: "long", year: "numeric", timeZone: "UTC" }).format(new Date(ym + "-15T00:00:00Z"));
// Najbliższy otwarty miesiąc: pierwszy od bieżącego, w którym nie ma jeszcze FV ani
// wpłaty (wg miesiąca terminu płatności).
function wplOtwartyMiesiac(k, dzis) {
  const zamk = new Set((k.pozycje || []).filter((p) => wplJestFv(p) && p.termin_platnosci).map((p) => p.termin_platnosci.slice(0, 7)));
  let [r, m] = dzis.slice(0, 7).split("-").map(Number);
  for (let i = 0; i < 60; i++) {
    const ym = `${r}-${String(m).padStart(2, "0")}`;
    if (!zamk.has(ym)) return ym;
    if (++m > 12) { m = 1; r++; }
  }
  return null;
}
// Brak wymaganej prognozy → komunikat (null = jest). Wspólne dla Wpływów i narady.
//   transze:       niezapłacona transza z datą od dziś (gdy zostały transze bez daty
//                  albo niepokryta wartość),
//   zaawansowanie: niezapłacona transza z kwotą i datą od dziś, najpóźniej w najbliższym
//                  otwartym miesiącu (gdy z wartości kontraktu coś zostało poza FV).
function wplBrakPrognozy(k, dzis) {
  const ps = wplPodsumowanieKontraktu(k);
  const otwarte = (k.pozycje || []).filter((p) => !wplZaplacona(p));
  if (wplZaawansowanie(k)) {
    const fvOtw = otwarte.filter(wplJestFv).reduce((s, p) => s + (wplBrutto(p, k) || 0), 0);
    if (ps.wartBrutto - ps.zaplacono - fvOtw <= 1) return null;
    const ym = wplOtwartyMiesiac(k, dzis);
    const jest = otwarte.some((p) => (wplBrutto(p, k) || 0) > 0 && p.termin_platnosci && p.termin_platnosci >= dzis && (!ym || p.termin_platnosci.slice(0, 7) <= ym));
    return jest ? null : { krotko: `brak prognozy na ${ym ? wplMiesiacPL(ym) : "najbliższy miesiąc"}`, ym };
  }
  const maPrzyszla = otwarte.some((p) => p.termin_platnosci && p.termin_platnosci >= dzis);
  const bezDaty = otwarte.some((p) => !p.termin_platnosci);
  if (maPrzyszla || !(bezDaty || ps.bezTranszy > 1)) return null;
  return { krotko: "brak prognozy najbliższego wpływu (transza z datą)", bezDaty };
}

// Podsumowanie kontraktu (kwoty brutto, procenty od wartości brutto).
function wplPodsumowanieKontraktu(k) {
  const vat = wplNum(k.stawka_vat) ?? 8;
  const wartNetto = wplNum(k.wartosc_netto) || 0;
  const wartBrutto = wartNetto * (1 + vat / 100);
  let zaplacono = 0, doZaplaty = 0;
  for (const p of k.pozycje || []) {
    const b = wplBrutto(p, k) || 0;
    if (wplZaplacona(p)) zaplacono += b; else doZaplaty += b;
  }
  // pozostało = wartość brutto − wpłynęło; część ma już transze (FV/prognozy), reszta nie.
  const pozostalo = Math.max(0, wartBrutto - zaplacono);
  const bezTranszy = Math.max(0, pozostalo - doZaplaty);
  return {
    wartNetto, wartBrutto, zaplacono, doZaplaty, pozostalo, wTranszach: doZaplaty, bezTranszy,
    procZaplacono: wartBrutto ? zaplacono / wartBrutto : null,
    doRozliczenia: !k.rozliczony && wartBrutto > 0 && zaplacono >= wartBrutto - 1,
  };
}

// Kontrakt aktywny = nierozliczony i (bez inwestycji albo inwestycja aktywna w generatorze).
function wplKontraktAktywny(k, projMap) {
  if (k.rozliczony) return false;
  if (k.projekt_id && projMap && projMap[k.projekt_id] && projMap[k.projekt_id].aktywny === false) return false;
  return true;
}

// Alerty — tylko kontrakty aktywne, tylko dwa rodzaje:
//   „po terminie”   — niezapłacona transza z datą płatności w przeszłości,
//   „brak prognozy” — brak najbliższego planowanego wpływu (żadnej niezapłaconej transzy
//                     z datą od dziś, a zostały transze bez daty albo niepokryta wartość).
function wplAlertyKontraktu(k, dzis, projMap) {
  const w = { poTerminie: {}, liczbaPoTerminie: 0, brakPrognozy: null, niepelne: null, liczba: 0 };
  if (!wplKontraktAktywny(k, projMap)) return w;
  let maPrzyszla = false, bezDaty = 0, zaplacono = 0, otwarte = 0;
  for (const p of k.pozycje || []) {
    const b = wplBrutto(p, k) || 0;
    if (wplZaplacona(p)) { zaplacono += b; continue; }
    otwarte += b;
    if (!p.termin_platnosci) bezDaty++;
    else if (p.termin_platnosci < dzis) { w.poTerminie[p.id] = wplDni(p.termin_platnosci, dzis); w.liczbaPoTerminie++; }
    else maPrzyszla = true;
  }
  const ps = wplPodsumowanieKontraktu(k);
  const niepokryte = ps.wartBrutto > 0 ? ps.wartBrutto - zaplacono - otwarte : 0;
  // Wymagana jest tylko prognoza najbliższej wpłaty (przy rozliczeniu wg zaawansowania —
  // na najbliższy otwarty miesiąc); dalsze transze mogą być bez daty.
  const brak = wplBrakPrognozy(k, dzis);
  if (brak) w.brakPrognozy = wplZaawansowanie(k)
    ? `Brak prognozy na ${brak.ym ? wplMiesiacPL(brak.ym) : "najbliższy miesiąc"} (rozliczenie wg zaawansowania) — PM: dodaj transzę z kwotą i datą płatności w tym miesiącu`
    : `Brak prognozy najbliższego wpływu — PM: ${brak.bezDaty ? "wpisz datę najbliższej transzy" : "dodaj transzę z datą"}`;
  // Transze (zapłacone + faktury + prognozy) muszą pokrywać całą wartość kontraktu.
  if (niepokryte > 1 && !wplZaawansowanie(k)) w.niepelne = `Transze pokrywają ${Math.floor((1 - niepokryte / ps.wartBrutto) * 100)}% wartości kontraktu — brakuje ${wplZl(niepokryte)} zł brutto. PM: rozpisz brakującą kwotę na transze (prognozy z datą).`;
  w.liczba = w.liczbaPoTerminie + (w.brakPrognozy ? 1 : 0) + (w.niepelne ? 1 : 0);
  return w;
}

// Niezapłacone transze w czasie: tygodnie ISO od bieżącego (−2), zaległe, bez daty.
function wplPrzekroj(kontrakty, dzis) {
  const pon = wplPoniedzialek(dzis);
  const start = wplDodajDni(pon, -14);
  const tygodnie = Array.from({ length: WPL_TYGODNIE }, (_, i) => wplDodajDni(start, 7 * i));
  const koniec = wplDodajDni(start, 7 * WPL_TYGODNIE);
  const pusty = () => ({ fv: 0, prognoza: 0 });
  const kolumny = tygodnie.map(pusty), zalegle = pusty(), pozniej = pusty(), bezDaty = pusty();
  const kpi = { poTerminie: 0, poTerminieN: 0, za4tyg: 0, bezDaty: 0, bezDatyN: 0 };
  const za4 = wplDodajDni(pon, 28);
  for (const k of kontrakty) for (const p of k.pozycje || []) {
    if (wplZaplacona(p)) continue;
    const r = wplMaFv(p) ? "fv" : "prognoza";
    const b = wplBrutto(p, k) || 0;
    const d = p.termin_platnosci;
    if (!d) { bezDaty[r] += b; kpi.bezDaty += b; kpi.bezDatyN++; continue; }
    if (d < dzis) { kpi.poTerminie += b; kpi.poTerminieN++; } else if (d < za4) kpi.za4tyg += b;
    if (d < start) zalegle[r] += b;
    else if (d >= koniec) pozniej[r] += b;
    else kolumny[Math.floor(wplDni(start, d) / 7)][r] += b;
  }
  return { tygodnie, kolumny, zalegle, pozniej, bezDaty, kpi, start, pon };
}

/* ---------- XLSX — układ 1:1 jak dawny plik „CASH FLOW WPŁYWY Z FV” ----------
   Kolumny A–J jak w pliku, od K tygodnie: brutto transzy w tygodniu jej daty
   płatności (tak jak formuła w dawnym pliku — zapłacone i niezapłacone).
   Wiersz 1: poniedziałek tygodnia, 2: rok / nagłówki kontraktu, 3: nagłówki
   kolumn i numery tygodni, 4: sumy tygodni. Nagłówek kontraktu w kolorze
   statusu, kontrakty rozliczone szarym tekstem (jak „wyszarzone”). */
function wplInicjaly(o) {
  const n = (o && (o.imie_nazwisko || o.email)) || "";
  if (!n) return "";
  if (!o.imie_nazwisko) return n.slice(0, 2).toUpperCase();
  return n.split(/\s+/).filter(Boolean).map((x) => x[0]).join("").slice(0, 3).toUpperCase();
}
// Wygląd arkusza wg wzoru zatwierdzonego przez Dział Realizacji (11.12.2026):
// Segoe UI 9 / nagłówki Consolas na czerni, bez siatki, zamrożone A–C i wiersze 1–4,
// bieżący tydzień i prognozy wyróżniane formatowaniem warunkowym.
const WPLX = (() => {
  const CZ = "FF111111", ZOL = "FFF0A500", CIEN = ["thin", "FFD9D6CE"], LINIA = ["thin", "FFC9C5BB"], OS = ["medium", CZ];
  const seg = (o = {}) => ({ name: "Segoe UI", sz: 9, ...o });
  const con = (o = {}) => ({ name: "Consolas", sz: 8, ...o });
  const ZL = "#,##0.00", TYG = "#,##0;\\-#,##0;", TYG_SUMA = "#,##0;\\-#,##0;\\–", DATA = "dd\\.mm\\.yyyy";
  return { CZ, ZOL, CIEN, LINIA, OS, seg, con, ZL, TYG, TYG_SUMA, DATA };
})();
function eksportWplywy(kontrakty, osobyMap, pmowieKontraktu) {
  const { CZ, ZOL, CIEN, LINIA, OS, seg, con, ZL, TYG, TYG_SUMA, DATA } = WPLX;
  const dzis = dzisISO();
  const start = wplDodajDni(wplPoniedzialek(dzis), -14);
  const nTyg = WPL_TYGODNIE;
  const tygodnie = Array.from({ length: nTyg }, (_, i) => wplDodajDni(start, 7 * i));
  const indeks = (d) => { if (!d || d < start) return null; const i = Math.floor(wplDni(start, d) / 7); return i < nTyg ? i : null; };
  const pmOsoby = new Set();
  const txt = (v, s) => ({ v, t: "s", s }), num = (v, s) => ({ v, t: "n", s }), dat = (v, s) => ({ v, t: "d", s });
  // ramka kolumny tygodnia: pierwsza bez lewej (tam jest gruba oś po kolumnie J)
  const bokTyg = (j, x) => ({ ...(j ? { l: CIEN } : {}), r: CIEN, ...x });
  const wys = { 1: 33.95, 2: 30, 3: 30, 4: 20.1 };
  const w = [];

  // Wiersz 1 — tytuł i poniedziałki tygodni
  w.push([txt("Cashflow - Wpływy z Faktur", { font: seg({ sz: 18, b: true, color: CZ }), al: { h: "left", v: "center" } }),
    ...Array(8).fill(0).map(() => ({ s: { font: seg(), al: { v: "center" } } })),
    txt("TYDZIEŃ OD →", { font: con({ color: ZOL }), al: { h: "right", v: "center" } }),
    ...tygodnie.map((t) => dat(t, { font: con({ color: "FF7F7F7F" }), fmt: "dd\\.mm", al: { h: "center", v: "center" }, border: { l: CIEN, r: CIEN, t: CIEN, b: CIEN } }))]);
  // Wiersz 2 — nagłówki kontraktu i lata
  const n2 = (h, j) => ({ fill: CZ, font: con({ b: true, color: ZOL }), al: { h, v: "center", wrap: h !== "centerContinuous" }, border: { l: CIEN, r: j ? OS : CIEN, t: CIEN } });
  w.push([txt("Nazwa Inwestycji", n2("centerContinuous")), ...[1, 2, 3, 4].map(() => ({ s: n2("centerContinuous") })),
    txt("Wartość Kontraktu [PLN netto]", n2("center")), { s: n2("center") }, txt("Data zakończenia", n2("center")), txt("Sprzedawca", n2("center")), { s: n2("center", true) },
    ...tygodnie.map((t, j) => num(wplTydzienISO(t).rok, { fill: CZ, font: con({ color: "FFA6A6A6" }), al: { h: "center", v: "center", wrap: true }, border: bokTyg(j, { t: CIEN }) }))]);
  // Wiersz 3 — nagłówki kolumn i numery tygodni
  w.push(["L.p", "PM", "Numer FV", "Data Wystawienia", "Data płatności", "Wartość netto [PLN]", "Wartość brutto [PLN]", "Zapłacono (TAK/NIE)", "Abyard / Mabudo", "Zaawansowanie finansowe"]
    .map((t, i) => txt(t, { fill: CZ, font: con({ b: true, color: "FFFFFFFF" }), al: { h: "center", v: "center", wrap: true }, border: { l: CIEN, r: i === 9 ? OS : CIEN, t: CIEN } }))
    .concat(tygodnie.map((t, j) => txt(wplEtykietaTygodnia(t), { fill: CZ, font: con({ sz: 9, b: true, color: "FFFFFFFF" }), al: { h: "center", v: "center", wrap: true }, border: bokTyg(j, { t: CIEN }) }))));
  const sumy = Array(nTyg).fill(0);
  const wierszSum = w.length; w.push(null); // uzupełniany na końcu

  const KOLOR_STATUSU = { wewnetrzny: "FFC5E0B4", niepodpisany_szansa: "FFFFC000", podpisany: "FFE9EDF3", podpisany_pnb: "FF00B0F0" };
  kontrakty.forEach((k, ki) => {
    const roz = !!k.rozliczony;
    const szary = roz ? { color: "FFA6A6A6" } : {};
    const fill = roz ? undefined : (KOLOR_STATUSU[k.status] || KOLOR_STATUSU.podpisany);
    const gora = ki ? { t: ["medium", "FF7F7F7F"] } : {};
    const nagl = (h, x = {}) => ({ ...(fill ? { fill } : {}), font: seg({ b: true, ...szary }), al: { ...(h ? { h } : {}), v: "center" }, ...x,
      border: { l: CIEN, r: CIEN, ...gora, b: ["medium", "FF7F7F7F"], ...(x.border || {}) } });
    wys[w.length + 1] = 21.95;
    w.push([
      txt(k.klient ? `${k.nazwa} – ${k.klient}` : k.nazwa, nagl("left", { font: seg({ sz: 11, b: true, ...szary }), border: { l: ["thick", ZOL] } })),
      { s: nagl("center", { border: { l: undefined } }) }, { s: nagl("left") }, { s: nagl("center") }, { s: nagl("center") },
      wplNum(k.wartosc_netto) != null ? num(wplNum(k.wartosc_netto), nagl("right", { fmt: ZL })) : { s: nagl("right", { fmt: ZL }) },
      { s: nagl("left", { fmt: ZL }) },
      k.data_zakonczenia ? dat(k.data_zakonczenia, nagl("center", { fmt: DATA })) : { s: nagl("center") },
      txt(k.sprzedawca || k.strona || "", nagl("center")),
      { s: nagl("center", { fmt: "0%", border: { r: OS } }) },
      ...tygodnie.map((_, j) => ({ s: nagl(null, { fmt: TYG, border: { l: j ? CIEN : undefined } }) })),
    ]);
    const pm = pmowieKontraktu(k).map((id) => osobyMap[id]).filter(Boolean);
    pm.forEach((o) => pmOsoby.add(o));
    const inicjaly = pm.map(wplInicjaly).join(", ");
    const wart = wplNum(k.wartosc_netto) || 0;
    let narast = 0;
    (k.pozycje || []).forEach((p, idx) => {
      const b = wplBrutto(p, k);
      narast += wplNum(p.netto) || 0;
      const i = indeks(p.termin_platnosci);
      if (i != null && b) sumy[i] += b;
      const poTerminie = !roz && !wplZaplacona(p) && p.termin_platnosci && p.termin_platnosci < dzis;
      const ram = { l: CIEN, r: CIEN, ...(idx ? { t: LINIA } : {}), b: LINIA };
      const c = (h, x = {}) => ({ font: seg(szary), al: { h, v: "center", ...(x.wrap ? { wrap: true } : {}) }, ...(x.fmt ? { fmt: x.fmt } : {}),
        ...(x.fill ? { fill: x.fill } : {}), ...(x.font ? { font: seg({ ...szary, ...x.font }) } : {}), border: { ...ram, ...(x.border || {}) } });
      const zapl = wplZaplacona(p);
      w.push([
        num(p.lp ?? idx + 1, c("center")),
        txt(inicjaly, c("center")),
        txt(wplMaFv(p) ? p.nr_fv : wplJestFv(p) ? "FV (nr nieuzupełniony)" : (p.opis ? `prognoza: ${p.opis}` : "prognoza"), c("left", { wrap: true })),
        p.data_wystawienia ? dat(p.data_wystawienia, c("center", { fmt: DATA })) : { s: c("center", { fmt: DATA }) },
        p.termin_platnosci ? dat(p.termin_platnosci, c("center", { fmt: DATA, ...(poTerminie ? { font: { b: true, color: "FFC0392B" } } : {}) })) : { s: c("center", { fmt: DATA }) },
        wplNum(p.netto) != null ? num(wplNum(p.netto), c("right", { fmt: ZL })) : { s: c("right", { fmt: ZL }) },
        b != null ? num(b, c("right", { fmt: ZL })) : { s: c("right", { fmt: ZL }) },
        txt(zapl ? "TAK" : "NIE", c("center", { font: { b: true }, fill: zapl ? "FFC6EFCE" : "FFFFC7CE" })),
        txt(k.strona === "ABYARD" ? "ABY" : k.strona || "", c("center")),
        wart ? num(narast / wart, c("center", { fmt: "0%", border: { r: OS } })) : { s: c("center", { fmt: "0%", border: { r: OS } }) },
        ...tygodnie.map((_, j) => {
          const st = c("right", { fmt: TYG, font: { b: true }, border: { l: j ? CIEN : undefined }, ...(j === i && b ? { fill: "FFFFF6DF" } : {}) });
          return j === i && b ? num(b, st) : { s: st };
        }),
      ]);
    });
    // wiersz odstępu
    wys[w.length + 1] = 15.75;
    const odst = (h, fmt, x = {}) => ({ s: { font: seg(x.font || {}), al: { ...(h ? { h } : {}), v: "center" }, ...(fmt ? { fmt } : {}), border: { t: LINIA, ...(x.border || {}) } } });
    w.push([odst("center"), odst("center"), odst(null), odst("center"), odst("center"), odst(null, ZL), odst(null, ZL), odst("center"), odst("center"),
      odst("center", "0%", { border: { r: OS } }),
      ...tygodnie.map((_, j) => odst(null, TYG, { font: { b: true }, border: { r: CIEN, ...(j ? { l: CIEN } : {}) } }))]);
  });
  const sumSt = (x = {}) => ({ fill: "FFF4F2EE", font: seg({ sz: 10, b: true, color: CZ }), al: { h: "left", v: "center" }, ...x,
    border: { l: CIEN, r: CIEN, t: ["medium", ZOL], b: ["medium", CZ], ...(x.border || {}) } });
  w[wierszSum] = [txt("SUMA BRUTTO W TYGODNIU →", sumSt({ font: con({ b: true, color: CZ }) })),
    ...Array(9).fill(0).map((_, i) => ({ s: sumSt(i === 8 ? { border: { r: undefined } } : {}) })),
    ...sumy.map((v, j) => num(v, sumSt({ fmt: TYG_SUMA, al: { h: "right", v: "center" }, border: j ? {} : { l: OS } })))];

  // Arkusz „DANE LEGENDA”
  const lNagl = { fill: CZ, font: con({ sz: 9, b: true, color: ZOL }), al: { h: "center", v: "center", wrap: true }, border: { l: CIEN, r: CIEN, t: CIEN, b: CIEN } };
  const lTxt = (x = {}) => ({ font: seg(x.font || {}), al: { h: "left", v: "center", wrap: true }, ...(x.fill ? { fill: x.fill } : {}), border: { l: CIEN, r: CIEN, t: CIEN, b: CIEN } });
  const leg = [[txt("Listy", lNagl), { s: lNagl }]];
  ["TAK", "NIE", "MABUDO", "ABY", "URBA"].forEach((x) => leg.push([txt(x, lTxt()), { s: lTxt() }]));
  leg.push([]); leg.push([txt("Kolor nagłówka kontraktu", lNagl), txt("Znaczenie", lNagl)]);
  Object.entries(WPL_STATUS).forEach(([kl, s]) => leg.push([{ s: lTxt({ fill: KOLOR_STATUSU[kl], font: { b: true } }) }, txt(s.nazwa, lTxt())]));
  leg.push([txt("szary tekst", lTxt({ font: { color: "FFA6A6A6" } })), txt("Kontrakt rozliczony w 100%", lTxt())]);
  leg.push([]); leg.push([txt("Skrót", lNagl), txt("PM", lNagl)]);
  [...pmOsoby].sort((a, b) => nazwaOsoby(a).localeCompare(nazwaOsoby(b), "pl")).forEach((o) => leg.push([txt(wplInicjaly(o), lTxt()), txt(nazwaOsoby(o), lTxt())]));
  leg.push([]); leg.push([txt("Zasady", lNagl), { s: lNagl }]);
  [["Pusty numer FV", "prognoza wpływu wpisana przez PM (data i kwota spodziewanej zapłaty) — kursywą, granatowo"],
    ["Numer FV", "faktura — numer, daty i kwoty wpisuje Księgowość"],
    ["Zapłacono TAK / NIE", "zielone — pieniądze wpłynęły; czerwone — jeszcze nie (zaznacza Księgowość)"],
    ["Kolumny tygodni", "brutto transzy w tygodniu jej daty płatności; tygodnie ISO (poniedziałek–niedziela); bieżący tydzień wyróżniony"],
    ["Czerwona data płatności", "transza niezapłacona po terminie"],
    ["Arkusz KALENDARZ WPŁYWÓW", "niezapłacone transze pogrupowane: po terminie → tygodnie → bez daty; kto ma ruch i co zrobić"],
  ].forEach(([a, b]) => leg.push([txt(a, lTxt({ font: { b: true } })), txt(b, lTxt())]));
  leg.push([]); leg.push([txt(`Wygenerowano z generatora raportów Abyard: ${fmtPL(dzis)}`, { font: seg({ color: "FF6E6A62" }), al: { h: "left", v: "center" } })]);

  // Arkusz „KALENDARZ WPŁYWÓW” — jak zakładka „Kalendarz wpływów” w aplikacji.
  const kal = [];
  const kalWys = { 1: 30, 2: 18, 3: 8, 4: 24 };
  const kRam = { l: CIEN, r: CIEN, t: CIEN, b: CIEN };
  const kNagl = { fill: CZ, font: con({ sz: 9, b: true, color: ZOL }), al: { h: "center", v: "center", wrap: true }, border: kRam };
  const kTxt = (x = {}) => ({ font: seg(x.font || {}), al: { h: x.h || "left", v: "center", ...(x.wrap ? { wrap: true } : {}) }, ...(x.fill ? { fill: x.fill } : {}), ...(x.fmt ? { fmt: x.fmt } : {}), border: kRam });
  const NKOL = 8;
  kal.push([txt("Kalendarz wpływów", { font: seg({ sz: 18, b: true, color: CZ }), al: { h: "left", v: "center" } })]);
  kal.push([txt(`Stan na ${fmtPL(dzis)} · kwoty brutto · tylko niezapłacone transze`, { font: seg({ color: "FF6E6A62" }), al: { h: "left", v: "center" } })]);
  kal.push([]);
  kal.push(["Data płatności", "Kontrakt", "Klient", "FV / prognoza", "Brutto [zł]", "PM", "Kto działa", "Co zrobić"].map((h) => txt(h, kNagl)));
  const ponK = wplPoniedzialek(dzis);
  let sumaKal = 0;
  for (const g of wplKalendarz(kontrakty, dzis)) {
    const tlo = g.typ === "po" ? "FFF8D7D3" : g.typ === "brak" ? "FFFFF2CC" : g.klucz === ponK ? "FFFCE7B0" : "FFEDEBE6";
    const kol = g.typ === "po" ? "FFC0392B" : g.typ === "brak" ? "FF9C6500" : CZ;
    const gs = (x = {}) => kTxt({ fill: tlo, font: { b: true, sz: 10, color: kol }, ...x });
    kalWys[kal.length + 1] = 21.95;
    kal.push([txt(g.tytul, gs()), ...Array(3).fill(0).map(() => ({ s: gs() })),
      num(g.suma, gs({ h: "right", fmt: ZL })), txt(`${g.poz.length} poz.`, gs({ font: { b: false, sz: 9, color: "FF6E6A62" } })), { s: gs() }, { s: gs() }]);
    for (const { k, p, data, kwota } of g.poz) {
      const [kto, co] = wplKtoDziala(p, dzis);
      const po = data && data < dzis;
      const pm = pmowieKontraktu(k).map((i) => nazwaOsoby(osobyMap[i])).filter(Boolean).join(", ");
      const fv = wplMaFv(p) ? `FV ${p.nr_fv}` : "Prognoza";
      kal.push([
        txt(data ? `${WPL_DNI_TYG[new Date(data + "T00:00:00Z").getUTCDay()]} ${fmtPL(data)}` : "—", kTxt({ h: "center", font: po ? { b: true, color: "FFC0392B" } : {} })),
        txt(k.nazwa, kTxt({ font: { b: true } })),
        txt(k.klient || "", kTxt()),
        txt(p.opis ? `${fv} · ${p.opis}` : fv, kTxt({ font: wplMaFv(p) ? {} : { i: true, color: "FF1F4E79" } })),
        num(kwota, kTxt({ h: "right", fmt: ZL, font: { b: true } })),
        txt(pm, kTxt()),
        txt(WPL_KTO[kto].nazwa, kTxt({ h: "center", font: { b: true, color: kto === "ks" ? "FFA86A12" : "FF2B5C8A" } })),
        txt(co, kTxt({ wrap: true })),
      ]);
      sumaKal += kwota;
    }
  }
  const sRaz = (x = {}) => kTxt({ fill: "FFD9D6CE", font: { b: true, sz: 10 }, ...x });
  kalWys[kal.length + 1] = 21.95;
  kal.push([txt("Razem do wpływu", sRaz()), ...Array(3).fill(0).map(() => ({ s: sRaz() })), num(sumaKal, sRaz({ h: "right", fmt: ZL })), ...Array(NKOL - 5).fill(0).map(() => ({ s: sRaz() }))]);

  const ost = w.length, kolOst = adres(10 + nTyg, 1).replace(/\d+$/, "");
  const biezacy = "AND(TODAY()>=K$1,TODAY()<K$1+7)";
  pobierzXlsx([
    { nazwa: "Arkusz1", bezSiatki: true, wysokosci: wys,
      kolumny: [5.71, 10.43, 28.57, 13.29, 13.29, 17.14, 17.14, 13.71, 13.71, 15.29, ...tygodnie.map(() => 11.86)].map((szer) => ({ szer })),
      zamrozenie: { wiersze: 4, kolumny: 3 }, wiersze: w,
      warunkowe: [
        { zakres: `C5:C${ost}`, formula: `LEFT($C5,8)="prognoza"`, styl: { font: { b: false, i: true, color: "FF1F4E79" } } },
        { zakres: `K2:${kolOst}3`, formula: biezacy, styl: { font: { color: CZ }, fill: ZOL } },
        { zakres: `K1:${kolOst}1`, formula: biezacy, styl: { font: { b: true, i: false, color: ZOL } } },
        { zakres: `K4:${kolOst}${ost}`, formula: biezacy, styl: { fill: "FFF7F3EA", border: { l: ["thin", ZOL], r: ["thin", ZOL] } } },
      ] },
    { nazwa: "KALENDARZ WPŁYWÓW", bezSiatki: true, wysokosci: kalWys, zamrozenie: { wiersze: 4, kolumny: 0 },
      kolumny: [15, 30, 22, 34, 14, 22, 12, 46].map((szer) => ({ szer })), wiersze: kal },
    { nazwa: "DANE LEGENDA", bezSiatki: true, kolumny: [{ szer: 28 }, { szer: 80 }], wiersze: leg },
  ], `CASH FLOW WPLYWY Z FV ${dzis}`);
}

/* ---------- Edycja kontraktu (Księgowość / Admin) ---------- */
function FormularzKontraktuWplywow({ kontrakt, projekty, osoby, zajeteProjekty, onZapisz, onAnuluj, onUsun }) {
  const [k, setK] = React.useState(() => ({ strona: "ABYARD", status: "podpisany", stawka_vat: 8, rozliczony: false, rozliczanie: "transze", ...kontrakt }));
  const u = (pole, v) => setK((x) => ({ ...x, [pole]: v }));
  // Kontrakt powiązany z inwestycją nosi jej nazwę z generatora (baza pilnuje tego triggerem).
  const projektK = k.projekt_id ? projekty.find((p) => p.id === k.projekt_id) : null;
  const zajety = (pid) => zajeteProjekty && zajeteProjekty[pid] && zajeteProjekty[pid] !== kontrakt?.id;
  const pole = (etyk, el, szer = "1 1 200px") => (<div style={{ flex: szer, minWidth: 0 }}><label style={lbl}>{etyk}</label>{el}</div>);
  return (
    <div style={{ ...card, border: `1.5px solid ${C.zolty}` }}>
      <div style={secTitle}><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>{kontrakt?.id ? "Edycja kontraktu" : "Nowy kontrakt"}</div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
        {pole(projektK ? "Nazwa kontraktu (= nazwa inwestycji w generatorze)" : "Nazwa robocza kontraktu",
          projektK
            ? <input style={{ ...inp, background: "#F0EEE8", color: C.szary }} value={projektK.nazwa} disabled title="Nazwę nadaje inwestycja w generatorze" />
            : <input style={inp} value={k.nazwa || ""} onChange={(e) => u("nazwa", e.target.value)} placeholder="np. DOBRA – KRUPCAŁA" />, "2 1 320px")}
        {pole("Inwestycja w generatorze", <select style={inp} value={k.projekt_id || ""} onChange={(e) => u("projekt_id", e.target.value || null)}>
          <option value="">— bez powiązania (inwestycji jeszcze nie ma) —</option>
          {projekty.map((p) => <option key={p.id} value={p.id} disabled={zajety(p.id)}>{p.nazwa}{p.aktywny === false ? " (zakończona)" : ""}{zajety(p.id) ? " — ma już kontrakt" : ""}</option>)}
        </select>, "2 1 280px")}
      </div>
      <div style={{ fontSize: 12, color: C.szary, marginTop: 6 }}>
        {projektK
          ? "Nazwa kontraktu jest pobierana z generatora i zmienia się razem z nazwą inwestycji."
          : "Wpłata wyprzedza założenie inwestycji? Zapisz kontrakt pod nazwą roboczą — po wybraniu inwestycji nazwa zmieni się automatycznie na nazwę z generatora."}
      </div>
      <div style={{ marginTop: 12 }}>{pole("Klient / kontrahent", <input style={inp} value={k.klient || ""} onChange={(e) => u("klient", e.target.value)} placeholder="np. Jan i Anna Kowalscy, tel. 600 000 000, NIP / adres do FV" />)}</div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
        {pole("Wystawia FV", <select style={inp} value={k.strona} onChange={(e) => u("strona", e.target.value)}>{WPL_STRONY.map((s) => <option key={s}>{s}</option>)}</select>, "1 1 130px")}
        {pole("Status kontraktu", <select style={inp} value={k.status} onChange={(e) => u("status", e.target.value)}>{Object.entries(WPL_STATUS).map(([v, s]) => <option key={v} value={v}>{s.nazwa}</option>)}</select>, "2 1 240px")}
        {pole("Wartość kontraktu netto [zł]", <input style={inp} type="number" step="0.01" value={k.wartosc_netto ?? ""} onChange={(e) => u("wartosc_netto", e.target.value)} />)}
        {pole("VAT %", <select style={inp} value={k.stawka_vat ?? 8} onChange={(e) => u("stawka_vat", Number(e.target.value))}>{[8, 23, 0].map((v) => <option key={v} value={v}>{v}%</option>)}</select>, "0 1 90px")}
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
        {pole("PM kontraktu", <select style={inp} value={k.pm_id || ""} onChange={(e) => u("pm_id", e.target.value || null)}>
          <option value="">— wg przypisań inwestycji —</option>
          {osoby.filter((o) => o.rola === "pm" || o.rola === "admin").map((o) => <option key={o.id} value={o.id}>{nazwaOsoby(o)}</option>)}
        </select>)}
        {pole("Data zakończenia", <input style={inp} type="date" value={k.data_zakonczenia || ""} onChange={(e) => u("data_zakonczenia", e.target.value)} />, "1 1 150px")}
        {pole("Sprzedawca", <input style={inp} value={k.sprzedawca || ""} onChange={(e) => u("sprzedawca", e.target.value)} />)}
      </div>
      <div style={{ display: "flex", gap: 12, flexWrap: "wrap", marginTop: 12 }}>
        {pole("Sposób rozliczenia", <select style={inp} value={k.rozliczanie || "transze"} onChange={(e) => u("rozliczanie", e.target.value)}>
          {Object.entries(WPL_ROZLICZANIE).map(([v, n]) => <option key={v} value={v}>{n}</option>)}
        </select>, "1 1 300px")}
        <div style={{ flex: "2 1 320px", fontSize: 12, color: C.szary, alignSelf: "end", paddingBottom: 4 }}>
          {(k.rozliczanie || "transze") === "zaawansowanie"
            ? "PM prognozuje tylko najbliższy otwarty miesiąc (kwota i data płatności). Reszta wartości kontraktu to „przyszłe płatności” — bez wymogu rozpisania na transze."
            : "PM prognozuje datę najbliższej wpłaty; transze powinny pokrywać całą wartość kontraktu."}
        </div>
      </div>
      <div style={{ marginTop: 12 }}>{pole("Uwagi", <input style={inp} value={k.uwagi || ""} onChange={(e) => u("uwagi", e.target.value)} />)}</div>
      <label style={{ display: "flex", alignItems: "center", gap: 8, marginTop: 14, fontSize: 13.5, cursor: "pointer" }}>
        <input type="checkbox" checked={!!k.rozliczony} onChange={(e) => u("rozliczony", e.target.checked)} />
        Kontrakt rozliczony w 100% (ukrywany domyślnie na liście — odpowiednik „wyszarzonych” w dawnym pliku)
      </label>
      <div style={{ display: "flex", gap: 10, marginTop: 18, flexWrap: "wrap" }}>
        <button style={btnPrimary} onClick={() => { if (!projektK && (!k.nazwa || !k.nazwa.trim())) { window.alert("Podaj roboczą nazwę kontraktu albo wybierz inwestycję."); return; } onZapisz(projektK ? { ...k, nazwa: projektK.nazwa } : k); }}>Zapisz kontrakt</button>
        <button style={btnGhost} onClick={onAnuluj}>Anuluj</button>
        {kontrakt?.id && <button style={{ ...btnGhost, borderColor: C.czerwony, color: C.czerwony, marginLeft: "auto" }} onClick={() => onUsun(kontrakt)}>Usuń kontrakt</button>}
      </div>
    </div>
  );
}

/* ---------- Transza: wiersz tabeli (podgląd / edycja wg roli) ----------
   Kolumny jak w Excelu. PM edytuje tylko transzę bez FV i niezapłaconą
   (opis, data płatności, netto/brutto) i może ją usunąć. Księgowość — wszystko. */
function WierszTranszy({ poz, kontrakt, rola, mojKontrakt, dzis, poTerminie, narastajaco, wplata, onZapisz, onUsun, onHistoria, nowa, onAnulujNowa }) {
  const [edycja, setEdycja] = React.useState(!!nowa);
  const [d, setD] = React.useState(poz);
  React.useEffect(() => { if (!edycja) setD(poz); }, [poz, edycja]);
  const ks = rola === "ks";
  const pmMoze = mojKontrakt && !wplMaFv(poz) && !wplZaplacona(poz);
  const mozeEdytowac = ks || pmMoze;
  const stan = WPL_STAN[wplStanPozycji(poz)];
  const vat = wplVat(d, kontrakt);
  const u = (pole, v) => setD((x) => {
    const n = { ...x, [pole]: v };
    if (pole === "netto" || pole === "stawka_vat") {
      const net = wplNum(n.netto);
      n.brutto = net == null ? null : Math.round(net * (1 + wplVat(n, kontrakt) / 100) * 100) / 100;
    } else if (pole === "brutto") {
      // wpisane brutto -> netto wg stawki VAT (brutto zostaje dokładnie takie, jak wpisane)
      const bru = wplNum(n.brutto);
      n.netto = bru == null ? null : Math.round(bru / (1 + wplVat(n, kontrakt) / 100) * 100) / 100;
    }
    return n;
  });
  const td = { padding: "7px 6px", borderBottom: `1px solid ${C.linia}`, fontSize: 13, verticalAlign: "middle", whiteSpace: "nowrap" };
  const ci = { padding: "5px 6px", border: `1.5px solid ${ks ? WPL_KTO.ks.kolor : WPL_KTO.pm.kolor}`, borderRadius: 4, fontSize: 12.5, fontFamily: "inherit", background: C.bialy, boxSizing: "border-box" };
  const pole = (nazwa, typ, szer, wolno) => (wolno
    ? <input type={typ} step={typ === "number" ? "0.01" : undefined} style={{ ...ci, width: szer, textAlign: typ === "number" ? "right" : "left" }}
        value={d[nazwa] ?? ""} onChange={(e) => u(nazwa, e.target.value)} />
    : <span style={{ color: C.szary2, fontSize: 12 }} title="Uzupełnia Księgowość">🔒 {typ === "date" ? (fmtPL(d[nazwa]) || "—") : (d[nazwa] || "—")}</span>);

  if (edycja) {
    return (
      <tr style={{ background: C.zoltyJasny }}>
        <td data-l="L.p." style={td}>{pole("lp", "number", 48, true)}</td>
        <td className="wpl-szer" data-l="Opis" style={td}>{pole("opis", "text", 170, true)}</td>
        <td data-l="Numer FV" style={td}>{pole("nr_fv", "text", 130, ks)}</td>
        <td data-l="Data wystawienia" style={td}>{pole("data_wystawienia", "date", 135, ks)}</td>
        <td data-l="Data płatności" style={td}>{pole("termin_platnosci", "date", 135, true)}</td>
        <td data-l="Netto [zł]" style={td}>{pole("netto", "number", 115, true)}
          {ks && <select style={{ ...ci, width: 62, marginLeft: 4 }} value={d.stawka_vat ?? ""} onChange={(e) => u("stawka_vat", e.target.value === "" ? null : Number(e.target.value))} title="Stawka VAT">
            <option value="">{`${wplNum(kontrakt.stawka_vat) ?? 8}%`}</option>{[8, 23, 0].map((v) => <option key={v} value={v}>{v}%</option>)}
          </select>}
        </td>
        <td data-l="Brutto [zł]" style={{ ...td, textAlign: "right" }}><span title={`brutto = netto + VAT ${vat}% — wpisz jedną z kwot, druga przeliczy się sama`}>{pole("brutto", "number", 115, true)}</span></td>
        <td data-l="Zapłacono" style={td}>
          {ks
            ? <select style={{ ...ci, width: 72 }} value={d.status_zaplaty === "TAK" ? "TAK" : "NIE"} onChange={(e) => u("status_zaplaty", e.target.value)}><option>NIE</option><option>TAK</option></select>
            : <span style={{ color: C.szary2, fontSize: 12 }} title="Zaznacza Księgowość">🔒 NIE</span>}
        </td>
        <td data-l="Zaawans." style={td}></td>
        <td className="wpl-akcje" style={td}>
          <button style={{ ...miniBtn, background: C.zolty, borderColor: C.zolty, fontWeight: 700 }} onClick={async () => { const ok = await onZapisz(d); if (ok) setEdycja(false); }}>Zapisz</button>{" "}
          <button style={miniBtn} onClick={() => { if (nowa) onAnulujNowa(); else { setD(poz); setEdycja(false); } }}>Anuluj</button>
        </td>
      </tr>
    );
  }

  const czerw = poTerminie != null;
  return (
    <tr style={{ background: czerw ? "#FBECEA" : undefined, color: wplZaplacona(poz) ? C.szary : C.czarny }}
      title={czerw ? `Nie zapłacono — ${poTerminie} dni po dacie płatności` : undefined}>
      <td data-l="L.p." style={{ ...td, borderLeft: `4px solid ${czerw ? C.czerwony : "transparent"}` }}>{poz.lp ?? ""}</td>
      <td className="wpl-szer" data-l="Opis" style={{ ...td, whiteSpace: "normal", minWidth: 120 }}>{poz.opis || ""}</td>
      <td data-l="Numer FV" style={td}>
        <span style={{ display: "inline-block", padding: "1px 7px", borderRadius: 10, fontSize: 11, fontWeight: 700, background: stan.tlo, color: stan.kolor, marginRight: 6 }}>{wplJestFv(poz) ? "FV" : "Prognoza"}</span>
        {wplMaFv(poz) ? poz.nr_fv : wplJestFv(poz) ? <span style={{ color: C.szary, fontSize: 12 }} title="Faktura jest, ale jej numer nie został wpisany — Księgowość może go uzupełnić">nr nieuzupełniony</span> : ""}
      </td>
      <td data-l="Data wystawienia" style={td}>{fmtPL(poz.data_wystawienia) || "—"}</td>
      <td data-l="Data płatności" style={{ ...td, fontWeight: czerw ? 700 : 500, color: czerw ? C.czerwony : undefined }}>{fmtPL(poz.termin_platnosci) || <span style={{ color: C.zoltyDeep, fontWeight: 700 }}>brak daty</span>}</td>
      <td data-l="Netto [zł]" style={{ ...td, textAlign: "right" }}>{wplZl(wplNum(poz.netto), 2)}</td>
      <td data-l="Brutto [zł]" style={{ ...td, textAlign: "right", fontWeight: 600 }}>{wplZl(wplBrutto(poz, kontrakt), 2)}</td>
      <td data-l="Zapłacono" style={td}><Chip wariant={wplZaplacona(poz) ? "ok" : "neutral"} title={wplata ? `Oznaczono jako zapłacone ${wplDataCzas(wplata.kiedy)} — ${wplata.kto}` : undefined}>{wplZaplacona(poz) ? "TAK" : "NIE"}</Chip>
        {wplata && <div style={{ fontSize: 10.5, color: C.zielony, marginTop: 2, whiteSpace: "nowrap" }}>{wplDataCzas(wplata.kiedy).slice(0, 5)}</div>}</td>
      <td data-l="Zaawans." style={{ ...td, textAlign: "right", color: C.szary, fontSize: 12 }}>{narastajaco == null ? "—" : `${Math.round(narastajaco * 100)}%`}</td>
      <td className="wpl-akcje" style={td}>
        {mozeEdytowac && <button style={{ ...miniBtn, fontWeight: 700, borderColor: ks ? WPL_KTO.ks.kolor : WPL_KTO.pm.kolor, color: ks ? WPL_KTO.ks.kolor : WPL_KTO.pm.kolor }}
          onClick={() => setEdycja(true)} title={ks ? "Edytuj pozycję" : "Zmień prognozę"}>{ks ? "Edytuj" : "✎ Zmień prognozę"}</button>}{" "}
        {mozeEdytowac && <button style={{ ...miniBtn, color: C.czerwony }} onClick={() => onUsun(poz)} title={ks ? "Usuń pozycję" : "Usuń transzę (tylko bez FV i niezapłaconą) — pamiętaj, że transze muszą sumować się do wartości kontraktu"}>✕</button>}{" "}
        {onHistoria && <button style={miniBtn} onClick={() => onHistoria(poz)} title="Historia zmian">⟲</button>}
        {!mozeEdytowac && mojKontrakt && <span style={{ fontSize: 11.5, color: C.szary }} title="Po wystawieniu FV transzę prowadzi Księgowość">🔒 {wplZaplacona(poz) ? "zapłacona" : "jest FV"}</span>}
      </td>
    </tr>
  );
}

/* ---------- Kalendarz wpływów: co i kiedy ma wpłynąć ---------- */
const WPL_DNI_TYG = ["nd", "pn", "wt", "śr", "cz", "pt", "sb"];
function wplKalendarz(kontrakty, dzis) {
  const poz = [];
  for (const k of kontrakty) for (const p of k.pozycje || []) if (!wplZaplacona(p)) poz.push({ k, p, data: p.termin_platnosci || null, kwota: wplBrutto(p, k) || 0 });
  poz.sort((a, b) => (a.data || "9999").localeCompare(b.data || "9999") || a.k.nazwa.localeCompare(b.k.nazwa, "pl"));
  const pon = wplPoniedzialek(dzis);
  const grupy = [];
  const daj = (klucz, tytul, typ) => { let g = grupy.find((x) => x.klucz === klucz); if (!g) { g = { klucz, tytul, typ, poz: [], suma: 0 }; grupy.push(g); } return g; };
  for (const x of poz) {
    let g;
    if (!x.data) g = daj("~brak", "Bez daty — PM: wpisz prognozowaną datę", "brak");
    else if (x.data < dzis) g = daj("!po", "Po terminie — jeszcze nie wpłynęło", "po");
    else {
      const t = wplPoniedzialek(x.data);
      const kiedy = t === pon ? "Ten tydzień · " : t === wplDodajDni(pon, 7) ? "Następny tydzień · " : "";
      g = daj(t, `${kiedy}${wplEtykietaTygodnia(t)} · ${fmtPL(t).slice(0, 5)}–${fmtPL(wplDodajDni(t, 6))}`, "tydz");
    }
    g.poz.push(x); g.suma += x.kwota;
  }
  // Kolejność: po terminie → tygodnie rosnąco → bez daty (zawsze na końcu).
  const rz = (g) => (g.typ === "po" ? 0 : g.typ === "brak" ? 2 : 1);
  return grupy.sort((a, b) => rz(a) - rz(b) || (a.klucz < b.klucz ? -1 : a.klucz > b.klucz ? 1 : 0));
}

// Kto ma teraz ruch przy niezapłaconej transzy i co ma zrobić — wspólne dla widoku i eksportu.
function wplKtoDziala(p, dzis) {
  const data = p.termin_platnosci || null;
  const dni = data ? wplDni(dzis, data) : null;
  return wplMaFv(p)
    ? (dni == null ? ["ks", "wpisz datę płatności z FV"] : dni < 0 ? ["ks", `${-dni} dni po terminie — sprawdź wpłatę / monit`] : ["ks", "zaznacz „Zapłacono” po wpłacie"])
    : (dni == null ? ["pm", "wpisz prognozowaną datę"] : dni < 0 ? ["pm", `${-dni} dni po prognozie — zmień datę albo zgłoś FV do wystawienia`] : ["pm", "aktualizuj prognozę; FV wystawi Księgowość"]);
}

function KalendarzWplywow({ kontrakty, dzis, osobyMap, pmowieKontraktu, onOtworz }) {
  const grupy = React.useMemo(() => wplKalendarz(kontrakty, dzis), [kontrakty, dzis]);
  const pon = wplPoniedzialek(dzis);
  const th = { padding: "7px 10px", fontSize: 10.5, letterSpacing: 0.6, textTransform: "uppercase", color: C.szary, fontFamily: C.mono, textAlign: "left", borderBottom: `1px solid ${C.linia}`, whiteSpace: "nowrap", fontWeight: 600 };
  const td = { padding: "8px 10px", fontSize: 13, borderBottom: `1px solid ${C.linia}`, verticalAlign: "top" };
  if (grupy.length === 0) return <div style={{ ...card, color: C.szary, textAlign: "center" }}>Nic nie czeka na wpływ (dla wybranych filtrów).</div>;
  return grupy.map((g) => (
    <section key={g.klucz} style={{ ...card, padding: 0, overflow: "hidden", borderLeft: `6px solid ${g.typ === "po" ? C.czerwony : g.typ === "brak" ? C.zolty : g.klucz === pon ? C.zoltyDeep : C.linia}` }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 16px", flexWrap: "wrap" }}>
        <div style={{ fontWeight: 800, fontSize: 14.5, flex: "1 1 260px", color: g.typ === "po" ? C.czerwony : g.typ === "brak" ? C.zoltyDeep : C.czarny }}>{g.tytul}</div>
        <div style={{ fontWeight: 800, fontSize: 15 }}>{wplZl(g.suma)} zł <span style={{ fontSize: 11, fontWeight: 500, color: C.szary }}>brutto · {g.poz.length} poz.</span></div>
      </div>
      <div className="tabela-scroll-own" style={{ overflowX: "auto", padding: "0 16px 10px" }}>
        <table className="wpl-karty" style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead><tr><th style={th}>Data płatności</th><th style={th}>Kontrakt</th><th style={th}>Co</th><th style={{ ...th, textAlign: "right" }}>Brutto</th><th style={th}>PM</th><th style={th}>Kto teraz działa</th></tr></thead>
          <tbody>
            {g.poz.map(({ k, p, data, kwota }) => {
              const fv = wplMaFv(p);
              const dni = data ? wplDni(dzis, data) : null;
              const [kto, co] = wplKtoDziala(p, dzis);
              const K = WPL_KTO[kto];
              return (
                <tr key={p.id} style={{ background: dni != null && dni < 0 ? "#FBECEA" : undefined }}>
                  <td data-l="Data płatności" style={{ ...td, whiteSpace: "nowrap", fontFamily: C.mono }}>{data ? `${WPL_DNI_TYG[new Date(data + "T00:00:00Z").getUTCDay()]} ${fmtPL(data)}` : "—"}</td>
                  <td className="wpl-szer" data-l="Kontrakt" style={td}><a href="#" onClick={(e) => { e.preventDefault(); onOtworz(k); }} style={{ color: C.czarny, fontWeight: 700 }}>{k.nazwa}</a>{k.klient && <div style={{ fontSize: 11.5, color: C.szary }}>{k.klient}</div>}</td>
                  <td data-l="Co" style={td}><span style={{ fontWeight: 700, color: fv ? WPL_STAN.fv.kolor : WPL_STAN.prognoza.kolor }}>{fv ? `FV ${p.nr_fv}` : "Prognoza"}</span>{p.opis ? <span style={{ color: C.szary }}> · {p.opis}</span> : null}</td>
                  <td data-l="Brutto" style={{ ...td, textAlign: "right", fontWeight: 700, whiteSpace: "nowrap" }}>{wplZl(kwota, 2)} zł</td>
                  <td data-l="PM" style={{ ...td, fontSize: 12, color: C.szary }}>{pmowieKontraktu(k).map((i) => nazwaOsoby(osobyMap[i])).filter(Boolean).join(", ") || "—"}</td>
                  <td className="wpl-szer" data-l="Kto teraz działa" style={{ ...td, fontSize: 12 }}><span style={{ display: "inline-block", padding: "1px 7px", borderRadius: 10, background: K.tlo, color: K.kolor, fontWeight: 800, fontSize: 11, marginRight: 6, border: `1px solid ${K.kolor}` }}>{K.nazwa}</span><span style={{ color: C.szary }}>{co}</span></td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </section>
  ));
}

/* ---------- Widok główny ---------- */
function WidokWplywy({ profil, jestAdmin, email, onForm, onArchiwum, onCashflow, onKoordynacja, onAdmin, onWyloguj, pokazToast }) {
  const ksiegowo = mozeKsiegowac(profil);
  const rola = ksiegowo ? "ks" : "pm";
  const [ladowanie, setLadowanie] = React.useState(true);
  const [blad, setBlad] = React.useState("");
  const [kontrakty, setKontrakty] = React.useState([]);
  const [projekty, setProjekty] = React.useState([]);
  const [osoby, setOsoby] = React.useState([]);
  const [przypisania, setPrzypisania] = React.useState([]);
  const [filtr, setFiltr] = React.useState({ szukaj: "", strona: "", pm: "", rozliczone: false, moje: false, alerty: false });
  const [rozwiniete, setRozwiniete] = React.useState({});
  const [edytowanyKontrakt, setEdytowanyKontrakt] = React.useState(null);
  const [nowePozycje, setNowePozycje] = React.useState({});
  const [wplaty, setWplaty] = React.useState([]);
  const [pokazWplaty, setPokazWplaty] = React.useState(true);
  const [historia, setHistoria] = React.useState(null);
  const [tryb, setTryb] = React.useState(() => { try { return localStorage.getItem("wplywy_tryb2") || "kontrakty"; } catch { return "kontrakty"; } });
  React.useEffect(() => { try { localStorage.setItem("wplywy_tryb2", tryb); } catch { /* brak localStorage */ } }, [tryb]);
  const dzis = dzisISO();

  const wczytaj = React.useCallback(async () => {
    setLadowanie(true);
    try {
      const [k, p, o, pr] = await Promise.all([listaWplywow(), projektyDoWplywow(), osobyDoWplywow(), przypisaniaDoWplywow()]);
      setKontrakty(k); setProjekty(p); setOsoby(o); setPrzypisania(pr); setBlad("");
      // Lista „Ostatnie wpływy” jest dodatkiem — jej błąd nie blokuje modułu.
      ostatnieWplaty(WPL_DNI_WPLAT).then(setWplaty).catch((e) => { console.error(e); setWplaty([]); });
    } catch (e) {
      console.error(e);
      setBlad("Nie udało się wczytać wpływów. Odśwież stronę; jeśli problem wraca — daj znać administratorowi.");
    } finally {
      setLadowanie(false);
    }
  }, []);
  React.useEffect(() => { wczytaj(); }, [wczytaj]);

  const osobyMap = React.useMemo(() => Object.fromEntries(osoby.map((o) => [o.id, o])), [osoby]);
  const projMap = React.useMemo(() => Object.fromEntries(projekty.map((p) => [p.id, p])), [projekty]);
  const pmProjektow = React.useMemo(() => { const m = {}; for (const x of przypisania) (m[x.projekt_id] ||= []).push(x.uzytkownik); return m; }, [przypisania]);
  const pmowieKontraktu = React.useCallback((k) => {
    const ids = new Set(k.projekt_id ? pmProjektow[k.projekt_id] || [] : []);
    if (k.pm_id) ids.add(k.pm_id);
    return [...ids];
  }, [pmProjektow]);
  const jestPmKontraktu = React.useCallback((k) => pmowieKontraktu(k).includes(profil?.id), [pmowieKontraktu, profil]);

  const widoczne = React.useMemo(() => {
    const q = filtr.szukaj.trim().toLowerCase();
    return kontrakty.filter((k) => {
      if (!filtr.rozliczone && k.rozliczony) return false;
      if (filtr.strona && k.strona !== filtr.strona) return false;
      if (filtr.pm && !pmowieKontraktu(k).includes(filtr.pm)) return false;
      if (filtr.moje && !jestPmKontraktu(k)) return false;
      if (filtr.alerty && !wplAlertyKontraktu(k, dzis, projMap).liczba) return false;
      if (q && ![k.nazwa, k.klient, k.uwagi, ...(k.pozycje || []).map((p) => `${p.nr_fv || ""} ${p.opis || ""}`)].join(" ").toLowerCase().includes(q)) return false;
      return true;
    });
  }, [kontrakty, filtr, pmowieKontraktu, jestPmKontraktu, projMap, dzis]);

  const prz = React.useMemo(() => wplPrzekroj(widoczne, dzis), [widoczne, dzis]);
  const wplatyMap = React.useMemo(() => Object.fromEntries(wplaty.map((w) => [w.pozycja_id, w])), [wplaty]);
  // Ostatnie wpływy w obrębie widocznych kontraktów (filtry PM / strona / „tylko moje” działają).
  const listaWplat = React.useMemo(() => {
    const out = [];
    for (const k of widoczne) for (const p of k.pozycje || []) {
      const w = wplatyMap[p.id];
      if (w) out.push({ ...w, k, p });
    }
    return out.sort((a, b) => String(b.kiedy).localeCompare(String(a.kiedy)));
  }, [widoczne, wplatyMap]);
  const granicaChipu = Date.now() - WPL_DNI_CHIPU * 864e5;
  const pmowieWszyscy = React.useMemo(() => {
    const ids = new Set(); kontrakty.forEach((k) => pmowieKontraktu(k).forEach((i) => ids.add(i)));
    return [...ids].filter((i) => osobyMap[i]).sort((a, b) => nazwaOsoby(osobyMap[a]).localeCompare(nazwaOsoby(osobyMap[b]), "pl"));
  }, [kontrakty, pmowieKontraktu, osobyMap]);

  const bladZapisu = (e) => {
    console.error(e);
    const m = String(e?.message || e);
    pokazToast(/wplywy_kontrakty_projekt_uq|23505/i.test(m + (e?.code || "")) ? "Ta inwestycja ma już kontrakt — dodaj transze do istniejącego"
      : /Księgowość|uprawnie|row-level|42501/i.test(m) ? "Brak uprawnień: po wystawieniu FV transzę prowadzi Księgowość" : "Błąd zapisu: " + m);
  };
  async function zapiszKontrakt(k) {
    try { await zapiszKontraktWplywow(k); setEdytowanyKontrakt(null); pokazToast("Zapisano kontrakt"); await wczytaj(); }
    catch (e) { bladZapisu(e); }
  }
  async function usunKontrakt(k) {
    if (!window.confirm(`Usunąć kontrakt „${k.nazwa}” razem ze wszystkimi transzami (${(k.pozycje || []).length})? Zostaje ślad w historii zmian.`)) return;
    try { await usunKontraktWplywow(k.id); setEdytowanyKontrakt(null); pokazToast("Usunięto kontrakt"); await wczytaj(); }
    catch (e) { bladZapisu(e); }
  }
  async function zapiszPozycje(k, p) {
    try {
      await zapiszPozycjeWplywow({ ...p, kontrakt_id: k.id }, { tryb: ksiegowo ? "ksiegowosc" : "pm" });
      setNowePozycje((x) => ({ ...x, [k.id]: false }));
      pokazToast("Zapisano"); await wczytaj(); return true;
    } catch (e) { bladZapisu(e); return false; }
  }
  async function usunPozycje(p) {
    if (!window.confirm(`Usunąć transzę „${p.opis || p.nr_fv || "bez opisu"}”?`)) return;
    try { await usunPozycjeWplywow(p.id); pokazToast("Usunięto"); await wczytaj(); }
    catch (e) { bladZapisu(e); }
  }
  async function pokazHistorie(p, k) {
    try { setHistoria({ tytul: `${k.nazwa} — ${p.opis || p.nr_fv || "transza"}`, wpisy: await historiaWplywow(p.id) }); }
    catch (e) { console.error(e); pokazToast("Nie udało się wczytać historii"); }
  }
  const otworzKontrakt = (k) => { setTryb("kontrakty"); setFiltr((f) => ({ ...f, szukaj: k.nazwa })); setRozwiniete((r) => ({ ...r, [k.id]: true })); window.scrollTo({ top: 0, behavior: "smooth" }); };

  const sel = { ...inp, width: "auto", padding: "7px 9px", fontSize: 13 };
  const thM = { padding: "6px 6px", background: "#3A3A3A", color: "#FFF", fontFamily: C.mono, fontSize: 10, fontWeight: 400, whiteSpace: "nowrap", textAlign: "right", border: "1px solid #4A4A4A" };
  const tdM = { padding: "5px 6px", border: `1px solid ${C.linia}`, fontSize: 11, textAlign: "right", whiteSpace: "nowrap", fontFamily: C.mono };
  const thP = { padding: "8px 8px", fontFamily: C.mono, fontSize: 9.5, fontWeight: 400, letterSpacing: "0.08em", textTransform: "uppercase", color: C.szary, borderBottom: `1.5px solid ${C.czarny}`, textAlign: "left", whiteSpace: "nowrap", background: C.bialy, verticalAlign: "bottom" };
  // Nagłówek kolumny z dopiskiem, kto ją wypełnia.
  const kol = (t, kto, prawo) => (
    <th style={{ ...thP, textAlign: prawo ? "right" : "left" }}>
      {kto && <div style={{ fontSize: 8.5, fontWeight: 700, letterSpacing: "0.04em", color: kto === "pm" ? WPL_KTO.pm.kolor : kto === "ks" ? WPL_KTO.ks.kolor : C.szary2, marginBottom: 2 }}>
        {kto === "pm" ? "PM" : kto === "ks" ? "KSIĘGOWOŚĆ" : kto === "pmks" ? "PM → PO FV KSIĘG." : "AUTO"}
      </div>}
      {t}
    </th>
  );
  const fmtK = (v) => (v ? wplZl(v / 1000, 0) : "");
  const handlowiecW = jestHandlowiec(profil);
  const zakresRoli = jestAdmin
    ? "Jako administrator możesz edytować wszystko."
    : handlowiecW
      ? "Podgląd wpływów i prognoz (bez edycji). Transze prowadzą PM i Księgowość."
      : ksiegowo
      ? "Ty uzupełniasz: numer FV, datę wystawienia, datę płatności i kwotę wg faktury oraz „Zapłacono”. Transze bez numeru FV to prognozy PM — poprawiasz je tylko w razie potrzeby."
      : "Ty uzupełniasz: prognozę wpływu — datę płatności i kwotę netto transz bez faktury na swoich kontraktach. Gdy Księgowość wpisze numer FV, transzę prowadzi już ona (🔒).";

  return (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", background: C.jasny, minHeight: "100vh", color: C.czarny }}>
      <style>{globalCSS}</style>
      <PasekNawigacji aktywny="wplywy" jestAdmin={jestAdmin} email={email} onForm={onForm} onArchiwum={onArchiwum}
        onCashflow={onCashflow} onKoordynacja={onKoordynacja} onAdmin={onAdmin} onWyloguj={onWyloguj} />
      <main style={{ maxWidth: 1280, margin: "0 auto", padding: "28px 24px 80px" }}>
        <NaglowekEkranu
          eyebrow="Finanse"
          tytul="Wpływy od kontrahentów"
          sub="Jedna transza = jeden wiersz z datą płatności i kwotą. Bez numeru FV to prognoza PM, z numerem FV — faktura. Kwoty brutto, chyba że kolumna mówi „netto”."
          akcje={<>
            <button onClick={wczytaj} style={{ ...miniBtn, padding: "8px 14px", fontWeight: 600 }}>↻ Odśwież</button>
            <button onClick={() => { try { eksportWplywy(widoczne, osobyMap, pmowieKontraktu); } catch (e) { console.error(e); pokazToast("Nie udało się zbudować pliku XLSX"); } }}
              style={btnExcel} title="Eksport widocznych kontraktów (wg filtrów) w układzie dawnego pliku Excel">{ETYKIETA_EXCEL}</button>
            {ksiegowo && <button style={{ ...btnPrimary, padding: "9px 16px" }} onClick={() => setEdytowanyKontrakt({})}>+ Kontrakt</button>}
          </>}
        />

        <div style={{ ...card, padding: "12px 16px", fontSize: 13, lineHeight: 1.55, borderLeft: `6px solid ${ksiegowo && !jestAdmin ? WPL_KTO.ks.kolor : WPL_KTO.pm.kolor}` }}>
          <strong>{jestAdmin ? "Administrator" : ksiegowo ? "Księgowość" : handlowiecW ? "Handlowiec B2C" : "PM"}:</strong> {zakresRoli}
        </div>

        {edytowanyKontrakt && (
          <FormularzKontraktuWplywow kontrakt={edytowanyKontrakt} projekty={projekty} osoby={osoby}
            zajeteProjekty={Object.fromEntries(kontrakty.filter((x) => x.projekt_id).map((x) => [x.projekt_id, x.id]))}
            onZapisz={zapiszKontrakt} onAnuluj={() => setEdytowanyKontrakt(null)} onUsun={usunKontrakt} />
        )}

        {blad && <div style={{ ...card, borderColor: C.czerwony, color: C.czerwony }}>{blad}</div>}
        {ladowanie && <div style={{ color: C.szary, padding: 20 }}>Ładowanie…</div>}

        {!ladowanie && !blad && (<>
          <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 12, marginBottom: 16 }}>
            <KafelekKPI etykieta="Po terminie — nie wpłynęło" wartosc={wplZl(prz.kpi.poTerminie)} akcent={prz.kpi.poTerminie > 0 ? C.czerwony : undefined} podpis={`${prz.kpi.poTerminieN} transz z minioną datą płatności`} />
            <KafelekKPI etykieta="Do wpływu w 4 tygodnie" wartosc={wplZl(prz.kpi.za4tyg)} podpis="faktury + prognozy, od dziś" />
            <KafelekKPI etykieta="Bez daty płatności" wartosc={wplZl(prz.kpi.bezDaty)} akcent={prz.kpi.bezDaty > 0 ? C.zoltyDeep : undefined} podpis={`${prz.kpi.bezDatyN} transz — PM: wpisz prognozowaną datę`} />
          </div>

          <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", marginBottom: 14 }}>
            <div style={{ display: "flex", border: `1.5px solid ${C.czarny}`, borderRadius: 8, overflow: "hidden" }}>
              {[["kontrakty", "Kontrakty"], ["kalendarz", "Kalendarz wpływów"]].map(([v, t]) => (
                <button key={v} onClick={() => setTryb(v)} style={{ padding: "8px 16px", border: "none", cursor: "pointer", fontWeight: 700, fontSize: 13.5, background: tryb === v ? C.czarny : C.bialy, color: tryb === v ? C.zolty : C.czarny }}>{t}</button>
              ))}
            </div>
            <input style={{ ...inp, width: 220, padding: "7px 10px", fontSize: 13 }} placeholder="Szukaj: kontrakt, klient, nr FV…" value={filtr.szukaj} onChange={(e) => setFiltr((f) => ({ ...f, szukaj: e.target.value }))} />
            <select style={sel} value={filtr.pm} onChange={(e) => setFiltr((f) => ({ ...f, pm: e.target.value }))}><option value="">Każdy PM</option>{pmowieWszyscy.map((i) => <option key={i} value={i}>{nazwaOsoby(osobyMap[i])}</option>)}</select>
            <select style={sel} value={filtr.strona} onChange={(e) => setFiltr((f) => ({ ...f, strona: e.target.value }))}><option value="">Abyard / Mabudo / Urba</option>{WPL_STRONY.map((s) => <option key={s}>{s}</option>)}</select>
            {!ksiegowo && !handlowiecW && <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={filtr.moje} onChange={(e) => setFiltr((f) => ({ ...f, moje: e.target.checked }))} />Tylko moje</label>}
            <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={filtr.alerty} onChange={(e) => setFiltr((f) => ({ ...f, alerty: e.target.checked }))} />Tylko z alertami</label>
            <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={filtr.rozliczone} onChange={(e) => setFiltr((f) => ({ ...f, rozliczone: e.target.checked }))} />Pokaż rozliczone</label>
          </div>

          {tryb === "kalendarz" && <KalendarzWplywow kontrakty={widoczne} dzis={dzis} osobyMap={osobyMap} pmowieKontraktu={pmowieKontraktu} onOtworz={otworzKontrakt} />}

          {tryb === "kontrakty" && (<>
            <section style={card}>
              <div style={{ ...secTitle, display: "flex", alignItems: "center", gap: 10, cursor: "pointer" }} onClick={() => setPokazWplaty((x) => !x)}>
                <span><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>Ostatnie wpływy — oznaczone jako zapłacone w ostatnich {WPL_DNI_WPLAT} dniach</span>
                <span style={{ marginLeft: "auto", fontSize: 12, color: C.szary, fontWeight: 500 }}>{listaWplat.length ? `${listaWplat.length} · ${wplZl(listaWplat.reduce((s, x) => s + (wplBrutto(x.p, x.k) || 0), 0))} zł brutto` : ""} {pokazWplaty ? "▾" : "▸"}</span>
              </div>
              {pokazWplaty && (listaWplat.length === 0
                ? <div style={{ fontSize: 13, color: C.szary }}>Brak transz oznaczonych jako zapłacone w ostatnich {WPL_DNI_WPLAT} dniach.</div>
                : <div className="tabela-scroll-own" style={{ overflowX: "auto" }}>
                    <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 13 }}>
                      <thead><tr>{["Oznaczono", "Kontrakt", "Transza", "Brutto [zł]", "Oznaczył(a)"].map((h, i) => <th key={h} style={{ ...thP, textAlign: i === 3 ? "right" : "left" }}>{h}</th>)}</tr></thead>
                      <tbody>
                        {listaWplat.map((x) => (
                          <tr key={x.pozycja_id} style={{ borderTop: `1px solid ${C.linia}` }}>
                            <td style={{ padding: "6px 8px", whiteSpace: "nowrap", fontFamily: C.mono, fontSize: 12 }}>{wplDataCzas(x.kiedy)}</td>
                            <td style={{ padding: "6px 8px" }}><button style={{ background: "none", border: "none", padding: 0, cursor: "pointer", fontWeight: 700, textAlign: "left", color: C.czarny, textDecoration: "underline" }} onClick={() => otworzKontrakt(x.k)}>{x.k.nazwa}</button>{x.k.klient && <span style={{ color: C.szary }}> · {x.k.klient}</span>}</td>
                            <td style={{ padding: "6px 8px", color: C.szary }}>{[x.p.lp != null ? `${x.p.lp}.` : "", wplMaFv(x.p) ? x.p.nr_fv : "", x.p.opis || ""].filter(Boolean).join(" ")}</td>
                            <td style={{ padding: "6px 8px", textAlign: "right", fontWeight: 700, color: C.zielony, whiteSpace: "nowrap" }}>{wplZl(wplBrutto(x.p, x.k), 2)}</td>
                            <td style={{ padding: "6px 8px", whiteSpace: "nowrap" }}>{x.kto}</td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>)}
            </section>

            <section style={card}>
              <div style={secTitle}><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>Do wpływu w tygodniach — tys. zł brutto, bez zapłaconych</div>
              <div className="tabela-scroll-own" style={{ overflowX: "auto" }}>
                <table style={{ borderCollapse: "collapse", minWidth: "100%" }}>
                  <thead><tr>
                    <th style={{ ...thM, textAlign: "left", background: C.czarny, color: C.zolty, position: "sticky", left: 0 }}></th>
                    <th style={thM} title="Niezapłacone z datą przed pierwszym tygodniem tabeli">Zaległe</th>
                    {prz.tygodnie.map((t) => <th key={t} style={{ ...thM, background: t === prz.pon ? C.zoltyDeep : thM.background }} title={`od ${fmtPL(t)}`}>{wplEtykietaTygodnia(t)}<div style={{ fontSize: 8.5, opacity: 0.75 }}>{fmtPL(t).slice(0, 5)}</div></th>)}
                    <th style={thM}>Później</th>
                  </tr></thead>
                  <tbody>
                    {[["fv", "Faktury"], ["prognoza", "Prognozy PM"]].map(([r, t]) => (
                      <tr key={r}>
                        <td style={{ ...tdM, textAlign: "left", fontFamily: "inherit", fontWeight: 700, color: WPL_STAN[r].kolor, position: "sticky", left: 0, background: C.bialy }}>{t}</td>
                        <td style={{ ...tdM, background: prz.zalegle[r] ? "#FBECEA" : undefined }}>{fmtK(prz.zalegle[r])}</td>
                        {prz.kolumny.map((c, i) => <td key={i} style={{ ...tdM, background: c[r] ? WPL_STAN[r].tlo : undefined }}>{fmtK(c[r])}</td>)}
                        <td style={tdM}>{fmtK(prz.pozniej[r])}</td>
                      </tr>
                    ))}
                    <tr>
                      <td style={{ ...tdM, textAlign: "left", fontFamily: "inherit", fontWeight: 800, position: "sticky", left: 0, background: C.jasny }}>Razem</td>
                      <td style={{ ...tdM, fontWeight: 700, background: C.jasny }}>{fmtK(prz.zalegle.fv + prz.zalegle.prognoza)}</td>
                      {prz.kolumny.map((c, i) => <td key={i} style={{ ...tdM, fontWeight: 700, background: C.jasny }}>{fmtK(c.fv + c.prognoza)}</td>)}
                      <td style={{ ...tdM, fontWeight: 700, background: C.jasny }}>{fmtK(prz.pozniej.fv + prz.pozniej.prognoza)}</td>
                    </tr>
                  </tbody>
                </table>
              </div>
            </section>

            <div style={{ fontSize: 12, color: C.szary, margin: "0 0 10px" }}>{widoczne.length} z {kontrakty.length} kontraktów · kliknij kontrakt, aby zobaczyć transze</div>
            {widoczne.length === 0 && <div style={{ ...card, color: C.szary, textAlign: "center" }}>Brak kontraktów dla wybranych filtrów.</div>}

            {widoczne.map((k) => {
              const ps = wplPodsumowanieKontraktu(k);
              const al = wplAlertyKontraktu(k, dzis, projMap);
              const otw = !!rozwiniete[k.id];
              const moj = jestPmKontraktu(k);
              const st = WPL_STATUS[k.status] || { nazwa: k.status, kolor: C.linia };
              const wart = wplNum(k.wartosc_netto) || 0;
              let narast = 0;
              const ostWplata = (k.pozycje || []).map((p) => wplatyMap[p.id]).filter((w) => w && new Date(w.kiedy).getTime() >= granicaChipu)
                .sort((a, b) => String(b.kiedy).localeCompare(String(a.kiedy)))[0];
              return (
                <section key={k.id} style={{ ...card, padding: 0, overflow: "hidden", opacity: k.rozliczony ? 0.7 : 1 }}>
                  <div onClick={() => setRozwiniete((r) => ({ ...r, [k.id]: !r[k.id] }))}
                    className="wpl-kontrakt-nagl" style={{ display: "flex", alignItems: "center", gap: 14, padding: "13px 18px", cursor: "pointer", borderLeft: `8px solid ${st.kolor}`, flexWrap: "wrap" }}>
                    <span style={{ fontFamily: C.mono, color: C.szary }}>{otw ? "▾" : "▸"}</span>
                    <div style={{ flex: "1 1 260px", minWidth: 0 }}>
                      <div style={{ fontWeight: 800, fontSize: 15 }}>{k.nazwa}{k.klient && <span style={{ fontWeight: 600, color: C.szary }}> · {k.klient}</span>}</div>
                      <div style={{ fontSize: 12, color: C.szary, marginTop: 2 }}>
                        {k.strona} · {st.nazwa}{k.projekt_id ? "" : " · nazwa robocza"}
                        {pmowieKontraktu(k).length > 0 && ` · PM: ${pmowieKontraktu(k).map((i) => nazwaOsoby(osobyMap[i])).filter(Boolean).join(", ")}`}
                      </div>
                    </div>
                    <div className="wpl-kwoty" style={{ textAlign: "right", fontSize: 12, color: C.szary, lineHeight: 1.5 }}>
                      <div>Wartość netto: <strong style={{ color: C.czarny }}>{wplZl(ps.wartNetto)} zł</strong></div>
                      <div>Wpłynęło: <strong style={{ color: C.zielony }}>{wplZl(ps.zaplacono)} zł</strong>{ps.procZaplacono == null ? "" : ` (${Math.round(ps.procZaplacono * 100)}%)`} · pozostało: <strong style={{ color: C.czarny }}>{wplZl(ps.pozostalo)} zł</strong> <span title="Kwoty brutto; pozostało = wartość kontraktu brutto − wpłynęło">brutto</span></div>
                    </div>
                    <div style={{ display: "flex", gap: 6, flexWrap: "wrap" }}>
                      {al.liczbaPoTerminie > 0 && <Chip wariant="warn" title="Niezapłacone transze z minioną datą płatności">{al.liczbaPoTerminie} po terminie</Chip>}
                      {al.brakPrognozy && <Chip wariant="hold" title={al.brakPrognozy}>brak prognozy</Chip>}
                      {al.niepelne && <Chip wariant="hold" title={al.niepelne}>transze &lt; 100%</Chip>}
                      {wplZaawansowanie(k) && <Chip title={WPL_ROZLICZANIE.zaawansowanie}>wg zaawansowania</Chip>}
                      {ostWplata && <Chip wariant="ok" title={`Ostatnio oznaczono wpłatę ${wplDataCzas(ostWplata.kiedy)} — ${ostWplata.kto}`}>wpłynęło {wplDataCzas(ostWplata.kiedy).slice(0, 5)}</Chip>}
                      {ps.doRozliczenia && <Chip wariant="ok" title="Zapłacono całą wartość brutto — Księgowość może oznaczyć jako rozliczony">do rozliczenia</Chip>}
                      {k.rozliczony && <Chip>rozliczony</Chip>}
                      {moj && !ksiegowo && <Chip wariant="hold">mój</Chip>}
                    </div>
                    {ksiegowo && <button style={miniBtn} onClick={(e) => { e.stopPropagation(); setEdytowanyKontrakt(k); window.scrollTo({ top: 0, behavior: "smooth" }); }}>Edytuj kontrakt</button>}
                  </div>
                  {otw && (
                    <div style={{ padding: "0 18px 16px" }}>
                      {al.brakPrognozy && <div style={{ fontSize: 12.5, color: C.zoltyDeep, background: C.zoltyJasny, border: `1px solid ${C.zolty}`, borderRadius: 6, padding: "7px 10px", margin: "0 0 8px" }}>⚠ {al.brakPrognozy}</div>}
                      {al.niepelne && <div style={{ fontSize: 12.5, color: C.zoltyDeep, background: C.zoltyJasny, border: `1px solid ${C.zolty}`, borderRadius: 6, padding: "7px 10px", margin: "0 0 8px" }}>⚠ {al.niepelne}</div>}
                      {k.uwagi && <div style={{ fontSize: 12.5, color: C.szary, margin: "0 0 8px" }}>Uwagi: {k.uwagi}</div>}
                      <div className="tabela-scroll-own" style={{ overflowX: "auto" }}>
                        <table className="wpl-karty" style={{ borderCollapse: "collapse", width: "100%" }}>
                          <thead><tr>
                            {kol("L.p.")}{kol("Opis", "pm")}{kol("Numer FV", "ks")}{kol("Data wystawienia", "ks")}{kol("Data płatności", "pmks")}
                            {kol("Netto [zł]", "pmks", true)}{kol("Brutto [zł]", "auto", true)}{kol("Zapłacono", "ks")}{kol("Zaawans.", null, true)}
                            <th style={thP}></th>
                          </tr></thead>
                          <tbody>
                            {(k.pozycje || []).map((p) => {
                              narast += wplNum(p.netto) || 0;
                              return <WierszTranszy key={p.id} poz={p} kontrakt={k} rola={rola} mojKontrakt={moj} dzis={dzis}
                                poTerminie={al.poTerminie[p.id]} narastajaco={wart ? narast / wart : null} wplata={wplatyMap[p.id]}
                                onZapisz={(d) => zapiszPozycje(k, d)} onUsun={usunPozycje} onHistoria={ksiegowo ? (x) => pokazHistorie(x, k) : null} />;
                            })}
                            {nowePozycje[k.id] && (
                              <WierszTranszy nowa poz={{ lp: (k.pozycje || []).length + 1, status_zaplaty: "NIE" }} kontrakt={k} rola={rola} mojKontrakt={moj} dzis={dzis}
                                onZapisz={(d) => zapiszPozycje(k, d)} onUsun={() => {}} onAnulujNowa={() => setNowePozycje((x) => ({ ...x, [k.id]: false }))} />
                            )}
                            {(k.pozycje || []).length === 0 && !nowePozycje[k.id] && (
                              <tr><td colSpan={10} style={{ padding: 12, fontSize: 12.5, color: C.szary, fontStyle: "italic" }}>Brak transz.</td></tr>
                            )}
                          </tbody>
                        </table>
                      </div>
                      {(ksiegowo || moj) && !nowePozycje[k.id] && (
                        <button style={{ ...miniBtn, marginTop: 10, fontWeight: 700 }} onClick={() => setNowePozycje((x) => ({ ...x, [k.id]: true }))}>
                          + {ksiegowo ? "Transza" : "Prognoza wpływu (transza bez FV)"}
                        </button>
                      )}
                    </div>
                  )}
                </section>
              );
            })}
          </>)}
        </>)}

        {historia && (
          <div onClick={() => setHistoria(null)} style={{ position: "fixed", inset: 0, background: "rgba(0,0,0,0.45)", zIndex: 50, display: "flex", alignItems: "center", justifyContent: "center", padding: 20 }}>
            <div onClick={(e) => e.stopPropagation()} style={{ background: C.bialy, borderRadius: 10, padding: 22, maxWidth: 760, width: "100%", maxHeight: "80vh", overflowY: "auto" }}>
              <div style={secTitle}><span style={{ color: C.zolty, fontWeight: 700 }}>/ </span>Historia zmian</div>
              <div style={{ fontWeight: 700, marginBottom: 12 }}>{historia.tytul}</div>
              {historia.wpisy.length === 0 && <div style={{ color: C.szary }}>Brak wpisów.</div>}
              {historia.wpisy.map((h) => {
                const zmiany = h.operacja === "UPDATE" && h.stare && h.nowe
                  ? Object.keys(h.nowe).filter((x) => !["zaktualizowano", "zaktualizowal"].includes(x) && JSON.stringify(h.nowe[x]) !== JSON.stringify(h.stare[x]))
                  : [];
                return (
                  <div key={h.id} style={{ borderTop: `1px solid ${C.linia}`, padding: "8px 0", fontSize: 12.5 }}>
                    <strong>{new Date(h.kiedy).toLocaleString("pl-PL")}</strong> · {h.kto && osobyMap[h.kto] ? nazwaOsoby(osobyMap[h.kto]) : (h.kto ? "użytkownik" : "system/SQL")} · {({ INSERT: "utworzenie", UPDATE: "zmiana", DELETE: "usunięcie" })[h.operacja] || h.operacja}
                    {zmiany.length > 0 && (
                      <div style={{ fontFamily: C.mono, fontSize: 11, color: C.szary, marginTop: 4 }}>
                        {zmiany.map((x) => <div key={x}>{x}: {String(h.stare[x] ?? "—")} → <span style={{ color: C.czarny }}>{String(h.nowe[x] ?? "—")}</span></div>)}
                      </div>
                    )}
                  </div>
                );
              })}
              <button style={{ ...btnGhost, marginTop: 14 }} onClick={() => setHistoria(null)}>Zamknij</button>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

/* ===========================================================================
   NARADA — notatka z cotygodniowej narady Działu Realizacji (zakładka „Narada”).
   Zastępuje plik „NOTATKA ABYARD PREF.docx” na SharePoint.
   Dane stałe inwestycji (nazwa, PM, terminy, % zaawansowania, ostatni raport,
   wpływy) bierzemy z generatora; PM dopisuje datowane wpisy i aktualizuje
   kontraktowanie / uwagi. Zamknięcie narady zapisuje migawkę notatki (PDF).
   Schemat bazy: supabase/narada.sql.
   =========================================================================== */

const NAR_SEGMENTY = ["B2C", "B2B"];
const NAR_PILNE = "Pilne do zapłaty – warunkuje dalszą realizację prac";
// [klucz, etykieta, wielowierszowe]
const NAR_POLA = [
  ["opis", "Opis", false],
  ["inwestor", "Inwestor", false],
  ["kontrakt", "Kontrakt", true],
  ["kontrakt_mab", "Kontrakt MAB / Abyard", true],
  ["stan", "Stan", false],
  ["terminy", "Uwagi do terminów", true],
  ["pilne_zaplata", NAR_PILNE, true],
  ["kontraktowanie", "Kontraktowanie", true],
  ["uwagi", "Uwagi", true],
  ["opiekun", "Opiekun klienta", false],
];
const NAR_ODSWIEZANIE_MS = 20000; // tryb narady: zapasowe odświeżanie co 20 s (główne — na żywo, Realtime)

const narTs = (ts) => (ts ? new Date(ts).getTime() : 0);
const narDzienPL = (ts) => (ts ? new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date(ts)) : "");
const narTekst = (html) => (html ? htmlNaTekstAI(html).replace(/\*\*/g, "") : "");
const narNumer = (n) => (n ? `${n.numer}/${n.rok}` : "");
const narDniTyg = ["niedziela", "poniedziałek", "wtorek", "środa", "czwartek", "piątek", "sobota"];
const narDzienTyg = (iso) => (iso ? narDniTyg[new Date(iso + "T12:00:00Z").getUTCDay()] : "");

// Data zdarzenia wpisu do sortowania: pole „data”, a gdy puste (wpisy z importu
// notatki .docx) — pierwsza data w treści (DD.MM, DD.MM.RR, DD.MM.RRRR; brak roku =
// rok utworzenia wpisu). Bez żadnej daty — null (wpis dziedziczy datę poprzedniego).
const NAR_RX_DATA = /(?<![\d,])(\d{1,2})\.(\d{1,2})(?:\.(\d{4}|\d{2}))?(?![\d,])/g;
function narDataWpisu(w) {
  if (w.data) return w.data;
  const rokDom = Number((w.utworzono || "").slice(0, 4)) || new Date().getFullYear();
  for (const m of String(w.tresc || "").matchAll(NAR_RX_DATA)) {
    const d = Number(m[1]), mi = Number(m[2]);
    if (d < 1 || d > 31 || mi < 1 || mi > 12) continue;
    let rok = m[3] ? Number(m[3]) : rokDom;
    if (rok < 100) rok += 2000;
    const iso = (r) => `${r}-${String(mi).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
    // DD.MM bez roku, wypadające > 3 mies. po utworzeniu wpisu — to zeszły rok
    return !m[3] && w.utworzono && iso(rok) > wplDodajDni(String(w.utworzono).slice(0, 10), 92) ? iso(rok - 1) : iso(rok);
  }
  return null;
}
// Wpisy chronologicznie wg daty zdarzenia; przy równej dacie — kolejność dodania (lp).
// Import notatki dokładał sekcję „Uwagi” (starsze sprawy) za „Zaawansowaniem”, więc
// sama kolejność dodania pokazywała stare wpisy jako najnowsze.
function narSortujWpisy(wpisy) {
  let poprz = "";
  return wpisy
    .map((w, i) => { const k = narDataWpisu(w) || poprz; poprz = k; return { w, k, i }; })
    .sort((a, b) => (a.k < b.k ? -1 : a.k > b.k ? 1 : a.i - b.i))
    .map((o) => o.w);
}

// Najbliższa środa od dziś (włącznie) — domyślny termin nowej narady.
function narNajblizszaSroda(dzis) {
  const d = new Date(dzis + "T12:00:00Z");
  d.setUTCDate(d.getUTCDate() + ((3 - d.getUTCDay() + 7) % 7));
  return d.toISOString().slice(0, 10);
}

// Stan wpływów kontraktu do notatki (kwoty brutto).
//   null                 — nie wiadomo (moduł Wpływy się nie wczytał),
//   { brakKontraktu }    — inwestycja nie ma kontraktu w module Wpływy,
//   w pozostałych razach podział wartości kontraktu na: wpłynęło / FV do zapłaty /
//   prognozy PM / bez transz oraz ocena, czy prognozy są uzupełnione.
// Prognozy są „uzupełnione”, gdy jest prognoza NAJBLIŻSZEJ wpłaty:
//   – jest niezapłacona transza z datą od dziś (gdy z wartości kontraktu coś zostało
//     albo są transze bez daty),
//   – żadna prognoza PM (transza bez FV) nie ma daty w przeszłości — przeterminowana
//     prognoza to prognoza do aktualizacji, a nie zaległość klienta.
// Dalszych transz nie wymagamy z datą ani nie sprawdzamy pokrycia całej wartości —
// odległych terminów nie da się rzetelnie przewidzieć co do dnia.
function narWplywy(k, dzis) {
  if (k === undefined) return null;
  if (!k) return { brakKontraktu: true };
  const ps = wplPodsumowanieKontraktu(k);
  let fvKwota = 0, progKwota = 0, otwarte = 0, bezDaty = 0, maPrzyszla = false, najblizszy = null;
  let fvPoTermLiczba = 0, fvPoTermKwota = 0, progPoTermLiczba = 0, progPoTermKwota = 0;
  for (const p of k.pozycje || []) {
    if (wplZaplacona(p)) continue;
    const b = wplBrutto(p, k) || 0;
    const fv = wplJestFv(p);
    otwarte += b;
    if (fv) fvKwota += b; else progKwota += b;
    if (!p.termin_platnosci) { bezDaty++; continue; }
    if (p.termin_platnosci < dzis) {
      if (fv) { fvPoTermLiczba++; fvPoTermKwota += b; } else { progPoTermLiczba++; progPoTermKwota += b; }
    } else {
      maPrzyszla = true;
      if (!najblizszy || p.termin_platnosci < najblizszy.data) najblizszy = { data: p.termin_platnosci, kwota: b, fv };
    }
  }
  const bezTranszy = ps.wartBrutto > 0 ? Math.max(0, ps.wartBrutto - ps.zaplacono - otwarte) : 0;
  const rozliczony = !!k.rozliczony;
  const braki = [];
  if (!rozliczony) {
    if (progPoTermLiczba) braki.push(`${progPoTermLiczba} ${odmiana(progPoTermLiczba, ["prognoza przeterminowana", "prognozy przeterminowane", "prognoz przeterminowanych"])} (${wplZl(progPoTermKwota)} zł)`);
    const brak = wplBrakPrognozy(k, dzis);
    if (brak) braki.push(brak.krotko);
  }
  return {
    wartBrutto: ps.wartBrutto, zaplacono: ps.zaplacono, procZaplacono: ps.procZaplacono,
    fvKwota, progKwota, bezTranszy, zaawansowanie: wplZaawansowanie(k),
    fvPoTermLiczba, fvPoTermKwota, progPoTermLiczba, progPoTermKwota,
    // zgodność wstecz (migawki): łączna liczba/kwota transz po terminie
    poTermLiczba: fvPoTermLiczba + progPoTermLiczba, poTermKwota: fvPoTermKwota + progPoTermKwota,
    najblizszy, rozliczony, braki, prognozyOk: !braki.length,
  };
}

// Wpływy jako części zdania: [{ t, alarm }] — alarm = na czerwono.
function narWplywyCzesci(w) {
  if (!w) return [];
  if (w.brakKontraktu) return [{ t: "brak kontraktu w module Wpływy" }];
  if (w.rozliczony) return [{ t: "kontrakt rozliczony" }];
  const cz = [];
  if (w.braki) cz.push(w.prognozyOk ? { t: "prognozy uzupełnione", ok: true } : { t: `PROGNOZY DO UZUPEŁNIENIA: ${w.braki.join("; ")}`, alarm: true });
  cz.push({ t: `wpłynęło ${wplZl(w.zaplacono)} z ${wplZl(w.wartBrutto)} zł brutto${w.procZaplacono != null ? ` (${Math.round(w.procZaplacono * 100)}%)` : ""}` });
  const fvPo = w.fvPoTermLiczba ?? w.poTermLiczba;
  if (fvPo) cz.push({ t: `FV po terminie: ${fvPo} ${odmiana(fvPo, ["transza", "transze", "transz"])}, ${wplZl(w.fvPoTermKwota ?? w.poTermKwota)} zł`, alarm: true });
  if (w.najblizszy) cz.push({ t: `najbliższy wpływ: ${fmtPL(w.najblizszy.data)} – ${wplZl(w.najblizszy.kwota)} zł (${w.najblizszy.fv ? "FV" : "prognoza"})` });
  else if (!w.braki) cz.push({ t: "brak prognozy najbliższego wpływu", alarm: true });
  return cz;
}

// Zestawienie prognoz wpływów dla inwestycji omawianych na naradzie.
function narPrognozy(pozycje) {
  const zKontr = pozycje.filter((x) => x.wplywy && !x.wplywy.brakKontraktu && !x.wplywy.rozliczony && x.wplywy.braki);
  return {
    zKontr,
    ok: zKontr.filter((x) => x.wplywy.prognozyOk),
    doUzup: zKontr.filter((x) => !x.wplywy.prognozyOk),
    fvPo: zKontr.filter((x) => x.wplywy.fvPoTermLiczba > 0),
    bezKontraktu: pozycje.filter((x) => x.wplywy?.brakKontraktu),
    znane: pozycje.some((x) => x.wplywy),
  };
}

// Pasek podziału wartości kontraktu (kolory jak w module Wpływy).
const NAR_WPL_CZESCI = [
  ["zaplacono", "Wpłynęło", C.zielony],
  ["fvKwota", "FV do zapłaty", WPL_STAN.fv.kolor],
  ["progKwota", "Prognozy PM", WPL_STAN.prognoza.kolor],
  ["bezTranszy", "Bez transz", C.czerwony],
];
// Przy rozliczeniu wg zaawansowania reszta wartości to „przyszłe płatności” (nie brak).
const NAR_WPL_PRZYSZLE = ["bezTranszy", "Przyszłe płatności", "#B9B4A9"];
const narWplCzesci = (w) => (w.zaawansowanie ? NAR_WPL_CZESCI.map((c) => (c[0] === "bezTranszy" ? NAR_WPL_PRZYSZLE : c)) : NAR_WPL_CZESCI);

// Blok „Wpływy od kontrahenta” na karcie i w trybie narady.
function NarWplywyBlok({ w, duzy }) {
  const fs = duzy ? 16 : 13;
  const et = { fontFamily: C.mono, fontSize: duzy ? 10.5 : 9, letterSpacing: "0.1em", textTransform: "uppercase", color: C.szary };
  if (!w) return null;
  if (w.brakKontraktu) {
    return <div><div style={et}>Wpływy od kontrahenta</div><div style={{ marginTop: 3, color: C.szary, fontStyle: "italic", fontSize: fs }}>Brak kontraktu w module Wpływy.</div></div>;
  }
  if (w.rozliczony) {
    return <div><div style={et}>Wpływy od kontrahenta</div><div style={{ marginTop: 5 }}><Chip wariant="ok">kontrakt rozliczony</Chip></div></div>;
  }
  const czesci = narWplCzesci(w);
  const alarmBez = !w.zaawansowanie;
  const suma = czesci.reduce((s, [k]) => s + (w[k] || 0), 0) || 1;
  const fvPo = w.fvPoTermLiczba ?? w.poTermLiczba;
  return (
    <div style={{ fontSize: fs }}>
      <div style={{ display: "flex", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={et}>Wpływy od kontrahenta (brutto)</span>
        {w.braki && <Chip wariant={w.prognozyOk ? "ok" : "warn"}>{w.prognozyOk ? "prognozy uzupełnione" : "prognozy do uzupełnienia"}</Chip>}
      </div>
      <div role="img" aria-label={`Wpłynęło ${Math.round((w.procZaplacono || 0) * 100)}% wartości kontraktu`}
        style={{ display: "flex", height: duzy ? 16 : 11, borderRadius: 4, overflow: "hidden", background: C.jasny, marginTop: 7, maxWidth: duzy ? 760 : 640 }}>
        {czesci.map(([k, , kolor]) => (w[k] > 0 ? (
          <div key={k} style={{ width: `${(w[k] / suma) * 100}%`, background: k === "bezTranszy" && alarmBez ? `repeating-linear-gradient(45deg, ${kolor} 0 4px, #F3C9C3 4px 8px)` : kolor, opacity: k === "progKwota" ? 0.75 : 1 }} />
        ) : null))}
      </div>
      <div style={{ display: "flex", flexWrap: "wrap", gap: duzy ? "4px 20px" : "3px 16px", marginTop: 6, fontSize: duzy ? 14 : 12 }}>
        {czesci.map(([k, et2, kolor]) => (w[k] > 0 || k === "zaplacono" ? (
          <span key={k} style={{ display: "inline-flex", alignItems: "center", gap: 6, color: k === "bezTranszy" && alarmBez ? C.czerwony : C.czarny, fontWeight: k === "bezTranszy" && alarmBez ? 700 : 400 }}>
            <span style={{ width: 9, height: 9, borderRadius: 2, background: kolor, flexShrink: 0 }} />
            {et2}: <strong>{wplZl(w[k])}</strong>{k === "zaplacono" && w.procZaplacono != null ? ` (${Math.round(w.procZaplacono * 100)}%)` : ""}
          </span>
        ) : null))}
        <span style={{ color: C.szary }}>wartość: {wplZl(w.wartBrutto)} zł</span>
      </div>
      <div style={{ marginTop: 6, display: "flex", flexDirection: "column", gap: 3 }}>
        {w.braki && w.braki.length > 0 && (
          <div style={{ color: C.czerwony, fontWeight: 700 }}>⚠ PM: {w.braki.join(" · ")}</div>
        )}
        {fvPo > 0 && <div style={{ color: C.czerwony, fontWeight: 700 }}>FV po terminie: {fvPo} {odmiana(fvPo, ["transza", "transze", "transz"])}, {wplZl(w.fvPoTermKwota ?? w.poTermKwota)} zł</div>}
        {w.najblizszy && <div>Najbliższy wpływ: <strong>{fmtPL(w.najblizszy.data)}</strong> – {wplZl(w.najblizszy.kwota)} zł ({w.najblizszy.fv ? "FV" : "prognoza"})</div>}
      </div>
    </div>
  );
}

// Granica „nowe od ostatniej narady”: chwila zamknięcia ostatniej zamkniętej narady.
function narGranica(narady) {
  let g = null;
  for (const n of narady || []) if (n.zamknieta && n.zamknieto && (!g || n.zamknieto > g)) g = n.zamknieto;
  return g;
}

// Składa całą notatkę z danych bazy. Wynik jest też MIGAWKĄ zapisywaną przy
// zamknięciu narady — PDF i tryb narady pracują wyłącznie na tym obiekcie.
function narZloz(dane, naglowek, granica, dzis) {
  const { karty, wpisy, projekty, przypisania, uzytkownicy, terminy, raporty, kontrakty } = dane;
  const ustaleniaMap = {};
  for (const u of dane.ustalenia || []) (ustaleniaMap[u.projekt_id] ||= []).push(u);
  const uzytMap = Object.fromEntries(uzytkownicy.map((u) => [u.id, u]));
  const kartaMap = Object.fromEntries(karty.map((k) => [k.projekt_id, k]));
  const pmMap = {};
  for (const x of przypisania) (pmMap[x.projekt_id] ||= []).push(x.uzytkownik);
  const wpisyMap = {};
  for (const w of wpisy) (wpisyMap[w.projekt_id] ||= []).push(w);
  // kontrakty === null: moduł Wpływy się nie wczytał — wtedy nie oceniamy wpływów wcale.
  const kontraktMap = Object.fromEntries((kontrakty || []).filter((k) => k.projekt_id).map((k) => [k.projekt_id, k]));
  const gr = narTs(granica);
  const nazwa = (id) => (id && uzytMap[id] ? nazwaOsoby(uzytMap[id]) : "");

  // Ostatnia zmiana zrobiona przez człowieka (import ma autor / zaktualizowal = null).
  const aktOsoby = {};
  const notuj = (kto, ts) => { if (kto && narTs(ts) > narTs(aktOsoby[kto])) aktOsoby[kto] = ts; };

  const pozycja = (p) => {
    const karta = kartaMap[p.id] || null;
    let akt = null, aktKto = null;
    const ws = narSortujWpisy(wpisyMap[p.id] || []).map((w) => {
      const kto = w.zaktualizowal || w.autor;
      const ts = w.zaktualizowano || w.utworzono;
      if (kto && narTs(ts) > narTs(akt)) { akt = ts; aktKto = kto; }
      notuj(kto, ts);
      return { id: w.id, data: w.data, tresc: w.tresc, autor: w.autor, autorNazwa: nazwa(w.autor), utworzono: w.utworzono, nowy: narTs(w.utworzono) > gr };
    });
    if (karta?.zaktualizowal) {
      notuj(karta.zaktualizowal, karta.zaktualizowano);
      if (narTs(karta.zaktualizowano) > narTs(akt)) { akt = karta.zaktualizowano; aktKto = karta.zaktualizowal; }
    }
    const r = raporty[p.id];
    const t = terminy[p.id] || {};
    const pmIds = pmMap[p.id] || [];
    return {
      projekt_id: p.id, nazwa: p.nazwa, wstrzymana: !!p.wstrzymana,
      pmIds, pmowie: pmIds.map(nazwa).filter(Boolean).sort((a, b) => a.localeCompare(b, "pl")),
      segment: karta?.segment || null, kolejnosc: karta?.kolejnosc ?? null,
      karta: Object.fromEntries(NAR_POLA.map(([k]) => [k, karta?.[k] || ""])),
      maKarte: !!karta,
      wpisy: ws,
      start: t.start || null,
      koniec: p.termin_zakonczenia || t.koniec || null,
      proc: r ? sredniPostep(r.harmonogram) : null,
      raport: r ? {
        numer: r.numer, data: r.data_opracowania || r.okres_do || null,
        podsumowanie: (r.podsumowanie || "").trim(), opoznienia: narTekst(r.opoznienia),
        status: statusZRaportu(r).kod,
      } : null,
      wplywy: kontrakty ? narWplywy(kontraktMap[p.id] ?? null, dzis) : null,
      ustalenia: (ustaleniaMap[p.id] || []).map((u) => ({
        id: u.id, tresc: u.tresc, autor: u.autor, autorNazwa: nazwa(u.autor), utworzono: u.utworzono,
        status: u.status, przyczyna: u.przyczyna || "", rozliczono: u.rozliczono, rozliczylNazwa: nazwa(u.rozliczyl),
        nowe: narTs(u.utworzono) > gr, rozliczoneTeraz: !!u.rozliczono && narTs(u.rozliczono) > gr,
      })),
      aktualizacja: akt, aktualizacjaKto: nazwa(aktKto),
      aktualna: narTs(akt) > gr,
      kartaZmieniona: !!(karta?.zaktualizowal && narTs(karta.zaktualizowano) > gr),
    };
  };

  const wszystkie = projekty.map(pozycja);
  const sortuj = (a, b) => (a.kolejnosc ?? 9999) - (b.kolejnosc ?? 9999) || a.nazwa.localeCompare(b.nazwa, "pl");
  const segmenty = NAR_SEGMENTY.map((kod) => ({ kod, pozycje: wszystkie.filter((x) => x.segment === kod).sort(sortuj) }));
  const naNaradzie = segmenty.flatMap((s) => s.pozycje);

  // „Zapisy aktualne na dzień” — każdy PM inwestycji omawianych na naradzie.
  const pmNarady = new Set(naNaradzie.flatMap((x) => x.pmIds));
  const osoby = [...pmNarady].filter((id) => uzytMap[id])
    .map((id) => ({ osoba: nazwa(id), data: aktOsoby[id] || null, aktualne: narTs(aktOsoby[id]) > gr }))
    .sort((a, b) => a.osoba.localeCompare(b.osoba, "pl"));

  const ktoProwadzi = wszystkie
    .map((x) => ({ nazwa: x.nazwa, pmowie: x.pmowie, start: x.start, koniec: x.koniec, wstrzymana: x.wstrzymana }))
    .sort((a, b) => a.nazwa.localeCompare(b.nazwa, "pl"));

  return {
    wersja: 1,
    naglowek: {
      rok: naglowek.rok, numer: naglowek.numer, data: naglowek.data,
      uczestnicy: naglowek.uczestnicy || "", do_wiadomosci: naglowek.do_wiadomosci || "",
      obecni: naglowek.obecni ?? null, dopisani: naglowek.dopisani || [],
    },
    granica: granica || null,
    wygenerowano: new Date().toISOString(),
    segmenty,
    nieprzydzielone: wszystkie.filter((x) => !NAR_SEGMENTY.includes(x.segment)).sort(sortuj),
    osoby,
    ktoProwadzi,
  };
}

/* ---------- PDF notatki ---------- */

function narPdfInformacje(x) {
  const { szary, zoltyDeep, czerwony } = PDF_KOL;
  const st = [];
  const linia = (etyk, wart, extra = {}) => {
    if (!wart) return;
    st.push({ text: [{ text: `${etyk}: `, bold: true }, { text: String(wart), ...extra }], margin: [0, 0, 0, 2] });
  };
  const blok = (etyk, wart) => {
    if (!wart) return;
    st.push({ text: `${etyk}:`, bold: true, margin: [0, 4, 0, 1] });
    String(wart).split("\n").filter((l) => l.trim()).forEach((l) => st.push({ text: l, margin: [0, 0, 0, 1] }));
  };
  linia("Opis", x.karta.opis);
  linia("Inwestor", x.karta.inwestor);
  linia("Kontrakt", x.karta.kontrakt.replace(/\n/g, "; "));
  linia("Kontrakt MAB/Abyard", x.karta.kontrakt_mab.replace(/\n/g, "; "));
  linia("PM", x.pmowie.join(", ") || "—");
  linia("Stan", x.karta.stan);
  if (x.wstrzymana) st.push({ text: "INWESTYCJA WSTRZYMANA", font: "Mono", fontSize: 7.5, color: zoltyDeep, margin: [0, 0, 0, 2] });

  // Dane z generatora (raporty / wpływy) — w notatce oznaczone jako automatyczne.
  const auto = [];
  auto.push({ text: [{ text: "Terminy (z raportów): ", bold: true }, `rozpoczęcie ${fmtPL(x.start) || "—"}, zakończenie ${fmtPL(x.koniec) || "—"}`] });
  if (x.raport) {
    auto.push({ text: [
      { text: "Zaawansowanie: ", bold: true },
      `${x.proc == null ? "—" : x.proc + "%"} (raport nr ${x.raport.numer}${x.raport.data ? ` z ${fmtPL(x.raport.data)}` : ""}) · `,
      { text: x.raport.status === "zagrozenie" ? "zagrożenie terminu" : "termin niezagrożony", color: x.raport.status === "zagrozenie" ? czerwony : PDF_KOL.zielony, bold: true },
    ] });
    if (x.raport.podsumowanie) auto.push({ text: [{ text: "Podsumowanie raportu: ", bold: true }, x.raport.podsumowanie] });
    if (x.raport.opoznienia) auto.push({ text: [{ text: "Opóźnienia (raport): ", bold: true }, x.raport.opoznienia] });
  } else {
    auto.push({ text: "Brak raportu z budowy w generatorze.", italics: true, color: szary });
  }
  if (x.wplywy) auto.push({ text: [{ text: "Wpływy: ", bold: true }, ...narWplywyCzesci(x.wplywy).flatMap((c, k) => [k > 0 ? " · " : "", c.alarm ? { text: c.t, color: czerwony, bold: true } : c.ok ? { text: c.t, color: PDF_KOL.zielony, bold: true } : c.t])] });
  st.push({ unbreakable: true, table: { widths: [2, "*"], body: [[
    { text: "", fillColor: PDF_KOL.zolty, border: [false, false, false, false] },
    { stack: auto, fontSize: 8.5, fillColor: "#FFF8EC", margin: [6, 4, 6, 4], border: [false, false, false, false] },
  ]] }, layout: "noBorders", margin: [0, 4, 0, 4] });

  blok("Uwagi do terminów", x.karta.terminy);
  if (x.wpisy.length) {
    st.push({ text: "Zaawansowanie / stan:", bold: true, margin: [0, 4, 0, 1] });
    for (const w of x.wpisy) {
      st.push({ text: [w.data ? `${fmtPL(w.data)} – ` : "", w.tresc], bold: w.nowy, margin: [0, 0, 0, 1] });
    }
  }
  if (x.karta.pilne_zaplata) {
    st.push({ table: { widths: [2, "*"], body: [[
      { text: "", fillColor: czerwony, border: [false, false, false, false] },
      { stack: [
        { text: NAR_PILNE.toUpperCase(), font: "Mono", fontSize: 7, color: czerwony, characterSpacing: 0.4, margin: [0, 0, 0, 2] },
        ...x.karta.pilne_zaplata.split("\n").filter((l) => l.trim()).map((l) => ({ text: l, bold: true, color: czerwony })),
      ], fillColor: "#FBECEA", margin: [6, 4, 6, 4], border: [false, false, false, false] },
    ]] }, layout: "noBorders", margin: [0, 4, 0, 2] });
  }
  const ustPdf = (x.ustalenia || []).filter((u) => u.status !== "wykonane" || u.rozliczoneTeraz);
  if (ustPdf.length) {
    st.push({ text: "Ustalenia w trakcie narady:", bold: true, margin: [0, 4, 0, 1] });
    for (const u of ustPdf) {
      const wyk = u.status === "wykonane", nie = u.status === "niewykonane";
      st.push({ text: [
        { text: u.tresc, bold: u.nowe && !wyk, color: wyk ? szary : PDF_KOL.ink, decoration: wyk ? "lineThrough" : undefined },
        { text: ` (${u.autorNazwa || "—"}, ${fmtPL(narDzienPL(u.utworzono))})`, fontSize: 7.5, color: szary },
        wyk ? { text: `  WYKONANO ${fmtPL(narDzienPL(u.rozliczono))}`, font: "Mono", fontSize: 7, color: PDF_KOL.zielony } : "",
        nie ? { text: `  NIE WYKONANO ${fmtPL(narDzienPL(u.rozliczono))}`, font: "Mono", fontSize: 7, color: czerwony } : "",
      ], margin: [0, 0, 0, 1] });
      if (nie && u.przyczyna) st.push({ text: [{ text: "Przyczyna / nowe ustalenia: ", bold: true }, u.przyczyna], color: czerwony, fontSize: 8, margin: [10, 0, 0, 2] });
    }
  }
  blok("Kontraktowanie", x.karta.kontraktowanie);
  blok("Uwagi", x.karta.uwagi);
  linia("Opiekun klienta", x.karta.opiekun);
  return st;
}

function narDocDefinition(n, { robocza }) {
  const { ink, zolty, zoltyDeep, szary, szary2, czerwony, zielony, linia } = PDF_KOL;
  const h = n.naglowek;
  const content = [];
  content.push({ columns: [
    { text: [{ text: "/ ", color: zolty, bold: true }, { text: "ABYARD · NOTATKA Z NARADY", color: zoltyDeep }], font: "Mono", fontSize: 9, characterSpacing: 1.2 },
    { text: `Kraków, ${fmtPL(h.data)} r.`, alignment: "right", fontSize: 10 },
  ] });
  content.push({ text: `Notatka ze spotkania nr ${h.numer}/${h.rok}`, font: "RobotoBlack", fontSize: 20, margin: [0, 10, 0, 2] });
  if (robocza) content.push({ text: "WERSJA ROBOCZA — narada nie została jeszcze zamknięta", font: "Mono", fontSize: 8, color: czerwony, margin: [0, 0, 0, 4] });
  content.push({ text: `Wygenerowano z generatora raportów ${wplDataCzas(n.wygenerowano)}${n.granica ? ` · pogrubiono wpisy dodane po poprzedniej naradzie (${wplDataCzas(n.granica)})` : ""}`, fontSize: 7.5, color: szary2, margin: [0, 0, 0, 10] });

  const dwieKol = [];
  const obec = narObecnosc(h);
  dwieKol.push(obec ? { stack: [
    { text: `Obecni (${obec.obecni.length}):`, bold: true }, { text: obec.obecni.join(", ") || "—", margin: [0, 2, 0, 0] },
    ...(obec.nieobecni.length ? [{ text: `Nieobecni (${obec.nieobecni.length}):`, bold: true, margin: [0, 5, 0, 0] }, { text: obec.nieobecni.join(", "), margin: [0, 2, 0, 0], color: szary }] : []),
  ], width: "*" } : { stack: [{ text: "Uczestnicy:", bold: true }, { text: h.uczestnicy || "—", margin: [0, 2, 0, 0] }], width: "*" });
  dwieKol.push({ stack: [{ text: "Do wiadomości:", bold: true }, { text: (h.do_wiadomosci || "—").split("\n").filter(Boolean).join(", "), margin: [0, 2, 0, 0] }], width: 170 });
  content.push({ columns: dwieKol, columnGap: 18, fontSize: 9 });

  const sekcja = (tytul) => ({ headlineLevel: 1, stack: overlineStack(tytul), margin: [0, 16, 0, 8] });
  const thS = (t) => ({ text: t, font: "Mono", fontSize: 7.5, color: "#FFFFFF", fillColor: ink, characterSpacing: 0.6, margin: [3, 3, 3, 3] });
  const siatka = { hLineColor: () => linia, vLineColor: () => linia, hLineWidth: () => 0.6, vLineWidth: () => 0.6, paddingLeft: () => 5, paddingRight: () => 5, paddingTop: () => 3, paddingBottom: () => 3 };

  if (n.osoby.length) {
    content.push(sekcja("Zapisy aktualne na dzień"));
    content.push({ table: { headerRows: 1, widths: [22, "*", 110], body: [
      [thS("LP"), thS("IMIĘ I NAZWISKO"), thS("AKTUALIZACJA")],
      ...n.osoby.map((o, i) => [
        { text: String(i + 1), alignment: "center" }, o.osoba,
        { text: o.data ? fmtPL(narDzienPL(o.data)) : "brak wpisów", color: o.aktualne ? ink : czerwony },
      ]),
    ] }, layout: siatka, fontSize: 9 });
  }

  const pilne = n.segmenty.flatMap((s) => s.pozycje).filter((x) => x.karta.pilne_zaplata);
  if (pilne.length) {
    content.push(sekcja("Pilne do zapłaty"));
    content.push({ text: "Płatności, od których zależy dalsza realizacja prac.", fontSize: 8, color: szary, margin: [0, 0, 0, 4] });
    content.push({ table: { headerRows: 1, widths: [130, 92, "*"], body: [
      [thS("INWESTYCJA"), thS("PM"), thS("CO I DLACZEGO")],
      ...pilne.map((x) => [
        { text: x.nazwa, bold: true },
        { text: x.pmowie.join(", ") || "—" },
        { text: x.karta.pilne_zaplata, color: czerwony, bold: true },
      ]),
    ] }, layout: siatka, fontSize: 8.5 });
  }

  const prog = narPrognozy(n.segmenty.flatMap((s) => s.pozycje));
  if (prog.zKontr.length) {
    content.push(sekcja("Wpływy — stan prognoz"));
    content.push({ text: [
      { text: `Prognozy uzupełnione: ${prog.ok.length} z ${prog.zKontr.length} kontraktów`, bold: true, color: prog.doUzup.length ? czerwony : zielony },
      prog.fvPo.length ? { text: ` · FV po terminie: ${prog.fvPo.length} ${odmiana(prog.fvPo.length, ["kontrakt", "kontrakty", "kontraktów"])}, ${wplZl(prog.fvPo.reduce((a, x) => a + x.wplywy.fvPoTermKwota, 0))} zł brutto`, color: czerwony } : "",
    ], fontSize: 9, margin: [0, 0, 0, 6] });
    content.push({ table: { headerRows: 1, dontBreakRows: true, widths: ["*", 66, 50, 66, 130], body: [
      [thS("INWESTYCJA / PM"), thS("WPŁYNĘŁO"), thS("FV PO TERM."), thS("NAJBLIŻSZY WPŁYW"), thS("PROGNOZY")],
      ...[...prog.doUzup, ...prog.ok].map((x) => {
        const w = x.wplywy;
        return [
          { stack: [{ text: x.nazwa, bold: true }, { text: x.pmowie.join(", ") || "brak PM", fontSize: 7.5, color: x.pmowie.length ? szary : czerwony, margin: [0, 1, 0, 0] }] },
          { text: `${wplZl(w.zaplacono)} (${Math.round((w.procZaplacono || 0) * 100)}%)`, alignment: "right" },
          { text: w.fvPoTermLiczba ? wplZl(w.fvPoTermKwota) : "—", alignment: "right", color: w.fvPoTermLiczba ? czerwony : ink, bold: !!w.fvPoTermLiczba },
          { text: w.najblizszy ? `${fmtPL(w.najblizszy.data)}\n${wplZl(w.najblizszy.kwota)} (${w.najblizszy.fv ? "FV" : "progn."})` : "—" },
          w.prognozyOk ? { text: "uzupełnione", color: zielony, bold: true } : { text: w.braki.join("; "), color: czerwony, bold: true },
        ];
      }),
    ] }, layout: siatka, fontSize: 8 });
    if (prog.bezKontraktu.length) content.push({ text: `Bez kontraktu w module Wpływy: ${prog.bezKontraktu.map((x) => x.nazwa).join(", ")}.`, fontSize: 7.5, color: szary, margin: [0, 4, 0, 0] });
    content.push({ text: "Kwoty brutto w zł. Prognozy uzupełnione = jest prognoza najbliższej wpłaty (transza z datą od dnia narady) i żadna prognoza nie jest przeterminowana.", fontSize: 7, color: szary2, margin: [0, 2, 0, 0] });
  }

  for (const s of n.segmenty) {
    if (!s.pozycje.length) continue;
    content.push(sekcja(`Inwestycje ${s.kod}`));
    content.push({ table: { headerRows: 1, widths: [20, 118, "*"], body: [
      [thS("LP"), thS("NAZWA PROJEKTU"), thS("INFORMACJE")],
      ...s.pozycje.map((x, i) => [
        { text: String(i + 1), alignment: "center", bold: true },
        { stack: [
          { text: x.nazwa.replace(/_/g, "_\u200B"), bold: true, fontSize: 9 },
          ...(x.karta.inwestor ? [{ text: x.karta.inwestor, fontSize: 8, color: szary, margin: [0, 2, 0, 0] }] : []),
          { text: x.aktualna ? `aktualizacja ${fmtPL(narDzienPL(x.aktualizacja))}` : "bez aktualizacji od poprzedniej narady", font: "Mono", fontSize: 6.5, color: x.aktualna ? zielony : czerwony, margin: [0, 4, 0, 0] },
        ] },
        { stack: narPdfInformacje(x), fontSize: 8.5 },
      ]),
    ] }, layout: siatka });
  }


  content.push(sekcja("Kto prowadzi"));
  content.push({ table: { headerRows: 1, widths: ["*", 150, 62, 62], body: [
    [thS("INWESTYCJA"), thS("KTO PROWADZI"), thS("ROZPOCZĘCIE"), thS("ZAKOŃCZENIE")],
    ...n.ktoProwadzi.map((k) => [
      { text: k.nazwa + (k.wstrzymana ? " (wstrzymana)" : "") },
      { text: k.pmowie.join("\n") || "—", color: k.pmowie.length ? ink : czerwony },
      { text: fmtPL(k.start) || "—", alignment: "center" },
      { text: fmtPL(k.koniec) || "—", alignment: "center" },
    ]),
  ] }, layout: siatka, fontSize: 8.5 });

  const marginesGora = 40;
  return {
    pageSize: "A4",
    pageMargins: [40, marginesGora, 40, 44],
    defaultStyle: { font: "Roboto", fontSize: 9.5, color: ink, lineHeight: 1.2 },
    content,
    pageBreakBefore: (cur) => {
      if (cur.headlineLevel !== 1 || !cur.startPosition) return false;
      return (marginesGora + cur.startPosition.pageInnerHeight) - cur.startPosition.top < 90;
    },
    footer: (cur, total) => ({ text: `NOTATKA NR ${h.numer}/${h.rok} · ${cur} / ${total}`, alignment: "center", font: "Mono", fontSize: 7, color: szary2, margin: [0, 14, 0, 0] }),
  };
}

// Lista obecności. `uczestnicy` to tekst (osoby po przecinku / w wierszach),
// `obecni` = zaznaczeni (null — obecności jeszcze nie sprawdzano),
// `dopisani` = osoby dopisane tylko do tej narady (nie przechodzą na kolejną).
const narUczestnicy = (t) => (t || "").split(/[,\n;]/).map((x) => x.trim()).filter(Boolean);
function narObecnosc(h) {
  if (!Array.isArray(h.obecni)) return null;
  const ob = new Set(h.obecni);
  const wszyscy = [...narUczestnicy(h.uczestnicy), ...(h.dopisani || [])];
  return { obecni: wszyscy.filter((o) => ob.has(o)), nieobecni: wszyscy.filter((o) => !ob.has(o)) };
}

async function narPobierzPdf(notatka, { robocza }) {
  const pdfMake = await zaladujPdfmake();
  const h = notatka.naglowek;
  pdfMake.createPdf(narDocDefinition(notatka, { robocza })).download(`Notatka_z_narady_${h.numer}_${h.rok}${robocza ? "_robocza" : ""}.pdf`);
}

/* ---------- Komponenty ---------- */

// Uczestnicy z zaznaczaniem obecności i dopisywaniem osób (admin, otwarta narada).
// Bez `onZapisz` — tylko odczyt.
function NarObecnosc({ h, duzy, onZapisz }) {
  const zH = () => ({ obecni: Array.isArray(h.obecni) ? h.obecni : null, dopisani: h.dopisani || [] });
  const [st, setSt] = React.useState(zH);
  const [nowa, setNowa] = React.useState(null);
  const wToku = React.useRef(0);
  const klucz = JSON.stringify([h.obecni, h.dopisani]);
  React.useEffect(() => { if (wToku.current === 0) setSt(zH()); }, [klucz]); // eslint-disable-line
  const lista = narUczestnicy(h.uczestnicy);
  const fs = duzy ? 18 : 13.5;

  if (!onZapisz) {
    const ob = narObecnosc(h);
    if (!ob) return <div style={{ fontSize: fs, lineHeight: 1.5 }}>{[h.uczestnicy, ...(h.dopisani || [])].filter(Boolean).join(", ") || "—"}</div>;
    return (
      <div style={{ fontSize: fs, lineHeight: 1.5 }}>
        <div><strong>Obecni ({ob.obecni.length}):</strong> {ob.obecni.join(", ") || "—"}</div>
        {ob.nieobecni.length > 0 && <div style={{ color: C.szary }}><strong>Nieobecni ({ob.nieobecni.length}):</strong> {ob.nieobecni.join(", ")}</div>}
      </div>
    );
  }

  const zapisz = async (nowy) => {
    setSt(nowy); wToku.current += 1;
    try { await onZapisz({ obecni: nowy.obecni, dopisani: nowy.dopisani }); } finally { wToku.current -= 1; }
  };
  const obSet = new Set(st.obecni || []);
  const przelacz = (o) => {
    const n = new Set(obSet); n.has(o) ? n.delete(o) : n.add(o);
    zapisz({ ...st, obecni: [...n] });
  };
  const dodaj = () => {
    const o = (nowa || "").trim();
    if (!o) return;
    setNowa(null);
    if (lista.includes(o) || st.dopisani.includes(o)) { if (!obSet.has(o)) przelacz(o); return; }
    zapisz({ obecni: [...obSet, o], dopisani: [...st.dopisani, o] });
  };
  const usun = (o) => zapisz({ obecni: [...obSet].filter((x) => x !== o), dopisani: st.dopisani.filter((x) => x !== o) });
  const wszyscy = [...lista, ...st.dopisani];
  const ileOb = wszyscy.filter((o) => obSet.has(o)).length;
  const male = { ...miniBtn, fontSize: duzy ? 12 : 11, padding: "3px 8px" };
  const wiersz = (o, dop) => (
    <div key={(dop ? "d:" : "u:") + o} style={{ display: "flex", alignItems: "center", gap: 6 }}>
      <label style={{ display: "flex", alignItems: "center", gap: duzy ? 10 : 8, cursor: "pointer", fontSize: fs, lineHeight: 1.35, color: obSet.has(o) ? C.czarny : C.szary }}>
        <input type="checkbox" checked={obSet.has(o)} onChange={() => przelacz(o)} style={{ width: duzy ? 20 : 16, height: duzy ? 20 : 16, accentColor: C.zielony, cursor: "pointer", flexShrink: 0 }} />
        <span>{o}{dop && <span style={{ fontFamily: C.mono, fontSize: duzy ? 11 : 10, color: C.szary }}> · dopisany</span>}</span>
      </label>
      {dop && <button style={{ ...male, color: C.czerwony, padding: "1px 6px" }} title="Usuń z listy" aria-label={`Usuń ${o}`} onClick={() => usun(o)}>✕</button>}
    </div>
  );
  return (
    <div>
      <div style={{ display: "flex", alignItems: "center", gap: 8, flexWrap: "wrap", marginBottom: 8 }}>
        <span style={{ fontFamily: C.mono, fontSize: duzy ? 12 : 11, color: C.szary }}>
          {st.obecni == null ? "Obecność niesprawdzona" : `Obecni: ${ileOb} z ${wszyscy.length}`}
        </span>
        {ileOb < wszyscy.length && <button style={male} onClick={() => zapisz({ ...st, obecni: wszyscy })}>Zaznacz wszystkich</button>}
      </div>
      <div style={{ display: "flex", flexDirection: "column", gap: duzy ? 6 : 4 }}>
        {lista.map((o) => wiersz(o, false))}
        {st.dopisani.map((o) => wiersz(o, true))}
      </div>
      {nowa == null ? (
        <button style={{ ...male, marginTop: 10 }} onClick={() => setNowa("")}>+ Dopisz osobę</button>
      ) : (
        <div style={{ display: "flex", gap: 6, marginTop: 10, alignItems: "center" }}>
          <input value={nowa} autoFocus aria-label="Imię i nazwisko" onChange={(e) => setNowa(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter") dodaj(); if (e.key === "Escape") setNowa(null); }}
            style={{ ...inp, fontSize: duzy ? 16 : 13, padding: "6px 10px", maxWidth: 280 }} />
          <button style={{ ...btnPrimary, padding: "7px 14px" }} disabled={!nowa.trim()} onClick={dodaj}>Dodaj</button>
          <button style={{ ...btnGhost, padding: "6px 12px" }} onClick={() => setNowa(null)}>Anuluj</button>
        </div>
      )}
    </div>
  );
}

// „Ustalenia w trakcie narady”: dodawanie (przycisk), rozliczanie na kolejnej
// naradzie (Wykonano → archiwum; Nie wykonano → opcjonalna przyczyna / nowe
// ustalenia). `ust` = uprawnienia i akcje z WidokNarada; bez akcji — tylko odczyt.
function NarUstalenia({ x, duzy, ust }) {
  const [nowe, setNowe] = React.useState(null);        // tekst nowego ustalenia
  const [edycja, setEdycja] = React.useState(null);     // { id, tresc }
  const [nieWyk, setNieWyk] = React.useState(null);     // { id, przyczyna }
  const [archiwum, setArchiwum] = React.useState(false);
  const [zapis, setZapis] = React.useState(false);
  const lista = x.ustalenia || [];
  const aktywne = lista.filter((u) => u.status !== "wykonane");
  const zarch = lista.filter((u) => u.status === "wykonane").sort((a, b) => narTs(b.rozliczono) - narTs(a.rozliczono));
  const akcje = !!ust?.onRozlicz;
  const mozeDodac = akcje && ust.mozeEdytowac(x);
  // Rozlicza admin; PM inwestycji tylko ustalenia, które sam wpisał (wpis admina — tylko admin).
  const mozeRozliczyc = (u) => akcje && (ust.jestAdmin || (u.autor === ust.mojeId && x.pmIds.includes(ust.mojeId)));
  const mozeZmienic = (u) => akcje && (ust.jestAdmin || (u.autor === ust.mojeId && u.nowe));
  if (!lista.length && !mozeDodac) return null;

  const rob = async (fn, po) => { setZapis(true); try { if (await fn()) po(); } finally { setZapis(false); } };
  const fs = duzy ? 16 : 13.5;
  const male = { ...miniBtn, fontSize: duzy ? 12 : 11, padding: "3px 8px" };
  const ikona = { ...male, fontWeight: 700, fontSize: duzy ? 14 : 13, lineHeight: 1, padding: duzy ? "4px 8px" : "3px 7px" };
  const meta = (u) => `${u.autorNazwa || "—"} · ${fmtPL(narDzienPL(u.utworzono))}`;
  const ta2 = { ...ta, minHeight: 60, fontSize: 13 };

  return (
    <div style={{ marginTop: duzy ? 18 : 14 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <span style={{ fontFamily: C.mono, fontSize: duzy ? 11 : 10, letterSpacing: "0.1em", textTransform: "uppercase", color: C.zoltyDeep || C.zolty }}>/ Ustalenia w trakcie narady</span>
        {mozeDodac && nowe == null && <button style={male} onClick={() => setNowe("")}>+ Ustalenie</button>}
      </div>
      {nowe != null && (
        <div style={{ display: "flex", flexDirection: "column", gap: 6, marginBottom: 8 }}>
          <textarea value={nowe} autoFocus onChange={(e) => setNowe(e.target.value)} style={ta2} aria-label="Treść ustalenia" />
          <div style={{ display: "flex", gap: 8, alignItems: "center" }}>
            <button style={btnPrimary} disabled={zapis || !nowe.trim()} onClick={() => rob(() => ust.onDodaj(x, nowe.trim()), () => setNowe(null))}>Zapisz</button>
            <button style={btnGhost} onClick={() => setNowe(null)}>Anuluj</button>
            <span style={{ fontSize: 12, color: C.szary }}>Wpisuje: <strong>{ust.mojaNazwa || "—"}</strong></span>
          </div>
        </div>
      )}
      {aktywne.length === 0 && nowe == null && <div style={{ fontSize: 12.5, color: C.szary, fontStyle: "italic" }}>Brak otwartych ustaleń.</div>}
      <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
        {aktywne.map((u) => {
          const nie = u.status === "niewykonane";
          return (
            <div key={u.id} style={{ borderLeft: `3px solid ${nie ? C.czerwony : C.grafit}`, background: nie ? "#FBECEA" : "#F4F2EE", borderRadius: 6, padding: duzy ? "10px 14px" : "8px 12px" }}>
              {edycja?.id === u.id ? (
                <div style={{ display: "flex", flexDirection: "column", gap: 6 }}>
                  <textarea value={edycja.tresc} autoFocus onChange={(e) => setEdycja({ ...edycja, tresc: e.target.value })} style={ta2} />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button style={btnPrimary} disabled={zapis || !edycja.tresc.trim()} onClick={() => rob(() => ust.onZmien(x, u, { tresc: edycja.tresc.trim() }), () => setEdycja(null))}>Zapisz</button>
                    <button style={btnGhost} onClick={() => setEdycja(null)}>Anuluj</button>
                  </div>
                </div>
              ) : (
                <div style={{ fontSize: fs, lineHeight: 1.45, whiteSpace: "pre-wrap", fontWeight: u.nowe ? 700 : 400 }}>{u.tresc}</div>
              )}
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, flexWrap: "wrap", marginTop: 5 }}>
                <span style={{ fontFamily: C.mono, fontSize: duzy ? 11.5 : 10.5, color: C.szary }}>
                  {meta(u)}
                  {nie && <span style={{ color: C.czerwony, fontWeight: 700 }}> · nie wykonano {fmtPL(narDzienPL(u.rozliczono))}</span>}
                </span>
                {edycja?.id !== u.id && nieWyk?.id !== u.id && (
                  <span style={{ display: "flex", gap: 6 }}>
                    {mozeRozliczyc(u) && <button style={{ ...ikona, color: C.bialy, background: C.zielony, borderColor: C.zielony }} disabled={zapis} title="Wykonano — do archiwum" aria-label="Wykonano"
                      onClick={() => rob(() => ust.onRozlicz(x, u, { status: "wykonane", przyczyna: u.przyczyna || null }), () => {})}>✓</button>}
                    {mozeRozliczyc(u) && <button style={{ ...ikona, color: C.bialy, background: C.czerwony, borderColor: C.czerwony, marginRight: mozeZmienic(u) ? 10 : 0 }} disabled={zapis} title="Nie wykonano" aria-label="Nie wykonano"
                      onClick={() => setNieWyk({ id: u.id, przyczyna: u.przyczyna || "" })}>✗</button>}
                    {mozeZmienic(u) && <button style={male} title="Popraw treść" onClick={() => setEdycja({ id: u.id, tresc: u.tresc })}>✎</button>}
                    {mozeZmienic(u) && <button style={{ ...male, color: C.czerwony }} title="Usuń" disabled={zapis} onClick={() => rob(() => ust.onUsun(x, u), () => {})}>✕</button>}
                  </span>
                )}
              </div>
              {nie && u.przyczyna && nieWyk?.id !== u.id && (
                <div style={{ marginTop: 6, fontSize: fs - 1, whiteSpace: "pre-wrap" }}><strong>Przyczyna / nowe ustalenia:</strong> {u.przyczyna}</div>
              )}
              {nieWyk?.id === u.id && (
                <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
                  <span style={{ ...lbl, color: C.czerwony }}>Przyczyna / nowe ustalenia (opcjonalnie)</span>
                  <textarea value={nieWyk.przyczyna} autoFocus onChange={(e) => setNieWyk({ ...nieWyk, przyczyna: e.target.value })} style={{ ...ta2, borderColor: C.czerwony }} />
                  <div style={{ display: "flex", gap: 8 }}>
                    <button style={btnPrimary} disabled={zapis} onClick={() => rob(() => ust.onRozlicz(x, u, { status: "niewykonane", przyczyna: nieWyk.przyczyna.trim() || null }), () => setNieWyk(null))}>Zapisz: nie wykonano</button>
                    <button style={btnGhost} onClick={() => setNieWyk(null)}>Anuluj</button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>
      {zarch.length > 0 && (
        <div style={{ marginTop: 8 }}>
          <button style={{ ...male, color: C.szary }} onClick={() => setArchiwum((a) => !a)}>{archiwum ? "Ukryj wykonane" : `Wykonane (${zarch.length})`}</button>
          {archiwum && (
            <div style={{ display: "flex", flexDirection: "column", gap: 6, marginTop: 6 }}>
              {zarch.map((u) => (
                <div key={u.id} style={{ opacity: 0.55, borderLeft: `3px solid ${C.linia}`, padding: "4px 10px", fontSize: fs - 1 }}>
                  <div style={{ whiteSpace: "pre-wrap", textDecoration: "line-through" }}>{u.tresc}</div>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 8, alignItems: "center" }}>
                    <span style={{ fontFamily: C.mono, fontSize: 10.5, color: C.szary }}>{meta(u)} · wykonano {fmtPL(narDzienPL(u.rozliczono))}{u.rozliczylNazwa ? ` (${u.rozliczylNazwa})` : ""}</span>
                    {akcje && ust.jestAdmin && <button style={male} disabled={zapis} title="Przywróć do otwartych" onClick={() => rob(() => ust.onRozlicz(x, u, { status: "otwarte" }), () => {})}>↺</button>}
                  </div>
                </div>
              ))}
            </div>
          )}
        </div>
      )}
    </div>
  );
}

// Czerwony pasek „Pilne do zapłaty” (karta, tryb narady).
function NarPilne({ tekst, duzy, akcja }) {
  return (
    <div style={{ background: "#FBECEA", borderLeft: `4px solid ${C.czerwony}`, padding: duzy ? "12px 18px" : "9px 14px", borderRadius: duzy ? 8 : 6 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 8, marginBottom: 3 }}>
        <span style={{ fontFamily: C.mono, fontSize: duzy ? 11 : 9.5, letterSpacing: "0.1em", textTransform: "uppercase", color: C.czerwony }}>● {NAR_PILNE}</span>
        {akcja}
      </div>
      <div style={{ whiteSpace: "pre-wrap", fontWeight: 700, color: C.czerwony, fontSize: duzy ? 17 : 13.5, lineHeight: 1.4 }}>{tekst}</div>
    </div>
  );
}

// Wiersz „Z generatora”: zaawansowanie, terminy, raport, wpływy.
function NarAuto({ x, duzy }) {
  const fs = duzy ? 15 : 12.5;
  const et = { fontFamily: C.mono, fontSize: duzy ? 10.5 : 9, letterSpacing: "0.1em", textTransform: "uppercase", color: C.szary };
  return (
    <div style={{ display: "flex", flexWrap: "wrap", gap: duzy ? "14px 30px" : "10px 22px", alignItems: "flex-start", fontSize: fs }}>
      <div><div style={et}>Zaawansowanie</div>
        <div style={{ marginTop: 5 }}><PasekPostepu proc={x.proc} etykieta={x.raport ? `raport nr ${x.raport.numer}` : "brak raportu"} szer={duzy ? 190 : 140} /></div></div>
      <div><div style={et}>Rozpoczęcie</div><div style={{ fontWeight: 700, marginTop: 3 }}>{fmtPL(x.start) || "—"}</div></div>
      <div><div style={et}>Zakończenie</div><div style={{ fontWeight: 700, marginTop: 3 }}>{fmtPL(x.koniec) || "—"}</div></div>
      {x.raport && (
        <div><div style={et}>Ostatni raport</div>
          <div style={{ marginTop: 3, display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
            <span>{x.raport.data ? fmtPL(x.raport.data) : "—"}</span>
            <Chip wariant={x.raport.status === "zagrozenie" ? "warn" : "ok"}>{x.raport.status === "zagrozenie" ? "zagrożenie terminu" : "termin niezagrożony"}</Chip>
          </div></div>
      )}
      {x.wplywy && (
        <div style={{ flexBasis: "100%", borderTop: `1px dashed ${C.linia}`, paddingTop: duzy ? 12 : 9 }}><NarWplywyBlok w={x.wplywy} duzy={duzy} /></div>
      )}
    </div>
  );
}

// Zestawienie „Wpływy — stan prognoz” (ekran i tryb narady).
function NarPrognozy({ pozycje, duzy, linki }) {
  const p = narPrognozy(pozycje);
  if (!p.znane) return null;
  const fs = duzy ? 17 : 13.5;
  const nazwa = (x) => (linki ? <a href={`#nar-${x.projekt_id}`} style={{ color: "inherit" }}>{x.nazwa}</a> : x.nazwa);
  return (
    <div style={{ fontSize: fs }}>
      <div style={{ display: "flex", alignItems: "baseline", gap: 14, flexWrap: "wrap", marginBottom: 10 }}>
        <span style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontWeight: 900, fontSize: duzy ? 40 : 28, color: p.doUzup.length ? C.czerwony : C.zielony }}>
          {p.ok.length}<span style={{ color: C.szary2, fontWeight: 400 }}> / {p.zKontr.length}</span>
        </span>
        <span>kontraktów z uzupełnionymi prognozami</span>
        {p.fvPo.length > 0 && <Chip wariant="warn">FV po terminie: {p.fvPo.length} · {wplZl(p.fvPo.reduce((a, x) => a + x.wplywy.fvPoTermKwota, 0))} zł</Chip>}
      </div>
      {p.doUzup.length > 0 ? (
        <table style={{ width: "100%", borderCollapse: "collapse" }}>
          <tbody>
            {p.doUzup.map((x) => (
              <tr key={x.projekt_id} style={{ borderTop: `1px solid ${C.jasny}`, verticalAlign: "top" }}>
                <td style={{ padding: "6px 8px 6px 0", fontWeight: 700, whiteSpace: "nowrap" }}>{nazwa(x)}</td>
                <td style={{ padding: "6px 8px", color: x.pmowie.length ? C.szary : C.czerwony, whiteSpace: "nowrap" }}>{x.pmowie.join(", ") || "brak PM"}</td>
                <td style={{ padding: "6px 0 6px 8px", color: C.czerwony }}>{x.wplywy.braki.join(" · ")}</td>
              </tr>
            ))}
          </tbody>
        </table>
      ) : p.zKontr.length > 0 && <div style={{ color: C.zielony, fontWeight: 700 }}>Wszystkie prognozy uzupełnione.</div>}
      {p.bezKontraktu.length > 0 && (
        <div style={{ fontSize: duzy ? 14 : 12, color: C.szary, marginTop: 8 }}>Bez kontraktu w module Wpływy: {p.bezKontraktu.map((x) => x.nazwa).join(", ")}.</div>
      )}
    </div>
  );
}

function NarWpis({ w, duzy, mozeZmienic, onZmien, onUsun }) {
  const [edycja, setEdycja] = React.useState(null);
  if (edycja) {
    return (
      <div style={{ display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start", padding: "6px 0" }}>
        <input type="date" value={edycja.data || ""} onChange={(e) => setEdycja({ ...edycja, data: e.target.value })} style={{ ...inp, width: 150, padding: "6px 8px", fontSize: 13 }} />
        <textarea value={edycja.tresc} onChange={(e) => setEdycja({ ...edycja, tresc: e.target.value })} style={{ ...inp, flex: 1, minWidth: 220, minHeight: 60, fontSize: 13 }} />
        <div style={{ display: "flex", gap: 6 }}>
          <button style={{ ...miniBtn, background: C.zolty, borderColor: C.zolty, fontWeight: 700 }} disabled={!edycja.tresc.trim()}
            onClick={async () => { if (await onZmien(w, edycja)) setEdycja(null); }}>Zapisz</button>
          <button style={miniBtn} onClick={() => setEdycja(null)}>Anuluj</button>
        </div>
      </div>
    );
  }
  return (
    <div style={{ display: "flex", gap: 10, alignItems: "baseline", padding: duzy ? "5px 0 5px 12px" : "3px 0 3px 10px", borderLeft: `3px solid ${w.nowy ? C.zolty : "transparent"}`, background: w.nowy ? "#FFFBF0" : "transparent" }}>
      <div style={{ flex: 1, fontSize: duzy ? 17 : 13.5, lineHeight: 1.45, fontWeight: w.nowy ? 700 : 400, whiteSpace: "pre-wrap" }}>
        {w.data && <span style={{ fontFamily: C.mono, fontSize: duzy ? 14 : 11.5, color: C.zoltyDeep, marginRight: 8, fontWeight: 700 }}>{fmtPL(w.data)}</span>}
        {w.tresc}
        {w.nowy && w.autorNazwa && !duzy && <span style={{ fontFamily: C.mono, fontSize: 10, color: C.szary2, fontWeight: 400, marginLeft: 8 }}>· {w.autorNazwa}</span>}
      </div>
      {mozeZmienic && !duzy && (
        <span style={{ display: "flex", gap: 4, flexShrink: 0 }}>
          <button title="Popraw wpis" style={{ ...miniBtn, padding: "2px 8px" }} onClick={() => setEdycja({ data: w.data || "", tresc: w.tresc })}>✎</button>
          <button title="Usuń wpis" style={{ ...miniBtn, padding: "2px 8px", color: C.czerwony }} onClick={() => onUsun(w)}>✕</button>
        </span>
      )}
    </div>
  );
}

// Lista wpisów: nowe zawsze widoczne, starsze zwinięte do `pokazStarsze` ostatnich.
function NarWpisy({ wpisy, duzy, pokazStarsze = 4, mozeZmienicWpis, onZmien, onUsun }) {
  const [wszystkie, setWszystkie] = React.useState(false);
  const stare = wpisy.filter((w) => !w.nowy);
  const ukryte = wszystkie ? 0 : Math.max(0, stare.length - pokazStarsze);
  const idUkrytych = new Set(stare.slice(0, ukryte).map((w) => w.id));
  const widoczne = wpisy.filter((w) => !idUkrytych.has(w.id));
  if (!wpisy.length) return <div style={{ color: C.szary, fontStyle: "italic", fontSize: duzy ? 16 : 13 }}>Brak wpisów.</div>;
  return (
    <div>
      {(ukryte > 0 || (wszystkie && stare.length > pokazStarsze)) && (
        <button onClick={() => setWszystkie((v) => !v)} style={{ ...miniBtn, marginBottom: 6, fontSize: duzy ? 13 : 11.5 }}>
          {wszystkie ? "Zwiń starsze wpisy" : `Pokaż wcześniejsze wpisy (${ukryte})`}
        </button>
      )}
      {widoczne.map((w) => (
        <NarWpis key={w.id} w={w} duzy={duzy} mozeZmienic={mozeZmienicWpis && mozeZmienicWpis(w)} onZmien={onZmien} onUsun={onUsun} />
      ))}
    </div>
  );
}

function NarKarta({ x, lp, mozeEdytowac, mozeWpisywac = mozeEdytowac, jestAdmin, mojeId, ust, onZapiszKarte, onDodajWpis, onZmienWpis, onUsunWpis, onHistoria }) {
  const [edycja, setEdycja] = React.useState(null);
  const [nowy, setNowy] = React.useState({ data: dzisPL(), tresc: "" });
  const [zapis, setZapis] = React.useState(false);
  const [pilne, setPilne] = React.useState(null); // null = podgląd, tekst = edycja
  const mozeZmienicWpis = (w) => jestAdmin || (w.autor === mojeId && w.nowy);

  async function zapiszKarte() {
    setZapis(true);
    const { pilne_zaplata, ...pola } = edycja;
    try { if (await onZapiszKarte(x, pola)) setEdycja(null); } finally { setZapis(false); }
  }
  async function zapiszPilne() {
    setZapis(true);
    try { if (await onZapiszKarte(x, { pilne_zaplata: pilne.trim() })) setPilne(null); } finally { setZapis(false); }
  }
  async function dodaj() {
    if (!nowy.tresc.trim()) return;
    setZapis(true);
    try { if (await onDodajWpis(x, nowy)) setNowy({ data: dzisPL(), tresc: "" }); } finally { setZapis(false); }
  }

  const pola = NAR_POLA.filter(([k]) => k !== "opiekun" && k !== "pilne_zaplata");
  return (
    <section id={`nar-${x.projekt_id}`} style={{ ...card, padding: 0, overflow: "hidden" }}>
      <div style={{ background: C.grafit, color: C.bialy, padding: "10px 16px", display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10, flexWrap: "wrap" }}>
        <span style={{ fontWeight: 700, fontSize: 15 }}>
          {lp != null && <span style={{ color: C.zolty, fontFamily: C.mono, marginRight: 8 }}>{lp}.</span>}
          {x.nazwa}
          {x.wstrzymana && <span style={odznakaWstrzymana}>WSTRZYMANA</span>}
          {x.segment === "POMIN" && <span style={{ ...odznakaWstrzymana, color: C.szary, background: C.jasny }}>POMIJANA NA NARADZIE</span>}
        </span>
        <span style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <span style={{ fontSize: 12.5, color: "#CFCCC5" }}>{x.pmowie.join(", ") || <span style={{ color: "#E8A79F" }}>brak PM</span>}</span>
          <Chip wariant={x.aktualna ? "ok" : "warn"} title={x.aktualizacja ? `Ostatnia zmiana: ${wplDataCzas(x.aktualizacja)} · ${x.aktualizacjaKto}` : "Brak zmian wprowadzonych w generatorze"}>
            {x.aktualna ? `aktualne · ${fmtPL(narDzienPL(x.aktualizacja))}` : "bez aktualizacji"}
          </Chip>
        </span>
      </div>

      <div style={{ padding: "12px 16px", background: C.zoltyJasny, borderBottom: `1px solid ${C.linia}` }}>
        <NarAuto x={x} />
      </div>

      <div className="nar-siatka" style={{ display: "grid", gridTemplateColumns: "minmax(0, 5fr) minmax(0, 6fr)", gap: 0 }}>
        <div style={{ padding: "14px 16px", borderRight: `1px solid ${C.linia}` }}>
          <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", marginBottom: 8 }}>
            <TytulSekcji>Karta inwestycji</TytulSekcji>
            {mozeEdytowac && !edycja && <button style={miniBtn} onClick={() => setEdycja({ ...x.karta, segment: x.segment || "", kolejnosc: x.kolejnosc ?? "" })}>✎ Edytuj</button>}
          </div>
          {edycja ? (
            <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
              {jestAdmin && (
                <div style={{ display: "flex", gap: 10 }}>
                  <label style={{ flex: 1 }}><span style={lbl}>Segment na naradzie</span>
                    <select value={edycja.segment} onChange={(e) => setEdycja({ ...edycja, segment: e.target.value })} style={inp}>
                      <option value="">— nieprzydzielona —</option>
                      <option value="B2C">B2C</option>
                      <option value="B2B">B2B</option>
                      <option value="POMIN">Pomiń na naradzie</option>
                    </select></label>
                  <label style={{ width: 110 }}><span style={lbl}>Kolejność</span>
                    <input type="number" value={edycja.kolejnosc} onChange={(e) => setEdycja({ ...edycja, kolejnosc: e.target.value })} style={inp} /></label>
                </div>
              )}
              {NAR_POLA.filter(([k]) => k !== "pilne_zaplata").map(([k, et, wiele]) => (
                <label key={k}><span style={lbl}>{et}</span>
                  {wiele
                    ? <textarea value={edycja[k]} onChange={(e) => setEdycja({ ...edycja, [k]: e.target.value })} style={{ ...ta, minHeight: k === "kontraktowanie" || k === "uwagi" ? 110 : 60, fontSize: 13 }} />
                    : <input value={edycja[k]} onChange={(e) => setEdycja({ ...edycja, [k]: e.target.value })} style={{ ...inp, fontSize: 13 }} />}
                </label>
              ))}
              <div style={{ display: "flex", gap: 8 }}>
                <button style={btnPrimary} disabled={zapis} onClick={zapiszKarte}>Zapisz kartę</button>
                <button style={btnGhost} onClick={() => setEdycja(null)}>Anuluj</button>
              </div>
            </div>
          ) : (
            <div style={{ display: "flex", flexDirection: "column", gap: 7, fontSize: 13.5 }}>
              {pola.map(([k, et]) => x.karta[k] ? (
                <div key={k}>
                  <div style={{ ...lbl, marginBottom: 2 }}>{et}</div>
                  <div style={{ whiteSpace: "pre-wrap", lineHeight: 1.45 }}>{x.karta[k]}</div>
                </div>
              ) : null)}
              {x.karta.opiekun && <div style={{ fontSize: 12.5, color: C.szary }}>Opiekun klienta: <strong style={{ color: C.czarny }}>{x.karta.opiekun}</strong></div>}
              {!pola.some(([k]) => x.karta[k]) && <div style={{ color: C.szary, fontStyle: "italic" }}>Karta nieuzupełniona{mozeEdytowac ? " — kliknij „Edytuj”." : "."}</div>}
            </div>
          )}
        </div>

        <div style={{ padding: "14px 16px" }}>
          <TytulSekcji>Zaawansowanie / stan</TytulSekcji>
          <NarWpisy wpisy={x.wpisy} mozeZmienicWpis={mozeZmienicWpis}
            onZmien={(w, pola) => onZmienWpis(x, w, pola)} onUsun={(w) => onUsunWpis(x, w)} />
          {mozeWpisywac && (
            <div style={{ marginTop: 10, display: "flex", gap: 8, flexWrap: "wrap", alignItems: "flex-start", paddingTop: 10, borderTop: `1px dashed ${C.linia}` }}>
              <input type="date" value={nowy.data} onChange={(e) => setNowy({ ...nowy, data: e.target.value })} style={{ ...inp, width: 150, fontSize: 13 }} aria-label="Data wpisu" />
              <textarea value={nowy.tresc} placeholder="Nowy wpis: co się wydarzyło / co planujemy (np. „zamontowano ściany parteru”)"
                onChange={(e) => setNowy({ ...nowy, tresc: e.target.value })}
                onKeyDown={(e) => { if (e.key === "Enter" && (e.ctrlKey || e.metaKey)) dodaj(); }}
                style={{ ...inp, flex: 1, minWidth: 200, minHeight: 58, fontSize: 13, resize: "vertical" }} />
              <button style={{ ...btnPrimary, padding: "9px 16px" }} disabled={zapis || !nowy.tresc.trim()} onClick={dodaj}>+ Dodaj wpis</button>
            </div>
          )}
          {pilne != null ? (
            <div style={{ marginTop: 12, display: "flex", flexDirection: "column", gap: 8 }}>
              <span style={{ ...lbl, color: C.czerwony }}>{NAR_PILNE}</span>
              <textarea value={pilne} autoFocus onChange={(e) => setPilne(e.target.value)}
                placeholder="Np. FV 12/2026 KASTALBLECH 45 000 zł netto, termin 18.12 – bez płatności wstrzymują dostawę konstrukcji. Puste = nic pilnego."
                style={{ ...ta, minHeight: 70, fontSize: 13, borderColor: C.czerwony }} />
              <div style={{ display: "flex", gap: 8 }}>
                <button style={btnPrimary} disabled={zapis} onClick={zapiszPilne}>Zapisz</button>
                <button style={btnGhost} onClick={() => setPilne(null)}>Anuluj</button>
              </div>
            </div>
          ) : x.karta.pilne_zaplata ? (
            <div style={{ marginTop: 12 }}>
              <NarPilne tekst={x.karta.pilne_zaplata} akcja={mozeEdytowac && <button style={{ ...miniBtn, fontSize: 11 }} onClick={() => setPilne(x.karta.pilne_zaplata)}>✎ Zmień</button>} />
            </div>
          ) : mozeEdytowac && (
            <button style={{ ...miniBtn, marginTop: 10, color: C.czerwony, borderColor: "#E8A79F" }} onClick={() => setPilne("")}>+ Pilne do zapłaty</button>
          )}
          <NarUstalenia x={x} ust={ust} />
          {x.raport && (x.raport.podsumowanie || x.raport.opoznienia) && (
            <details style={{ marginTop: 12, fontSize: 13 }}>
              <summary style={{ cursor: "pointer", color: C.szary, fontFamily: C.mono, fontSize: 10.5, letterSpacing: "0.08em", textTransform: "uppercase" }}>
                Z raportu nr {x.raport.numer}{x.raport.data ? ` (${fmtPL(x.raport.data)})` : ""}
              </summary>
              {x.raport.podsumowanie && <p style={{ margin: "8px 0 4px", lineHeight: 1.45 }}><strong>Podsumowanie:</strong> {x.raport.podsumowanie}</p>}
              {x.raport.opoznienia && <p style={{ margin: "4px 0", lineHeight: 1.45, whiteSpace: "pre-wrap" }}><strong>Opóźnienia:</strong> {x.raport.opoznienia}</p>}
            </details>
          )}
        </div>
      </div>

      <div style={{ padding: "8px 16px", borderTop: `1px solid ${C.linia}`, display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap", fontSize: 11.5, color: C.szary, fontFamily: C.mono }}>
        <span>{x.aktualizacja ? `Ostatnia zmiana: ${wplDataCzas(x.aktualizacja)} · ${x.aktualizacjaKto || "—"}` : "Brak zmian w generatorze (dane z importu notatki)"}</span>
        <button style={{ ...miniBtn, fontSize: 11 }} onClick={() => onHistoria(x)}>Historia zmian</button>
      </div>
    </section>
  );
}

// Historia zmian karty i wpisów inwestycji (audyt z narada_historia).
function NarHistoria({ x, wiersze, uzytMap, onZamknij }) {
  const etykiety = Object.fromEntries(NAR_POLA.map(([k, e]) => [k, e]));
  const opis = (h) => {
    if (h.tabela === "narada_wpisy") {
      const w = h.nowe || h.stare || {};
      const akc = { INSERT: "Dodano wpis", UPDATE: "Zmieniono wpis", DELETE: "Usunięto wpis" }[h.operacja];
      const zmiana = h.operacja === "UPDATE" && h.stare?.tresc !== h.nowe?.tresc ? ` (było: „${h.stare?.tresc}”)` : "";
      return `${akc}: ${w.data ? fmtPL(w.data) + " – " : ""}${w.tresc || ""}${zmiana}`;
    }
    if (h.tabela === "narada_ustalenia") {
      const u = h.nowe || h.stare || {};
      const st = { wykonane: "wykonano", niewykonane: "nie wykonano", otwarte: "przywrócono do otwartych" };
      let akc = { INSERT: "Dodano ustalenie", DELETE: "Usunięto ustalenie" }[h.operacja];
      if (h.operacja === "UPDATE") {
        if (h.stare?.status !== h.nowe?.status) akc = `Ustalenie: ${st[h.nowe?.status] || h.nowe?.status}`;
        else if (h.stare?.tresc !== h.nowe?.tresc) akc = `Zmieniono ustalenie (było: „${h.stare?.tresc}”)`;
        else akc = "Zmieniono przyczynę / nowe ustalenia";
      }
      const prz = h.operacja === "UPDATE" && u.przyczyna && h.stare?.przyczyna !== u.przyczyna ? ` — przyczyna / nowe ustalenia: ${u.przyczyna}` : "";
      return `${akc}: ${u.tresc || ""}${prz}`;
    }
    if (h.operacja === "INSERT") return "Założono kartę inwestycji";
    if (h.operacja === "DELETE") return "Usunięto kartę inwestycji";
    const zm = Object.keys(etykiety).concat(["segment", "kolejnosc"])
      .filter((k) => (h.stare?.[k] ?? "") !== (h.nowe?.[k] ?? ""))
      .map((k) => `${etykiety[k] || k}: „${h.stare?.[k] ?? ""}” → „${h.nowe?.[k] ?? ""}”`);
    return zm.length ? `Zmieniono kartę — ${zm.join("; ")}` : "Zapisano kartę bez zmian treści";
  };
  return (
    <ModalAI eyebrow="Narada" tytul={`Historia zmian — ${x.nazwa}`} onZamknij={onZamknij} szer={820}>
      {wiersze == null ? <div style={{ color: C.szary }}>Wczytywanie…</div>
        : wiersze.length === 0 ? <div style={{ color: C.szary, fontStyle: "italic" }}>Brak zmian.</div>
        : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, maxHeight: "60vh", overflowY: "auto" }}>
            {wiersze.map((h) => (
              <div key={h.id} style={{ fontSize: 13, borderBottom: `1px solid ${C.jasny}`, paddingBottom: 6 }}>
                <div style={{ fontFamily: C.mono, fontSize: 10.5, color: C.szary }}>{wplDataCzas(h.kiedy)} · {h.kto ? nazwaOsoby(uzytMap[h.kto]) || "?" : "import / SQL"}</div>
                <div style={{ whiteSpace: "pre-wrap", marginTop: 2 }}>{opis(h)}</div>
              </div>
            ))}
          </div>
        )}
    </ModalAI>
  );
}

// Tryb narady: pełny ekran do wyświetlania na spotkaniu, jedna inwestycja na slajd.
function TrybNarady({ notatka, onZamknij, onOdswiez, ust, onObecnosc }) {
  const slajdy = React.useMemo(() => {
    const s = [{ typ: "start" }];
    notatka.segmenty.forEach((seg) => seg.pozycje.forEach((x, i) => s.push({ typ: "inw", x, seg: seg.kod, lp: i + 1, ile: seg.pozycje.length })));
    s.push({ typ: "koniec" });
    return s;
  }, [notatka]);
  const [i, setI] = React.useState(0);
  const idx = Math.min(i, slajdy.length - 1);
  const s = slajdy[idx];
  React.useEffect(() => {
    const kl = (e) => {
      if (["INPUT", "TEXTAREA", "SELECT"].includes(e.target?.tagName)) return;
      if (e.key === "ArrowRight" || e.key === "PageDown" || e.key === " ") { e.preventDefault(); setI((v) => Math.min(v + 1, slajdy.length - 1)); }
      if (e.key === "ArrowLeft" || e.key === "PageUp") { e.preventDefault(); setI((v) => Math.max(v - 1, 0)); }
      if (e.key === "Escape") onZamknij();
    };
    window.addEventListener("keydown", kl);
    return () => window.removeEventListener("keydown", kl);
  }, [slajdy.length, onZamknij]);
  React.useEffect(() => {
    if (!onOdswiez) return undefined;
    const t = setInterval(onOdswiez, NAR_ODSWIEZANIE_MS);
    return () => clearInterval(t);
  }, [onOdswiez]);
  const h = notatka.naglowek;
  const etyk = { fontFamily: C.mono, fontSize: 12, letterSpacing: "0.14em", textTransform: "uppercase", color: C.zoltyDeep, marginBottom: 8 };
  const btnN = { background: "transparent", color: C.bialy, border: "1px solid rgba(255,255,255,0.25)", borderRadius: 6, padding: "8px 14px", fontSize: 15, cursor: "pointer", fontFamily: "inherit" };
  const tytulSlajdu = (sl) => (sl.typ === "start" ? "Otwarcie" : sl.typ === "koniec" ? "Kto prowadzi" : `${sl.seg} ${sl.lp}. ${sl.x.nazwa}`);

  return (
    <div style={{ position: "fixed", inset: 0, zIndex: 80, background: C.czarny, display: "flex", flexDirection: "column", fontFamily: "'Segoe UI', system-ui, sans-serif" }}>
      <div style={{ display: "flex", alignItems: "center", gap: 12, padding: "12px 22px", color: C.bialy, flexWrap: "wrap" }}>
        <span style={{ fontFamily: C.mono, fontSize: 13, letterSpacing: "0.14em", textTransform: "uppercase" }}>
          <span style={{ color: C.zolty, fontWeight: 700 }}>/</span> Narada {h.numer}/{h.rok} · {fmtPL(h.data)}
        </span>
        <select value={idx} onChange={(e) => setI(Number(e.target.value))}
          style={{ marginLeft: "auto", background: C.grafit, color: C.bialy, border: "1px solid rgba(255,255,255,0.2)", borderRadius: 6, padding: "7px 10px", fontSize: 13, maxWidth: 340 }}>
          {slajdy.map((sl, k) => <option key={k} value={k}>{k + 1}. {tytulSlajdu(sl)}</option>)}
        </select>
        <span style={{ fontFamily: C.mono, color: "#8A867E", fontSize: 12 }}>{idx + 1} / {slajdy.length}</span>
        <button style={btnN} onClick={() => setI(Math.max(idx - 1, 0))} disabled={idx === 0} aria-label="Poprzednia">◀</button>
        <button style={btnN} onClick={() => setI(Math.min(idx + 1, slajdy.length - 1))} disabled={idx === slajdy.length - 1} aria-label="Następna">▶</button>
        <button style={btnN} onClick={onZamknij} aria-label="Zamknij tryb narady">✕</button>
      </div>
      <div style={{ flex: 1, overflowY: "auto", padding: "0 22px 22px" }}>
        <div style={{ background: C.bialy, borderRadius: 10, minHeight: "100%", padding: "28px 34px", color: C.czarny }}>
          {s.typ === "start" && (
            <div>
              <div style={etyk}><span style={{ color: C.zolty }}>/ </span>Notatka ze spotkania</div>
              <h1 style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontWeight: 900, fontSize: 46, margin: "0 0 6px" }}>Narada nr <span style={{ color: C.zolty }}>{h.numer}/{h.rok}</span></h1>
              <div style={{ fontSize: 20, color: C.szary, marginBottom: 26 }}>{narDzienTyg(h.data)}, {fmtPL(h.data)}</div>
              <div style={{ display: "grid", gridTemplateColumns: "minmax(0,1fr) minmax(0,1fr)", gap: 34 }} className="nar-siatka">
                <div>
                  <div style={etyk}>Uczestnicy</div>
                  <NarObecnosc h={h} duzy onZapisz={onObecnosc} />
                  <div style={{ ...etyk, marginTop: 22 }}>Porządek</div>
                  {notatka.segmenty.map((seg) => (
                    <div key={seg.kod} style={{ fontSize: 17, marginBottom: 4 }}><strong>{seg.kod}</strong> — {seg.pozycje.length} {odmiana(seg.pozycje.length, ["inwestycja", "inwestycje", "inwestycji"])}</div>
                  ))}
                  {(() => {
                    const pil = notatka.segmenty.flatMap((seg) => seg.pozycje).filter((x) => x.karta.pilne_zaplata);
                    return pil.length > 0 && (<>
                      <div style={{ ...etyk, marginTop: 22, color: C.czerwony }}>Pilne do zapłaty</div>
                      {pil.map((x) => <div key={x.projekt_id} style={{ fontSize: 17, marginBottom: 4, color: C.czerwony, fontWeight: 700 }}>{x.nazwa}</div>)}
                    </>);
                  })()}
                </div>
                <div>
                  <div style={etyk}>Zapisy aktualne na dzień</div>
                  <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 17 }}>
                    <tbody>
                      {notatka.osoby.map((o) => (
                        <tr key={o.osoba} style={{ borderBottom: `1px solid ${C.linia}` }}>
                          <td style={{ padding: "7px 4px" }}>{o.osoba}</td>
                          <td style={{ padding: "7px 4px", textAlign: "right", fontWeight: 700, color: o.aktualne ? C.zielony : C.czerwony }}>{o.data ? fmtPL(narDzienPL(o.data)) : "brak wpisów"}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              </div>
            </div>
          )}
          {s.typ === "inw" && (
            <div>
              <div style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-end", gap: 16, flexWrap: "wrap", marginBottom: 14 }}>
                <div>
                  <div style={etyk}><span style={{ color: C.zolty }}>/ </span>{s.seg} · {s.lp} z {s.ile}</div>
                  <h1 style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontWeight: 900, fontSize: 40, margin: 0 }}>
                    {s.x.nazwa}{s.x.wstrzymana && <span style={{ ...odznakaWstrzymana, fontSize: 14 }}>WSTRZYMANA</span>}
                  </h1>
                  <div style={{ fontSize: 18, color: C.szary, marginTop: 4 }}>{[s.x.karta.inwestor, s.x.karta.opis].filter(Boolean).join(" · ")}</div>
                </div>
                <div style={{ textAlign: "right" }}>
                  <div style={{ fontSize: 19, fontWeight: 700 }}>{s.x.pmowie.join(", ") || "brak PM"}</div>
                  <div style={{ marginTop: 6 }}><Chip wariant={s.x.aktualna ? "ok" : "warn"}>{s.x.aktualna ? `aktualizacja ${fmtPL(narDzienPL(s.x.aktualizacja))}` : "bez aktualizacji od ostatniej narady"}</Chip></div>
                </div>
              </div>
              <div style={{ background: C.zoltyJasny, borderRadius: 8, padding: "14px 18px", marginBottom: 18 }}><NarAuto x={s.x} duzy /></div>
              <div className="nar-siatka" style={{ display: "grid", gridTemplateColumns: "minmax(0, 7fr) minmax(0, 4fr)", gap: 30 }}>
                <div>
                  <div style={etyk}>Zaawansowanie / stan</div>
                  <NarWpisy key={s.x.projekt_id} wpisy={s.x.wpisy} duzy pokazStarsze={3} />
                  {s.x.karta.pilne_zaplata && <div style={{ marginTop: 16 }}><NarPilne tekst={s.x.karta.pilne_zaplata} duzy /></div>}
                  <NarUstalenia key={"u" + s.x.projekt_id} x={s.x} duzy ust={ust} />
                </div>
                <div style={{ display: "flex", flexDirection: "column", gap: 16, fontSize: 16, lineHeight: 1.45 }}>
                  {[["stan", "Stan"], ["kontrakt", "Kontrakt"], ["kontrakt_mab", "Kontrakt MAB / Abyard"], ["terminy", "Uwagi do terminów"], ["kontraktowanie", "Kontraktowanie"], ["uwagi", "Uwagi"]].map(([k, et]) => s.x.karta[k] ? (
                    <div key={k}><div style={{ ...etyk, marginBottom: 4, fontSize: 11 }}>{et}{k === "kontraktowanie" && s.x.kartaZmieniona ? " · zmienione" : ""}</div><div style={{ whiteSpace: "pre-wrap" }}>{s.x.karta[k]}</div></div>
                  ) : null)}
                  {s.x.raport?.opoznienia && (
                    <div style={{ background: "#FFF8EC", borderLeft: `3px solid ${C.zolty}`, padding: "8px 12px" }}>
                      <div style={{ ...etyk, marginBottom: 4, fontSize: 11 }}>Opóźnienia (raport nr {s.x.raport.numer})</div>
                      <div style={{ whiteSpace: "pre-wrap", fontSize: 14.5 }}>{s.x.raport.opoznienia}</div>
                    </div>
                  )}
                </div>
              </div>
            </div>
          )}
          {s.typ === "koniec" && (
            <div>
              <div style={etyk}><span style={{ color: C.zolty }}>/ </span>Kto prowadzi</div>
              <table style={{ borderCollapse: "collapse", width: "100%", fontSize: 15 }}>
                <thead><tr>{["Inwestycja", "Kto prowadzi", "Rozpoczęcie", "Zakończenie"].map((t) => <th key={t} style={{ ...thAdm, fontSize: 11 }}>{t}</th>)}</tr></thead>
                <tbody>
                  {notatka.ktoProwadzi.map((k) => (
                    <tr key={k.nazwa} style={{ borderBottom: `1px solid ${C.linia}`, opacity: k.wstrzymana ? 0.6 : 1 }}>
                      <td style={{ padding: "6px 12px" }}>{k.nazwa}{k.wstrzymana && <span style={odznakaWstrzymana}>WSTRZYMANA</span>}</td>
                      <td style={{ padding: "6px 12px", color: k.pmowie.length ? C.czarny : C.czerwony }}>{k.pmowie.join(", ") || "brak"}</td>
                      <td style={{ padding: "6px 12px", fontFamily: C.mono }}>{fmtPL(k.start) || "—"}</td>
                      <td style={{ padding: "6px 12px", fontFamily: C.mono }}>{fmtPL(k.koniec) || "—"}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}

function WidokNarada({ profil, jestAdmin, email, onForm, onArchiwum, onCashflow, onKoordynacja, onAdmin, onWyloguj, pokazToast }) {
  const [dane, setDane] = React.useState(null);
  const [ladowanie, setLadowanie] = React.useState(true);
  const [blad, setBlad] = React.useState("");
  const [filtr, setFiltr] = React.useState({ szukaj: "", moje: false, bezAkt: false });
  const [prezentacja, setPrezentacja] = React.useState(false);
  const [historia, setHistoria] = React.useState(null); // { x, wiersze }
  const [nagl, setNagl] = React.useState(null);         // edycja nagłówka (admin)
  const [pracuje, setPracuje] = React.useState(false);
  const dzis = dzisPL();

  const wczytaj = React.useCallback(async ({ cicho } = {}) => {
    if (!cicho) setLadowanie(true);
    try { setDane(await daneNarady()); setBlad(""); }
    catch (e) {
      console.error(e);
      if (!cicho) setBlad(/narad/i.test(String(e?.message)) ? "Moduł Narada nie jest jeszcze zainstalowany w bazie (supabase/narada.sql)." : "Nie udało się wczytać danych narady.");
    } finally { if (!cicho) setLadowanie(false); }
  }, []);
  React.useEffect(() => { wczytaj(); }, [wczytaj]);
  const odswiezCicho = React.useCallback(() => wczytaj({ cicho: true }), [wczytaj]);
  // Na żywo: każda zmiana w naradzie / wpływach (od kogokolwiek) przeładowuje dane po ~0,7 s
  // (seria zmian = jedno przeładowanie). Po powrocie do karty/aplikacji — też odświeżenie,
  // bo telefon w tle zrywa połączenie.
  React.useEffect(() => {
    let t = null;
    const zaplanuj = () => { clearTimeout(t); t = setTimeout(odswiezCicho, 700); };
    const off = subskrybujNarade(zaplanuj);
    const widocznosc = () => { if (document.visibilityState === "visible") zaplanuj(); };
    document.addEventListener("visibilitychange", widocznosc);
    return () => { clearTimeout(t); off(); document.removeEventListener("visibilitychange", widocznosc); };
  }, [odswiezCicho]);

  const narady = dane?.narady || [];
  const otwarta = narady.find((n) => !n.zamknieta) || null;
  const granica = narGranica(narady);
  const ostatnia = narady.find((n) => n.zamknieta) || null; // lista posortowana malejąco
  const nastepna = React.useMemo(() => {
    const data = narNajblizszaSroda(dzis);
    const rok = Number(data.slice(0, 4));
    const numer = Math.max(0, ...narady.filter((n) => n.rok === rok).map((n) => n.numer)) + 1;
    return { rok, numer, data, uczestnicy: ostatnia?.uczestnicy || "", do_wiadomosci: ostatnia?.do_wiadomosci || "" };
  }, [narady, ostatnia, dzis]);
  const naglowek = otwarta || nastepna;

  const notatka = React.useMemo(() => (dane ? narZloz(dane, naglowek, granica, dzis) : null), [dane, naglowek, granica, dzis]);
  const uzytMap = React.useMemo(() => Object.fromEntries((dane?.uzytkownicy || []).map((u) => [u.id, u])), [dane]);
  const mozeEdytowac = (x) => jestAdmin || x.pmIds.includes(profil?.id);
  // Handlowiec B2C dodaje wpisy „Zaawansowanie / stan” tylko w inwestycjach B2C (karty nie edytuje).
  const mozeWpisywac = (x) => mozeEdytowac(x) || (jestHandlowiec(profil) && x.segment === "B2C");

  const pasuje = (x) => {
    const q = filtr.szukaj.trim().toLowerCase();
    if (filtr.moje && !x.pmIds.includes(profil?.id)) return false;
    if (filtr.bezAkt && x.aktualna) return false;
    if (q && ![x.nazwa, x.karta.inwestor, x.karta.opis, ...x.pmowie].join(" ").toLowerCase().includes(q)) return false;
    return true;
  };

  const bladZapisu = (e) => {
    console.error(e);
    const m = String(e?.message || e);
    pokazToast(/uprawnie|row-level|42501|administrator/i.test(m) ? (m.length < 120 ? m : "Brak uprawnień do tej zmiany") : "Błąd zapisu: " + m);
  };
  const akcja = async (fn, komunikat) => {
    try { await fn(); if (komunikat) pokazToast(komunikat); await wczytaj({ cicho: true }); return true; }
    catch (e) { bladZapisu(e); return false; }
  };

  const onZapiszKarte = (x, pola) => akcja(() => zapiszKarteNarady(x.projekt_id, pola, { admin: jestAdmin }), "Zapisano kartę");
  const onDodajWpis = (x, w) => akcja(() => dodajWpisNarady({ projekt_id: x.projekt_id, data: w.data, tresc: w.tresc.trim() }), "Dodano wpis");
  const onZmienWpis = (x, w, pola) => akcja(() => zmienWpisNarady(w.id, { data: pola.data, tresc: pola.tresc.trim() }), "Poprawiono wpis");
  const onUsunWpis = (x, w) => {
    if (!window.confirm(`Usunąć wpis?\n\n${w.data ? fmtPL(w.data) + " – " : ""}${w.tresc}`)) return Promise.resolve(false);
    return akcja(() => usunWpisNarady(w.id), "Usunięto wpis");
  };
  const onObecnosc = jestAdmin && otwarta ? (pola) => akcja(() => zapiszNarade(otwarta.id, pola), null) : null;
  const ust = {
    jestAdmin, mojeId: profil?.id, mojaNazwa: profil ? nazwaOsoby(profil) : "", mozeEdytowac,
    onDodaj: (x, tresc) => akcja(() => dodajUstalenieNarady({ projekt_id: x.projekt_id, tresc }), "Dodano ustalenie"),
    onZmien: (x, u, pola) => akcja(() => zmienUstalenieNarady(u.id, pola), "Poprawiono ustalenie"),
    onRozlicz: (x, u, pola) => akcja(() => zmienUstalenieNarady(u.id, pola),
      pola.status === "wykonane" ? "Ustalenie wykonane — w archiwum" : pola.status === "niewykonane" ? "Zapisano: nie wykonano" : "Przywrócono ustalenie"),
    onUsun: (x, u) => {
      if (!window.confirm(`Usunąć ustalenie?\n\n${u.tresc}`)) return Promise.resolve(false);
      return akcja(() => usunUstalenieNarady(u.id), "Usunięto ustalenie");
    },
  };
  async function onHistoria(x) {
    setHistoria({ x, wiersze: null });
    try { setHistoria({ x, wiersze: await historiaNarady(x.projekt_id) }); }
    catch (e) { console.error(e); setHistoria(null); pokazToast("Nie udało się wczytać historii"); }
  }

  async function rozpocznij() {
    setPracuje(true);
    const { rok, numer, data, uczestnicy, do_wiadomosci } = nastepna;
    await akcja(() => zalozNarade({ rok, numer, data, uczestnicy, do_wiadomosci }), `Rozpoczęto naradę nr ${numer}/${rok}`);
    setPracuje(false);
  }
  async function zapiszNaglowek() {
    setPracuje(true);
    if (await akcja(() => zapiszNarade(otwarta.id, nagl), "Zapisano nagłówek narady")) setNagl(null);
    setPracuje(false);
  }
  async function zamknij() {
    const bez = notatka.segmenty.flatMap((s) => s.pozycje).filter((x) => !x.aktualna).length;
    if (!window.confirm(`Zamknąć naradę nr ${narNumer(otwarta)} i zapisać notatkę?${bez ? `\n\nUwaga: ${bez} ${odmiana(bez, ["inwestycja nie ma", "inwestycje nie mają", "inwestycji nie ma"])} aktualizacji od poprzedniej narady.` : ""}\n\nPo zamknięciu PM nie poprawiają już swoich wpisów z tej narady, a nowe wpisy trafią do kolejnej.`)) return;
    setPracuje(true);
    const zrzut = narZloz(dane, nagl ? { ...otwarta, ...nagl } : otwarta, granica, dzis);
    if (await akcja(() => zamknijNarade(otwarta.id, zrzut), `Zamknięto naradę nr ${narNumer(otwarta)}`)) {
      setNagl(null);
      try { await narPobierzPdf(zrzut, { robocza: false }); } catch (e) { console.error(e); pokazToast("Notatka zapisana, ale PDF nie powstał"); }
    }
    setPracuje(false);
  }
  async function pdfBiezacy() {
    setPracuje(true);
    try { await narPobierzPdf(notatka, { robocza: true }); }
    catch (e) { console.error(e); pokazToast("Nie udało się zbudować PDF"); }
    finally { setPracuje(false); }
  }
  async function pdfArchiwalny(n) {
    setPracuje(true);
    try {
      const m = await migawkaNarady(n.id);
      if (!m) { pokazToast("Ta narada nie ma zapisanej notatki w generatorze"); return; }
      await narPobierzPdf(m, { robocza: false });
    } catch (e) { console.error(e); pokazToast("Nie udało się zbudować PDF"); }
    finally { setPracuje(false); }
  }
  async function otworzPonownie(n) {
    if (!window.confirm(`Otworzyć ponownie naradę nr ${narNumer(n)}? Notatka zostanie zapisana na nowo przy kolejnym zamknięciu.`)) return;
    await akcja(() => otworzPonownieNarade(n.id), `Narada nr ${narNumer(n)} otwarta ponownie`);
  }

  const zakladkaNav = (
    <PasekNawigacji aktywny="narada" jestAdmin={jestAdmin} email={email} onForm={onForm} onArchiwum={onArchiwum}
      onCashflow={onCashflow} onKoordynacja={onKoordynacja} onAdmin={onAdmin} onWyloguj={onWyloguj} />
  );
  const opak = (tresc) => (
    <div style={{ fontFamily: "'Segoe UI', system-ui, sans-serif", background: C.jasny, minHeight: "100vh", color: C.czarny }}>
      <style>{globalCSS}</style>
      {zakladkaNav}
      <main style={{ maxWidth: 1180, margin: "0 auto", padding: "28px 24px 100px" }}>{tresc}</main>
    </div>
  );
  if (ladowanie) return opak(<div style={{ textAlign: "center", padding: 40, color: C.szary }}>Wczytywanie…</div>);
  if (blad || !notatka) return opak(<div style={{ color: C.czerwony, fontSize: 14 }}>{blad || "Brak danych."}</div>);

  const naNaradzie = notatka.segmenty.flatMap((s) => s.pozycje);
  const ileAkt = naNaradzie.filter((x) => x.aktualna).length;
  const mojeBez = naNaradzie.filter((x) => x.pmIds.includes(profil?.id) && !x.aktualna);
  const mojePrognozy = naNaradzie.filter((x) => x.pmIds.includes(profil?.id) && x.wplywy?.braki && !x.wplywy.prognozyOk && !x.wplywy.rozliczony);
  const nieprzydzielone = jestAdmin ? notatka.nieprzydzielone : []; // „Poza naradą” widzi tylko admin
  const zamkniete = narady.filter((n) => n.zamknieta);

  return opak(<>
    {prezentacja && <TrybNarady notatka={notatka} onZamknij={() => setPrezentacja(false)} onOdswiez={odswiezCicho} ust={ust} onObecnosc={onObecnosc} />}
    {historia && <NarHistoria x={historia.x} wiersze={historia.wiersze} uzytMap={uzytMap} onZamknij={() => setHistoria(null)} />}

    <NaglowekEkranu
      eyebrow="Dział Realizacji"
      tytul={otwarta ? "Narada nr" : "Narada"}
      num={otwarta ? narNumer(otwarta) : null}
      sub={otwarta
        ? `${narDzienTyg(otwarta.data)}, ${fmtPL(otwarta.data)} · aktualne ${ileAkt} z ${naNaradzie.length} inwestycji${granica ? ` · „nowe” = dodane po ${wplDataCzas(granica)}` : ""}`
        : `Brak otwartej narady. Wpisy dodane teraz trafią do najbliższej (nr ${narNumer(nastepna)}, ${fmtPL(nastepna.data)}).`}
      akcje={<>
        <button style={btnPrimary} onClick={() => setPrezentacja(true)} disabled={!naNaradzie.length}>▶ Tryb narady</button>
        <button style={btnGhost} onClick={pdfBiezacy} disabled={pracuje}>⤓ PDF (wersja robocza)</button>
        {jestAdmin && !otwarta && <button style={btnGhost} onClick={rozpocznij} disabled={pracuje}>Rozpocznij naradę nr {narNumer(nastepna)}</button>}
        {jestAdmin && otwarta && <button style={{ ...btnGhost, borderColor: C.czerwony, color: C.czerwony }} onClick={zamknij} disabled={pracuje}>Zamknij naradę i zapisz notatkę</button>}
      </>}
    />

    {(mojeBez.length > 0 || mojePrognozy.length > 0) && (
      <div style={{ marginBottom: 16, padding: "10px 16px", background: "#FBECEA", border: `1px solid ${C.czerwony}`, borderRadius: 8, fontSize: 13.5, display: "flex", flexDirection: "column", gap: 4 }}>
        {mojeBez.length > 0 && <div><strong>Do uzupełnienia przed naradą:</strong> {mojeBez.map((x, k) => (
          <React.Fragment key={x.projekt_id}>{k > 0 && ", "}<a href={`#nar-${x.projekt_id}`} style={{ color: C.czerwony }}>{x.nazwa}</a></React.Fragment>
        ))} — brak wpisu ani zmiany karty od ostatniej narady.</div>}
        {mojePrognozy.length > 0 && <div><strong>Prognozy wpływów do uzupełnienia (zakładka Wpływy):</strong> {mojePrognozy.map((x, k) => (
          <React.Fragment key={x.projekt_id}>{k > 0 && ", "}<a href={`#nar-${x.projekt_id}`} style={{ color: C.czerwony }}>{x.nazwa}</a></React.Fragment>
        ))}.</div>}
      </div>
    )}

    <div className="nar-siatka" style={{ display: "grid", gridTemplateColumns: "minmax(0, 3fr) minmax(0, 2fr)", gap: 18, alignItems: "start" }}>
      <section style={card}>
        <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
          <TytulSekcji>Nagłówek notatki{otwarta ? "" : " (propozycja)"}</TytulSekcji>
          {jestAdmin && otwarta && !nagl && <button style={miniBtn} onClick={() => setNagl({ data: otwarta.data, uczestnicy: otwarta.uczestnicy || "", do_wiadomosci: otwarta.do_wiadomosci || "" })}>✎ Edytuj</button>}
        </div>
        {nagl ? (
          <div style={{ display: "flex", flexDirection: "column", gap: 10 }}>
            <label><span style={lbl}>Data narady</span><input type="date" value={nagl.data} onChange={(e) => setNagl({ ...nagl, data: e.target.value })} style={{ ...inp, width: 180 }} /></label>
            <label><span style={lbl}>Uczestnicy</span><textarea value={nagl.uczestnicy} onChange={(e) => setNagl({ ...nagl, uczestnicy: e.target.value })} style={{ ...ta, minHeight: 60 }} /></label>
            <label><span style={lbl}>Do wiadomości (jedna osoba w wierszu)</span><textarea value={nagl.do_wiadomosci} onChange={(e) => setNagl({ ...nagl, do_wiadomosci: e.target.value })} style={{ ...ta, minHeight: 90 }} /></label>
            <div style={{ display: "flex", gap: 8 }}>
              <button style={btnPrimary} disabled={pracuje || !nagl.data} onClick={zapiszNaglowek}>Zapisz</button>
              <button style={btnGhost} onClick={() => setNagl(null)}>Anuluj</button>
            </div>
          </div>
        ) : (
          <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13.5, lineHeight: 1.45 }}>
            <div><span style={lbl}>Uczestnicy</span><NarObecnosc h={naglowek} onZapisz={onObecnosc} /></div>
            <div><span style={{ ...lbl, display: "inline" }}>Do wiadomości: </span>{(naglowek.do_wiadomosci || "—").split("\n").filter(Boolean).join(", ")}</div>
          </div>
        )}
      </section>
      <section style={card}>
        <TytulSekcji>Zapisy aktualne na dzień</TytulSekcji>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13 }}>
          <tbody>
            {notatka.osoby.map((o) => (
              <tr key={o.osoba} style={{ borderBottom: `1px solid ${C.jasny}` }}>
                <td style={{ padding: "5px 2px" }}>{o.osoba}</td>
                <td style={{ padding: "5px 2px", textAlign: "right", fontFamily: C.mono, fontSize: 12, color: o.aktualne ? C.zielony : C.czerwony }}>{o.data ? fmtPL(narDzienPL(o.data)) : "brak wpisów"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div style={{ fontSize: 11.5, color: C.szary, marginTop: 8 }}>Data ostatniego wpisu lub zmiany karty danej osoby. Czerwony = nic od ostatniej narady.</div>
      </section>
    </div>

    {naNaradzie.some((x) => x.karta.pilne_zaplata) && (
      <section style={{ ...card, borderColor: C.czerwony }}>
        <TytulSekcji>Pilne do zapłaty – warunkuje dalszą realizację prac</TytulSekcji>
        <div style={{ display: "flex", flexDirection: "column", gap: 8, fontSize: 13.5 }}>
          {naNaradzie.filter((x) => x.karta.pilne_zaplata).map((x) => (
            <div key={x.projekt_id} style={{ display: "grid", gridTemplateColumns: "minmax(140px, 220px) minmax(0, 1fr)", gap: 12, borderBottom: `1px solid ${C.jasny}`, paddingBottom: 6 }}>
              <div><a href={`#nar-${x.projekt_id}`} style={{ color: C.czarny, fontWeight: 700 }}>{x.nazwa}</a><div style={{ fontSize: 12, color: C.szary }}>{x.pmowie.join(", ") || "brak PM"}</div></div>
              <div style={{ whiteSpace: "pre-wrap", color: C.czerwony, fontWeight: 600 }}>{x.karta.pilne_zaplata}</div>
            </div>
          ))}
        </div>
      </section>
    )}

    {notatka.segmenty.some((s) => s.pozycje.some((x) => x.wplywy)) && (
      <section style={card}>
        <TytulSekcji>Wpływy — stan prognoz</TytulSekcji>
        <NarPrognozy pozycje={naNaradzie} linki />
      </section>
    )}

    <div style={{ display: "flex", gap: 10, flexWrap: "wrap", alignItems: "center", margin: "6px 0 16px" }}>
      <input placeholder="Szukaj: inwestycja, inwestor, PM…" value={filtr.szukaj} onChange={(e) => setFiltr({ ...filtr, szukaj: e.target.value })} style={{ ...inp, maxWidth: 320 }} />
      <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={filtr.moje} onChange={(e) => setFiltr({ ...filtr, moje: e.target.checked })} /> Tylko moje</label>
      <label style={{ fontSize: 13, display: "flex", gap: 6, alignItems: "center" }}><input type="checkbox" checked={filtr.bezAkt} onChange={(e) => setFiltr({ ...filtr, bezAkt: e.target.checked })} /> Bez aktualizacji</label>
      <button style={{ ...miniBtn, marginLeft: "auto" }} onClick={() => wczytaj()}>⟳ Odśwież</button>
    </div>

    {notatka.segmenty.map((s) => {
      const lista = s.pozycje.map((x, i) => ({ x, lp: i + 1 })).filter(({ x }) => pasuje(x));
      if (!lista.length) return null;
      return (
        <div key={s.kod} style={{ marginBottom: 10 }}>
          <h2 style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontWeight: 900, fontSize: 22, margin: "18px 0 12px" }}>{s.kod} <span style={{ color: C.zolty }}>{s.pozycje.length}</span></h2>
          {lista.map(({ x, lp }) => (
            <NarKarta key={x.projekt_id} x={x} lp={lp} mozeEdytowac={mozeEdytowac(x)} mozeWpisywac={mozeWpisywac(x)} jestAdmin={jestAdmin} mojeId={profil?.id}
              ust={ust} onZapiszKarte={onZapiszKarte} onDodajWpis={onDodajWpis} onZmienWpis={onZmienWpis} onUsunWpis={onUsunWpis} onHistoria={onHistoria} />
          ))}
        </div>
      );
    })}

    {nieprzydzielone.filter(pasuje).length > 0 && (
      <div style={{ marginTop: 26 }}>
        <h2 style={{ fontFamily: "'Roboto', system-ui, sans-serif", fontWeight: 900, fontSize: 20, margin: "0 0 4px" }}>Poza naradą <span style={{ color: C.szary2 }}>{nieprzydzielone.length}</span></h2>
        <p style={{ color: C.szary, fontSize: 13, margin: "0 0 12px" }}>
          Widoczne tylko dla administratora. Aktywne inwestycje bez segmentu albo pomijane — nie trafiają do notatki. Przydziel B2C / B2B w „Edytuj” na karcie.
        </p>
        {nieprzydzielone.filter(pasuje).map((x) => (
          <NarKarta key={x.projekt_id} x={x} lp={null} mozeEdytowac={mozeEdytowac(x)} mozeWpisywac={mozeWpisywac(x)} jestAdmin={jestAdmin} mojeId={profil?.id}
            ust={ust} onZapiszKarte={onZapiszKarte} onDodajWpis={onDodajWpis} onZmienWpis={onZmienWpis} onUsunWpis={onUsunWpis} onHistoria={onHistoria} />
        ))}
      </div>
    )}

    {zamkniete.length > 0 && (
      <section style={{ ...card, marginTop: 26 }}>
        <TytulSekcji>Archiwum narad</TytulSekcji>
        <table style={{ width: "100%", borderCollapse: "collapse", fontSize: 13.5 }}>
          <thead><tr><th style={thAdm}>Nr</th><th style={thAdm}>Data</th><th style={thAdm}>Zamknięto</th><th style={thAdm}></th></tr></thead>
          <tbody>
            {zamkniete.map((n, k) => (
              <tr key={n.id} style={{ borderBottom: `1px solid ${C.jasny}` }}>
                <td style={{ padding: "8px 12px", fontWeight: 700 }}>{narNumer(n)}</td>
                <td style={{ padding: "8px 12px" }}>{fmtPL(n.data)}</td>
                <td style={{ padding: "8px 12px", fontFamily: C.mono, fontSize: 12 }}>{n.zamknieto ? wplDataCzas(n.zamknieto) : "—"}</td>
                <td style={{ padding: "8px 12px", textAlign: "right", display: "flex", gap: 8, justifyContent: "flex-end" }}>
                  {n.ma_migawke ? <button style={miniBtn} disabled={pracuje} onClick={() => pdfArchiwalny(n)}>⤓ PDF</button>
                    : <span style={{ color: C.szary, fontSize: 12 }}>notatka sprzed generatora (.docx)</span>}
                  {jestAdmin && !otwarta && k === 0 && <button style={miniBtn} onClick={() => otworzPonownie(n)}>Otwórz ponownie</button>}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </section>
    )}
  </>);
}

const card = { background: C.bialy, border: `1px solid ${C.linia}`, borderRadius: 8, padding: 22, marginBottom: 18, boxShadow: "0 1px 2px rgba(0,0,0,0.03)" };
const secTitle = { display: "inline-block", fontFamily: C.mono, fontWeight: 400, fontSize: 12, textTransform: "uppercase", letterSpacing: "0.13em", color: C.zoltyDeep, marginBottom: 14 };
const lbl = { display: "block", fontFamily: C.mono, fontSize: 9.5, fontWeight: 400, textTransform: "uppercase", letterSpacing: "0.12em", color: C.szary, marginBottom: 5 };
const inp = { width: "100%", padding: "9px 11px", border: `1px solid #C9C2B2`, borderRadius: 5, fontSize: 14, boxSizing: "border-box", background: "#FCFBF8", fontFamily: "inherit" };
const ta = { ...inp, minHeight: 84, resize: "vertical" };
const taBig = { ...inp, minHeight: 120, resize: "vertical" };
const grid3 = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(180px, 1fr))", gap: 14 };
const grid2 = { display: "grid", gridTemplateColumns: "repeat(auto-fit, minmax(220px, 1fr))", gap: 14 };
const btnPrimary = { background: C.zolty, color: C.czarny, border: "none", padding: "11px 22px", borderRadius: 6, fontWeight: 700, fontSize: 13, cursor: "pointer", fontFamily: "inherit" };
const btnGhost = { background: "transparent", color: C.czarny, border: `1.5px solid ${C.czarny}`, padding: "10px 18px", borderRadius: 6, fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" };
const btnGhostDark = { background: "transparent", color: C.bialy, border: `1.5px solid ${C.bialy}`, padding: "8px 16px", borderRadius: 6, fontWeight: 600, fontSize: 13, cursor: "pointer", fontFamily: "inherit" };
// Jeden wygląd i jedna nazwa przycisku eksportu do Excela w całym generatorze.
const ETYKIETA_EXCEL = "⤓ Pobierz Excel";
const btnExcel = { background: C.zolty, color: C.czarny, border: "none", padding: "9px 16px", borderRadius: 6, fontWeight: 700, fontSize: 12.5, cursor: "pointer", fontFamily: "inherit", whiteSpace: "nowrap" };
const miniBtn = { background: C.bialy, border: `1px solid ${C.linia}`, borderRadius: 4, padding: "5px 12px", fontSize: 12, cursor: "pointer", fontFamily: "inherit" };
// Plakietka wstrzymanej inwestycji — spójna w koordynacji i „Kto co prowadzi".
const odznakaWstrzymana = { fontSize: 10.5, fontWeight: 700, color: "#B9791A", background: "#FBF0DC", padding: "1px 6px", borderRadius: 4, marginLeft: 6, verticalAlign: "middle" };
const pPDF = { margin: "2px 0", fontSize: 12.5 };
const thHarm = { background: C.czarny, color: "#FFFFFF", fontFamily: C.mono, fontSize: 8.5, fontWeight: 400, letterSpacing: "0.05em", textTransform: "uppercase", padding: "8px 6px", textAlign: "center" };
const tdHarm = { padding: "3px 6px", border: `1px solid ${C.linia}`, textAlign: "center" };
const cellInp = { border: "none", background: "transparent", fontSize: 13, fontFamily: "inherit", padding: "4px 2px", width: "100%", boxSizing: "border-box" };
const thHarmPdf = { background: C.czarny, color: C.zolty, fontSize: 9.5, fontWeight: 700, padding: "5px 4px", textAlign: "center", border: `1px solid ${C.grafit}` };
const tdHarmPdf = { padding: "4px", border: `1px solid ${C.linia}`, textAlign: "center", fontSize: 10.5 };
const thArch = { color: C.zolty, fontSize: 11, fontWeight: 700, textTransform: "uppercase", letterSpacing: 0.5, padding: "12px 14px", textAlign: "center" };
// Nagłówek tabeli admina — mono, dolna kreska w kolorze atramentu (jak .atbl th w mockupie).
const thAdm = { fontFamily: C.mono, fontSize: 9.5, fontWeight: 400, letterSpacing: "0.1em", textTransform: "uppercase", color: C.szary, textAlign: "left", padding: "10px 12px", borderBottom: `2px solid ${C.czarny}` };
const tdArch = { padding: "12px 14px", color: C.czarny, verticalAlign: "middle" };

const globalCSS = `
  * { box-sizing: border-box; }
  select:focus, input:focus, textarea:focus { outline: 2px solid ${C.zolty}; outline-offset: 0; border-color: ${C.zolty}; }
  button:disabled { opacity: 0.4; cursor: not-allowed; }
  @keyframes ai-obrot { to { transform: rotate(360deg); } }
  .ai-kolko { animation: ai-obrot 0.8s linear infinite; }
  /* Aplikacja zainstalowana (PWA) na iPhonie z notchem: odsuń pasek od krawędzi. */
  .nav-pasek { padding-top: env(safe-area-inset-top) !important; }
  footer { padding-bottom: env(safe-area-inset-bottom); }
  @media screen and (max-width: 820px) {
    .nar-siatka { grid-template-columns: minmax(0, 1fr) !important; }
  }
  @media screen and (max-width: 640px) {
    /* --- Telefon: pasek nawigacji — logo + „☰ Menu”, zakładki w rozwijanej liście --- */
    .nav-wnetrze { padding: 10px 14px !important; flex-wrap: wrap !important; }
    .nav-mob-btn { display: flex !important; }
    .nav-lista { display: none !important; width: 100%; flex-direction: column; align-items: stretch !important; gap: 6px !important; padding: 4px 0 6px; }
    .nav-lista.otwarte { display: flex !important; }
    .nav-lista > button { width: 100%; text-align: left; padding: 12px 14px !important; font-size: 12px !important; }
    .nav-email { margin: 6px 0 2px !important; flex-wrap: wrap; word-break: break-all; }
    /* --- Treść: mniejsze marginesy, iOS nie powiększa ekranu przy polach (16px) --- */
    .sekcja-tytul { white-space: normal !important; letter-spacing: 0.08em !important; }
    section[style*="padding: 22px"] { padding: 16px 14px !important; }
    main input[placeholder^="Szukaj"] { width: 100% !important; }
    main { padding-left: 12px !important; padding-right: 12px !important; padding-top: 18px !important; }
    input, select, textarea { font-size: 16px !important; }
    /* --- Dolny pasek formularza: krótka informacja + przyciski 2×2 zamiast 4 w kolumnie --- */
    .stopka-wnetrze { flex-direction: column; align-items: stretch !important; padding: 8px 10px !important; gap: 6px !important; }
    .stopka-info { font-size: 11px !important; max-width: none !important; line-height: 1.35 !important; }
    .stopka-akcje { display: grid !important; grid-template-columns: 1fr 1fr; gap: 6px !important; }
    .stopka-akcje button { width: 100%; padding: 10px 6px !important; font-size: 13px !important; }
    .ekran-formularz { padding-bottom: 190px !important; }
    /* --- Wpływy: nagłówek kontraktu w kolumnie, kwoty do lewej --- */
    .wpl-kontrakt-nagl { padding: 12px 12px !important; gap: 8px !important; }
    .wpl-kwoty { text-align: left !important; width: 100%; }
    /* --- Wpływy: tabele transz i kalendarza jako karty (bez przewijania w bok) --- */
    table.wpl-karty, .tabela-scroll-own table.wpl-karty { display: block !important; width: 100% !important; max-width: 100%; overflow: visible; }
    table.wpl-karty thead { display: none; }
    table.wpl-karty tbody { display: block; }
    table.wpl-karty tr { display: grid !important; grid-template-columns: 1fr 1fr; gap: 6px 12px; padding: 10px 8px; border-bottom: 1px solid #E5E1D8; }
    table.wpl-karty td { display: block; border: none !important; padding: 0 !important; white-space: normal !important; text-align: left !important; min-width: 0 !important; position: static !important; }
    table.wpl-karty td[data-l]::before { content: attr(data-l); display: block; font-family: ${C.mono}; font-size: 9.5px; letter-spacing: 0.06em; text-transform: uppercase; color: #8A867E; margin-bottom: 2px; }
    table.wpl-karty td.wpl-szer, table.wpl-karty td.wpl-akcje { grid-column: 1 / -1; }
    table.wpl-karty td:empty { display: none; }
    table.wpl-karty td input, table.wpl-karty td select { width: 100% !important; margin-left: 0 !important; margin-top: 4px; }
    table.wpl-karty td.wpl-akcje button { padding: 9px 12px !important; }
    /* Szerokie tabele na telefonie: własne poziome przewijanie zamiast rozpychania strony.
       Tylko ekran (screen) i wąski — laptop oraz druk PDF nietknięte.
       display:block daje przewijanie; width:max-content wymusza, by tabela nie ściskała
       kolumn poniżej ich naturalnej szerokości (dzięki temu pojawia się pasek, a nie obcięcie). */
    table { display: block; overflow-x: auto; -webkit-overflow-scrolling: touch; width: max-content; max-width: 100%; }
    /* Tabele, które MAJĄ już własny kontener przewijania (np. harmonogram) — nie nakładaj
       drugiego mechanizmu, bo zagnieżdżone przewijania blokują dojazd do końca. */
    .tabela-scroll-own { overflow-x: auto; -webkit-overflow-scrolling: touch; }
    .tabela-scroll-own table { display: table; width: 100%; }
    /* Wiersz raportu w archiwum: na telefonie przyciski akcji dostają pełny wiersz
       i zawijają się od lewej, żeby „Usuń" nie wychodził poza kartę. */
    .arow-act { width: 100%; justify-content: flex-start !important; }
  }
`;
const printCSS = `
  /* Granica między stronami fotograficznymi w podglądzie na ekranie (nie w druku) */
  @media screen {
    .foto-strona-break { border-top: 2px dashed #ccc; padding-top: 18px; margin-top: 10px; }
  }
  /* Podgląd raportu na telefonie — bez tego szeroki harmonogram (i cashflow)
     rozpychał stronę i był obcinany przy prawej krawędzi ekranu.
     1) Zmniejszamy ogromny (56px) padding kartki, żeby treść miała więcej miejsca.
     2) Szerokie tabele dostają WŁASNE poziome przewijanie zamiast obcięcia —
        display:block + width:max-content zachowuje naturalne szerokości kolumn
        (daty się nie łamią), a max-width:100% + overflow-x:auto daje pasek.
     Dotyczy tylko ekranu telefonu — druk PDF (@media print) nietknięty. */
  @media screen and (max-width: 640px) {
    /* Okładka „magazynowa": grafika bleeduje (padding 0), padding jest na .cover-body. */
    .pdf-cover { padding: 0 !important; }
    .pdf-cover .cover-body { padding: 4px 18px 26px !important; }
    .pdf-cover .cover-bar { padding: 18px 18px !important; }
    .pdf-content { padding: 6px 18px 30px !important; }
    /* Okładka: skalujemy wielkie napisy, żeby nie rozpychały iPhone'a. */
    .pdf-cover .cover-num { font-size: 64px !important; }
    .pdf-cover .cover-proj { font-size: 26px !important; }
    .pdf-cover .cover-daty { gap: 10px !important; row-gap: 14px !important; }
    .pdf-page table {
      display: block;
      overflow-x: auto;
      -webkit-overflow-scrolling: touch;
      width: max-content;
      max-width: 100%;
    }
  }
  /* Wymuszenie druku kolorów tła i grafik — kluczowe dla czarnych pasków i żółtych akcentów */
  * {
    -webkit-print-color-adjust: exact !important;
    print-color-adjust: exact !important;
    color-adjust: exact !important;
  }
  @media print {
    .noprint { display: none !important; }
    html, body { background: white !important; }
    .pdf-page { box-shadow: none !important; margin: 0 !important; max-width: 100% !important; padding: 0 !important; }
    @page { size: A4; margin: 14mm; }
    figure, tr, .blok-pdf { break-inside: avoid; page-break-inside: avoid; }
    .foto-pdf { break-inside: avoid; page-break-inside: avoid; }
    .foto-rzad { break-inside: avoid; page-break-inside: avoid; }
    .foto-pdf img, .harm-pdf img, .foto-rzad img { break-inside: avoid; page-break-inside: avoid; object-fit: contain; }
    /* Strony fotograficzne — wersja odporna na Safari/WebKit.
       Zamiast sztywnej wysokości 267mm (Safari zaokrągla inaczej niż Chrome,
       blok wychodził poza stronę i overflow:hidden OBCINAŁ zdjęcia) każda
       strona fotograficzna ma wysokość auto, twardy podział strony przed sobą
       i JAWNE limity wysokości zdjęć w mm — z zapasem względem obszaru druku
       (269mm). Nic nie jest przycinane, bo nic nie może przekroczyć strony. */
    .foto-strona { height: auto !important; min-height: 0 !important; max-height: none !important; overflow: visible !important; break-inside: avoid; page-break-inside: avoid; margin-bottom: 0 !important; }
    .foto-strona .foto-fig { flex: 0 0 auto !important; min-height: 0 !important; break-inside: avoid; page-break-inside: avoid; }
    /* 1 zdjęcie (pionowe) na stronę: 225mm + podpis + nagłówek sekcji < 269mm */
    .foto-n1 img { max-height: 225mm !important; }
    /* 2 zdjęcia (poziome) na stronę: 2×110mm + podpisy + odstęp < 269mm */
    .foto-n2 img { max-height: 110mm !important; }
    .foto-strona-break { break-before: page !important; page-break-before: always !important; }
    /* Sekcja "Dokumentacja fotograficzna" ZAWSZE zaczyna się od nowej strony */
    .foto-sekcja { break-before: page !important; page-break-before: always !important; margin-top: 0 !important; }
    .foto-strona img { object-fit: contain; max-width: 100% !important; width: auto !important; height: auto !important; }
    /* Nagłówek sekcji nie może zostać sam na końcu strony — zawsze idzie z treścią */
    .blokpdf-naglowek { break-after: avoid !important; page-break-after: avoid !important; break-inside: avoid !important; page-break-inside: avoid !important; }
    .klucz-daty { break-inside: avoid; page-break-inside: avoid; }
    .lamanie-strony { break-before: page !important; page-break-before: always !important; display: block; height: 0; }
    /* Cashflow — cała macierz jako całość: mieści się albo w całości przechodzi na nową stronę */
    .strona-cashflow { break-inside: avoid; page-break-inside: avoid; }
    /* Grafika okładki w druku — duża, ale z zapasem, by grafika + kluczowe daty
       zmieściły się razem na stronie tytułowej (obszar druku A4 ≈ 269 mm). */
    .cover-foto { max-height: 150mm !important; width: 100% !important; object-fit: cover !important; }
  }
`;







