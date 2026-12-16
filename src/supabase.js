// ============================================================================
//  supabase.js  —  warstwa połączenia z bazą Supabase dla Generatora Raportów
// ----------------------------------------------------------------------------
//  Zawiera:
//   - klienta Supabase (createClient)
//   - listaAktywnychProjektow()  -> nazwy budów do datalisty (kontrola admina)
//   - pobierzKolejnyNumer(projekt) -> auto-numeracja z bazy (odpowiednik Flow 1)
//   - pobierzOstatniRaport(projekt) -> dane poprzedniego raportu do wczytania
//   - wgrajZdjecia(pliki, prefix) -> upload do Storage, zwraca [{url, opis}]
//   - wgrajPojedynczyObraz(plik, prefix) -> upload jednego obrazu, zwraca url
//   - zapiszRaport(form, projektId) -> insert do tabeli raporty
//   - mapFormNaWiersz / mapWierszNaForm -> tłumaczenie pól JSX <-> kolumny bazy
//
//  WAŻNE: klucz poniżej to PUBLISHABLE KEY (sb_publishable_...). Jest jawny i
//  bezpiecznie trafia do front-endu — ALE chroni go wyłącznie Row Level Security.
//  W trybie testowym polityki są otwarte (rola anon ma pełny dostęp). Przed
//  wpuszczeniem prawdziwych danych włącz logowanie i zamień polityki test_*.
// ============================================================================

import { createClient } from "@supabase/supabase-js";

const SUPABASE_URL = "https://fkhdahzreannrunlsphr.supabase.co";
const SUPABASE_KEY = "sb_publishable_oCBaIHLyv0PTRn48lVQbGQ_SOw8vG7d";

// Nazwa bucketu na zdjęcia — musi być identyczna jak utworzony w panelu Storage.
const BUCKET = "raporty-zdjecia";

// Link „resetu hasła" z e-maila (wysłany z aplikacji albo ręcznie z panelu
// Supabase → Authentication) wraca do aplikacji z `type=recovery` w adresie
// i loguje użytkownika sesją odzyskiwania. Klient Supabase czyści adres zaraz
// po starcie, a zdarzenie PASSWORD_RECOVERY może przyjść, zanim komponent
// zdąży się zapisać na nasłuch — dlatego odczytujemy to synchronicznie TU,
// przed createClient. Flaga w sessionStorage przetrwa odświeżenie strony,
// żeby nie dało się „przeskoczyć" ustawienia nowego hasła.
const KLUCZ_ODZYSKIWANIA = "abyard_odzyskiwanie_hasla";
const adresStartowy = typeof window !== "undefined" ? window.location.hash + "&" + window.location.search : "";
if (/[#&?]type=recovery\b/.test(adresStartowy)) {
  try { sessionStorage.setItem(KLUCZ_ODZYSKIWANIA, "1"); } catch {}
}
// Link wygasły / już użyty: Supabase dokleja error_code (np. otp_expired).
export const bladLinkuAuth = (() => {
  const m = adresStartowy.match(/error_description=([^&]*)/);
  if (!m) return "";
  return /otp_expired|expired/i.test(adresStartowy)
    ? "Link z e-maila wygasł lub został już użyty. Wyślij nowy link do resetu hasła."
    : "Link z e-maila jest nieprawidłowy. Wyślij nowy link do resetu hasła.";
})();

export function czyOdzyskiwanieHasla() {
  try { return sessionStorage.getItem(KLUCZ_ODZYSKIWANIA) === "1"; } catch { return false; }
}
export function oznaczOdzyskiwanieHasla(wl) {
  try {
    if (wl) sessionStorage.setItem(KLUCZ_ODZYSKIWANIA, "1");
    else sessionStorage.removeItem(KLUCZ_ODZYSKIWANIA);
  } catch {}
}

export const supabase = createClient(SUPABASE_URL, SUPABASE_KEY);

/* ===========================================================================
   AUTH: logowanie, rejestracja, sesja, rola
   =========================================================================== */

// Rejestracja (e-mail + hasło). Z potwierdzeniem e-mail włączonym w Supabase
// użytkownik dostaje link aktywacyjny i nie jest zalogowany od razu.
export async function zarejestruj(email, haslo) {
  const { data, error } = await supabase.auth.signUp({ email, password: haslo });
  if (error) throw error;
  return data;
}

// Logowanie.
export async function zaloguj(email, haslo) {
  const { data, error } = await supabase.auth.signInWithPassword({ email, password: haslo });
  if (error) throw error;
  return data;
}

// Wylogowanie.
export async function wyloguj() {
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// Reset hasła (wysyła e-mail z linkiem). Link wraca na bieżący adres aplikacji
// (musi być na liście Redirect URLs w Supabase, inaczej użyty zostanie Site URL).
export async function resetHasla(email) {
  const { error } = await supabase.auth.resetPasswordForEmail(email, {
    redirectTo: window.location.origin + window.location.pathname,
  });
  if (error) throw error;
}

// Ustawienie nowego hasła dla zalogowanego użytkownika (po linku resetu).
export async function ustawNoweHaslo(haslo) {
  const { error } = await supabase.auth.updateUser({ password: haslo });
  if (error) throw error;
  oznaczOdzyskiwanieHasla(false);
}

// Bieżąca sesja (lub null).
export async function biezacaSesja() {
  const { data } = await supabase.auth.getSession();
  return data?.session || null;
}

// Nasłuch zmian logowania/wylogowania. cb(session, event) wołane przy każdej zmianie.
export function naZmianeAuth(cb) {
  const { data } = supabase.auth.onAuthStateChange((event, session) => {
    if (event === "PASSWORD_RECOVERY") oznaczOdzyskiwanieHasla(true);
    if (event === "SIGNED_OUT") oznaczOdzyskiwanieHasla(false);
    cb(session, event);
  });
  return () => data?.subscription?.unsubscribe?.();
}

// Profil bieżącego użytkownika (id, email, rola). null gdy niezalogowany.
export async function mojProfil() {
  const { data: u } = await supabase.auth.getUser();
  if (!u?.user) return null;
  const { data, error } = await supabase
    .from("uzytkownicy")
    .select("id, email, rola, imie_nazwisko")
    .eq("id", u.user.id)
    .maybeSingle();
  if (error) throw error;
  // Gdyby trigger nie zdążył — konto bez roli (czeka na nadanie uprawnień przez admina).
  return data || { id: u.user.id, email: u.user.email, rola: "oczekuje" };
}

// Role: "admin" | "pm" | "ksiegowosc" | "oczekuje". Sprawdzenia ról w jednym miejscu.
//   ksiegowosc — WYŁĄCZNIE moduł „Wpływy od kontrahentów” (bez raportów i archiwum),
//   oczekuje   — nowe konto: ekran „Oczekiwanie na nadanie uprawnień”, dopóki
//                admin nie nada roli (baza i tak nie wyda takiemu kontu danych).
export const ROLE = { pm: "PM", ksiegowosc: "Księgowość", handlowiec: "Handlowiec B2C", admin: "Admin", oczekuje: "Oczekuje" };
export const czekaNaRole = (p) => !p || !["admin", "pm", "ksiegowosc", "handlowiec"].includes(p.rola);
export const jestAdmin = (p) => p?.rola === "admin";
export const jestKsiegowosc = (p) => p?.rola === "ksiegowosc";
// Handlowiec B2C: tylko Narada (podgląd + wpisy „Zaawansowanie / stan”) i Wpływy (podgląd).
export const jestHandlowiec = (p) => p?.rola === "handlowiec";
export const mozeKsiegowac = (p) => jestAdmin(p) || jestKsiegowosc(p);

/* ===========================================================================
   PRZYPISANIA I ROLE (panel admina)
   =========================================================================== */

// Lista wszystkich użytkowników (dla panelu admina).
export async function listaUzytkownikow() {
  const { data, error } = await supabase
    .from("uzytkownicy")
    .select("id, email, rola, imie_nazwisko, pojemnosc, inne_obowiazki")
    .order("imie_nazwisko", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return data || [];
}

// Nazwa do wyświetlenia: imię i nazwisko, a gdy brak — e-mail (fallback).
export function nazwaOsoby(u) {
  if (!u) return "";
  return (u.imie_nazwisko && u.imie_nazwisko.trim()) ? u.imie_nazwisko : (u.email || "—");
}

// Słownik zakresów (kod, nazwa, punkty, kolejnosc) — posortowany.
export async function listaZakresow() {
  const { data, error } = await supabase
    .from("zakresy")
    .select("kod, nazwa, punkty, kolejnosc")
    .order("kolejnosc", { ascending: true });
  if (error) throw error;
  return data || [];
}

// Ustaw zakres i/lub termin zakończenia inwestycji (admin).
export async function ustawKoordynacjeProjektu(projektId, pola) {
  const { error } = await supabase.from("projekty").update(pola).eq("id", projektId);
  if (error) throw error;
}

// Ustaw domyślną punktację danego zakresu — GLOBALNIE (słownik zakresów, admin).
// Wpływa na domyślne punkty wszystkich inwestycji tego zakresu (dopóki na
// przypisaniu nie wpisano wartości nadpisującej).
export async function ustawPunktyZakresu(kod, punkty) {
  const { error } = await supabase
    .from("zakresy")
    .update({ punkty: (punkty === "" || punkty == null) ? null : Number(punkty) })
    .eq("kod", kod);
  if (error) throw error;
}

// Ustaw punkty PM za daną inwestycję (na wierszu przypisania).
export async function ustawPunktyPrzypisania(przypisanieId, punkty) {
  const { error } = await supabase
    .from("przypisania")
    .update({ punkty: (punkty === "" || punkty == null) ? null : Number(punkty) })
    .eq("id", przypisanieId);
  if (error) throw error;
}

// Ustaw pojemność / inne obowiązki / imię i nazwisko PM (admin).
export async function ustawDanePM(uzytkownikId, pola) {
  const { error } = await supabase.from("uzytkownicy").update(pola).eq("id", uzytkownikId);
  if (error) throw error;
}

// Lista przypisań (uzytkownik <-> projekt). Zwraca surowe pary.
export async function listaPrzypisan() {
  const { data, error } = await supabase
    .from("przypisania")
    .select("id, uzytkownik, projekt_id, punkty");
  if (error) throw error;
  return data || [];
}

// Przypisz PM-a do budowy.
export async function dodajPrzypisanie(uzytkownik, projektId) {
  const { error } = await supabase
    .from("przypisania")
    .insert({ uzytkownik, projekt_id: projektId });
  if (error) throw error;
}

// Usuń przypisanie.
export async function usunPrzypisanie(id) {
  const { error } = await supabase.from("przypisania").delete().eq("id", id);
  if (error) throw error;
}

// Zmień rolę użytkownika (admin / pm / ksiegowosc).
export async function ustawRole(uzytkownikId, rola) {
  const { error } = await supabase
    .from("uzytkownicy")
    .update({ rola })
    .eq("id", uzytkownikId);
  if (error) throw error;
}

// Dodaj nową inwestycję (admin).
export async function dodajProjekt(nazwa) {
  const { data, error } = await supabase
    .from("projekty")
    .insert({ nazwa, aktywny: true })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Włącz/wyłącz inwestycję (admin) — wyłączona znika z listy wyboru.
export async function ustawAktywnoscProjektu(projektId, aktywny) {
  const { error } = await supabase
    .from("projekty")
    .update({ aktywny })
    .eq("id", projektId);
  if (error) throw error;
}

/* ---------------------------------------------------------------------------
   PROJEKTY DLA BIEŻĄCEGO UŻYTKOWNIKA (lista wyboru przy tworzeniu raportu)
   - admin: wszystkie aktywne budowy
   - pm: tylko aktywne budowy, do których jest przypisany
--------------------------------------------------------------------------- */
export async function projektyDoWyboru(profil, przypisania) {
  const wszystkie = await listaAktywnychProjektow();
  if (profil?.rola === "admin") return wszystkie;
  const moje = new Set((przypisania || []).map((p) => p.projekt_id));
  return wszystkie.filter((p) => moje.has(p.id));
}

/* ---------------------------------------------------------------------------
   LISTA PROJEKTÓW
   Zwraca tablicę obiektów {id, nazwa} dla aktywnych budów.
   Źródło prawdy dla datalisty — administrator zarządza tym w tabeli projekty.
--------------------------------------------------------------------------- */
// `utworzono` = data dodania inwestycji do bazy; kafle archiwum na jej podstawie
// dają świeżo dodanym budowom czas na pierwszy raport, zamiast od razu pokazywać
// je jako zaległe.
export async function listaAktywnychProjektow() {
  const { data, error } = await supabase
    .from("projekty")
    .select("id, nazwa, zakres, termin_zakonczenia, wstrzymana, utworzono")
    .eq("aktywny", true)
    .order("nazwa", { ascending: true });
  if (error) throw error;
  return data || [];
}

// Lista NIEAKTYWNYCH (zakończonych/zarchiwizowanych) inwestycji.
export async function listaNieaktywnychProjektow() {
  const { data, error } = await supabase
    .from("projekty")
    .select("id, nazwa, zakres, termin_zakonczenia, wstrzymana")
    .eq("aktywny", false)
    .order("nazwa", { ascending: true });
  if (error) throw error;
  return data || [];
}

// Daty inwestycji liczone z NAJNOWSZEGO raportu każdej z nich — JEDNO zapytanie
// obsługujące oba końce osi (harmonogram bywa duży, więc nie czytamy go dwa razy):
//   koniec — najpóźniejsza data z harmonogramu (koniec/rzecz/start), a gdy
//            harmonogram pusty: pole zakonczenie_robot,
//   start  — pole rozpoczecie, a gdy puste: najwcześniejszy start z harmonogramu.
// Zwraca mapę { projekt_id: { start, koniec } } (wartości: "YYYY-MM-DD" | null).
export async function terminyZRaportow() {
  const { data, error } = await supabase
    .from("raporty")
    .select("projekt_id, data_opracowania, rozpoczecie, zakonczenie_robot, harmonogram")
    .order("data_opracowania", { ascending: false });
  if (error) throw error;
  const mapa = {};
  for (const r of (data || [])) {
    if (mapa[r.projekt_id] !== undefined) continue; // mamy już najnowszy (sortowanie malejące)
    let najp = "", najw = "";
    const zbierz = (w) => {
      for (const key of ["koniec", "rzecz", "start"]) {
        const v = w?.[key];
        if (v && v > najp) najp = v;
      }
      if (w?.start && (!najw || w.start < najw)) najw = w.start;
      if (Array.isArray(w?.pod)) w.pod.forEach(zbierz);
    };
    (Array.isArray(r.harmonogram) ? r.harmonogram : []).forEach(zbierz);
    if (!najp && r.zakonczenie_robot) najp = r.zakonczenie_robot;
    mapa[r.projekt_id] = { start: r.rozpoczecie || najw || null, koniec: najp || null };
  }
  return mapa;
}

// Same terminy ZAKOŃCZENIA (mapa { projekt_id: "YYYY-MM-DD" }) — wygodne tam,
// gdzie start nie jest potrzebny (panel koordynacji).
export async function terminyZHarmonogramu() {
  const pelne = await terminyZRaportow();
  return Object.fromEntries(Object.entries(pelne).map(([id, t]) => [id, t.koniec]));
}

/* ---------------------------------------------------------------------------
   ID PROJEKTU PO NAZWIE
   Potrzebne przy zapisie raportu (raporty.projekt_id) i przy numeracji.
--------------------------------------------------------------------------- */
export async function idProjektuPoNazwie(nazwa) {
  const { data, error } = await supabase
    .from("projekty")
    .select("id")
    .eq("nazwa", nazwa)
    .maybeSingle();
  if (error) throw error;
  return data ? data.id : null;
}

/* ---------------------------------------------------------------------------
   KOLEJNY NUMER RAPORTU  (odpowiednik logiki Flow 1)
   Pobiera najwyższy istniejący numer dla danego projektu i zwraca +1.
   Gdy brak raportów (pierwszy raport budowy) -> zwraca 1.
--------------------------------------------------------------------------- */
export async function pobierzKolejnyNumer(projektId) {
  if (!projektId) return 1;
  const { data, error } = await supabase
    .from("raporty")
    .select("numer")
    .eq("projekt_id", projektId)
    .order("numer", { ascending: false })
    .limit(1);
  if (error) throw error;
  if (!data || data.length === 0) return 1;
  return (parseInt(data[0].numer, 10) || 0) + 1;
}

/* ---------------------------------------------------------------------------
   OSTATNI RAPORT PROJEKTU
   Zwraca pełny wiersz ostatniego raportu (do wczytania pól w formularzu),
   albo null gdy to pierwszy raport tej budowy.
--------------------------------------------------------------------------- */
export async function pobierzOstatniRaport(projektId) {
  if (!projektId) return null;
  const { data, error } = await supabase
    .from("raporty")
    .select("*")
    .eq("projekt_id", projektId)
    .order("numer", { ascending: false })
    .limit(1);
  if (error) throw error;
  return data && data.length > 0 ? data[0] : null;
}

/* ---------------------------------------------------------------------------
   ARCHIWUM: LISTA WSZYSTKICH RAPORTÓW (lekka — bez zdjęć/grafik)
   Zwraca raporty z dołączoną nazwą budowy, posortowane: najnowsze na górze.
   Pola ciężkie (zdjecia, harmonogram, grafika) pomijamy — dociągamy dopiero
   przy otwarciu konkretnego raportu (pobierzRaportPoId).
--------------------------------------------------------------------------- */
export async function listaWszystkichRaportow() {
  const { data, error } = await supabase
    .from("raporty")
    .select(
      "id, numer, okres_od, okres_do, data_opracowania, opracowal, podsumowanie, adres, pnu, pnu_nie_dotyczy, zakonczenie_robot, harmonogram, utworzono, utworzony_przez, edycja_do, projekt_id, projekty(nazwa)"
    )
    .order("data_opracowania", { ascending: false, nullsFirst: false });
  if (error) throw error;
  return (data || []).map((r) => ({
    ...r,
    nazwaProjektu: r.projekty?.nazwa || "(nieznana budowa)",
  }));
}

/* ---------------------------------------------------------------------------
   ARCHIWUM: PEŁNY RAPORT PO ID (ze zdjęciami, harmonogramem, grafiką)
   Używane przy otwarciu podglądu konkretnego raportu.
--------------------------------------------------------------------------- */
export async function pobierzRaportPoId(id) {
  const { data, error } = await supabase
    .from("raporty")
    .select("*, projekty(nazwa)")
    .eq("id", id)
    .single();
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------------------------------
   USUWANIE RAPORTU (tylko admin — pilnuje tego polityka RLS rap_admin_delete)
   Kolejność: najpierw pliki ze Storage (zdjęcia, grafika, harmonogramy),
   potem wiersz z tabeli. Jeśli usunięcie części plików się nie powiedzie,
   raport i tak kasujemy — osierocone pliki zgłaszamy w zwrotce.
--------------------------------------------------------------------------- */
// Publiczny URL -> ścieżka w buckecie (".../object/public/raporty-zdjecia/<ścieżka>")
function sciezkaZUrl(url) {
  if (!url || typeof url !== "string") return null;
  const znacznik = `/object/public/${BUCKET}/`;
  const i = url.indexOf(znacznik);
  if (i === -1) return null;
  // dekoduj %xx (np. %20), bo storage.remove oczekuje surowej ścieżki
  try { return decodeURIComponent(url.slice(i + znacznik.length)); }
  catch { return url.slice(i + znacznik.length); }
}

export async function usunRaport(id) {
  // 1. Pobierz raport z polami plikowymi
  const { data: r, error: e1 } = await supabase
    .from("raporty")
    .select("id, zdjecia, grafika_url, harmonogram_urls")
    .eq("id", id)
    .single();
  if (e1) throw e1;

  // 2. Zbierz wszystkie ścieżki plików
  const urle = [
    ...((r.zdjecia || []).map((z) => z?.url)),
    r.grafika_url,
    ...((r.harmonogram_urls || [])),
  ];
  const sciezki = urle.map(sciezkaZUrl).filter(Boolean);

  // 3. Usuń pliki ze Storage (jeśli są)
  let nieusuniete = 0;
  if (sciezki.length > 0) {
    const { error: e2 } = await supabase.storage.from(BUCKET).remove(sciezki);
    if (e2) {
      console.error("Storage remove:", e2);
      nieusuniete = sciezki.length; // nie przerywamy — raport i tak kasujemy
    }
  }

  // 4. Usuń wiersz raportu
  const { error: e3 } = await supabase.from("raporty").delete().eq("id", id);
  if (e3) throw e3;

  return { plikow: sciezki.length, nieusuniete };
}

/* ---------------------------------------------------------------------------
   ARCHIWUM: PRZEGLĄD ZBIORCZY BUDÓW
   Dla każdej budowy: liczba raportów, numer i data ostatniego, status z
   podsumowania ostatniego raportu. Liczone po stronie aplikacji z listy.
--------------------------------------------------------------------------- */
export function przegladBudow(raporty) {
  const mapa = new Map();
  for (const r of raporty) {
    const klucz = r.nazwaProjektu;
    if (!mapa.has(klucz)) {
      mapa.set(klucz, { nazwa: klucz, liczba: 0, ostatni: null });
    }
    const wpis = mapa.get(klucz);
    wpis.liczba += 1;
    // "ostatni" = raport z najpóźniejszą datą opracowania (a gdy brak daty — z najwyższym numerem)
    if (!wpis.ostatni || nowszy(r, wpis.ostatni)) wpis.ostatni = r;
  }
  return Array.from(mapa.values()).sort((a, b) =>
    a.nazwa.localeCompare(b.nazwa, "pl")
  );
}

// Czy raport a jest "nowszy" niż b — wg daty opracowania, a przy remisie/braku wg numeru
function nowszy(a, b) {
  const da = a.data_opracowania || "";
  const db = b.data_opracowania || "";
  if (da && db && da !== db) return da > db;
  if (da && !db) return true;
  if (!da && db) return false;
  return (a.numer || 0) > (b.numer || 0);
}

/* ---------------------------------------------------------------------------
   UPLOAD POJEDYNCZEGO OBRAZU (grafika inwestycji / obraz harmonogramu)
   plik: File. prefix: folder logiczny w buckecie (np. "OBOZOWA/nr5").
   Zwraca publiczny URL.
--------------------------------------------------------------------------- */
export async function wgrajPojedynczyObraz(plik, prefix = "ogolne") {
  const sciezka = `${prefix}/${Date.now()}_${bezpiecznaNazwa(plik.name)}`;
  const { error } = await supabase.storage.from(BUCKET).upload(sciezka, plik, {
    cacheControl: "3600",
    upsert: false,
  });
  if (error) throw error;
  const { data } = supabase.storage.from(BUCKET).getPublicUrl(sciezka);
  return data.publicUrl;
}

/* ---------------------------------------------------------------------------
   UPLOAD WIELU ZDJĘĆ (dokumentacja fotograficzna)
   pliki: tablica {file, opis}. Zwraca [{url, opis}].
--------------------------------------------------------------------------- */
export async function wgrajZdjecia(pliki, prefix = "zdjecia") {
  const wyniki = [];
  for (const { file, opis, pion } of pliki) {
    const url = await wgrajPojedynczyObraz(file, prefix);
    wyniki.push({ url, opis: opis || "", pion: !!pion });
  }
  return wyniki;
}

/* ---------------------------------------------------------------------------
   KONSERWACJA: kompresja istniejących obrazów w Storage (jednorazowo, z panelu
   admina). Przez pewien czas do bucketa trafiały ORYGINAŁY zdjęć (4000 px, kilka
   MB), bo kompresja dotyczyła tylko podglądu — tu przepakowujemy to, co już leży.
--------------------------------------------------------------------------- */
// Wszystkie ścieżki obrazów referowanych w tabeli raporty (bez duplikatów).
export async function listaObrazowStorage() {
  const { data, error } = await supabase
    .from("raporty")
    .select("zdjecia, grafika_url, harmonogram_urls");
  if (error) throw error;
  const zbior = new Set();
  for (const r of data || []) {
    const urle = [
      ...((r.zdjecia || []).map((z) => z?.url)),
      r.grafika_url,
      ...((r.harmonogram_urls || [])),
    ];
    for (const u of urle) {
      const s = sciezkaZUrl(u);
      if (s) zbior.add(s);
    }
  }
  return [...zbior];
}

// Pobierz obiekt z bucketa jako Blob (do rekompresji w przeglądarce).
export async function pobierzObiektStorage(sciezka) {
  const { data, error } = await supabase.storage.from(BUCKET).download(sciezka);
  if (error) throw error;
  return data; // Blob
}

// Nadpisz TEN SAM obiekt — publiczne URL-e w bazie pozostają ważne.
// Najpierw upsert (UPDATE). Część polityk RLS pozwala tylko na INSERT/DELETE
// (a nie UPDATE); gdy upsert zawiedzie, awaryjnie: usuń stary obiekt i wgraj na
// nowo (INSERT).
//
// BEZPIECZEŃSTWO: usuwamy oryginał TYLKO wtedy, gdy najpierw upewnimy się, że
// mamy prawo wgrać nowy plik. Robimy próbny INSERT skompresowanego pliku pod
// ścieżką tymczasową (obok, ten sam folder → ta sama polityka). Dopiero gdy się
// uda, usuwamy oryginał i wgrywamy plik pod właściwą ścieżką, a próbkę kasujemy.
// Jeśli próbny INSERT się nie powiedzie — NIC nie usuwamy (brak ryzyka utraty).
export async function nadpiszObiektStorage(sciezka, plik) {
  const { error } = await supabase.storage.from(BUCKET).upload(sciezka, plik, {
    contentType: "image/jpeg",
    upsert: true,
    cacheControl: "3600",
  });
  if (!error) return;

  const proba = sciezka.replace(/([^/]+)$/, "._tmp_$1");
  const { error: ePr } = await supabase.storage.from(BUCKET).upload(proba, plik, {
    contentType: "image/jpeg",
    upsert: true,
    cacheControl: "3600",
  });
  if (ePr) {
    // Nie mamy prawa wgrać — zgłoś oryginalny błąd upsert (nic nie usunięto).
    throw new Error(`nadpisanie odrzucone: ${error.message || error}`);
  }
  // Mamy prawo INSERT → bezpiecznie podmieniamy właściwy obiekt.
  await supabase.storage.from(BUCKET).remove([sciezka]);
  const { error: eIns } = await supabase.storage.from(BUCKET).upload(sciezka, plik, {
    contentType: "image/jpeg",
    upsert: false,
    cacheControl: "3600",
  });
  if (eIns) {
    // Skrajnie mało prawdopodobne (INSERT właśnie się udał pod próbą). Zostawiamy
    // kopię `proba` jako ratunek zamiast ją kasować — nic nie ginie bezpowrotnie.
    throw new Error(`podmiana nieudana; kopia zachowana: ${proba} (${eIns.message || eIns})`);
  }
  await supabase.storage.from(BUCKET).remove([proba]); // sukces → sprzątamy próbkę
}

/* ---------------------------------------------------------------------------
   ZAPIS RAPORTU
   form: stan formularza z aplikacji. projektId: uuid z tabeli projekty.
   Zwraca zapisany wiersz.
   UWAGA: zakłada, że zdjęcia/grafiki są już wgrane i form zawiera URL-e
   (zdjecia: [{url,opis}], grafika_url: string, harmonogram_urls: [url]).
--------------------------------------------------------------------------- */
export async function zapiszRaport(form, projektId) {
  const wiersz = mapFormNaWiersz(form, projektId);
  const { data, error } = await supabase
    .from("raporty")
    .insert(wiersz)
    .select()
    .single();
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------------------------------
   AKTUALIZACJA RAPORTU (nadpisanie istniejącego wiersza po ID)
   Używane, gdy poprawiasz raport zapisany w tej samej sesji.
   Numer i projekt nie zmieniają się — nadpisujemy treść.
--------------------------------------------------------------------------- */
export async function aktualizujRaport(id, form, projektId) {
  const wiersz = mapFormNaWiersz(form, projektId);
  const { data, error } = await supabase
    .from("raporty")
    .update(wiersz)
    .eq("id", id)
    .select()
    .single();
  if (error) throw error;
  return data;
}

/* ---------------------------------------------------------------------------
   ODBLOKOWANIE EDYCJI RAPORTU PRZEZ ADMINA
   Ustawia (lub czyści) termin `edycja_do`. Dopóki jest w przyszłości, raport
   może edytować autor oraz PM przypisani do budowy (pilnuje tego polityka RLS
   rap_update_okno_edycji — patrz supabase/edycja_raportu.sql).
   doKiedy: ISO string (np. now()+24h) albo null (cofnięcie okna).
--------------------------------------------------------------------------- */
export async function ustawOknoEdycji(raportId, doKiedy) {
  const { error } = await supabase
    .from("raporty")
    .update({ edycja_do: doKiedy })
    .eq("id", raportId);
  if (error) throw error;
}

/* ---------------------------------------------------------------------------
   MAPOWANIE: stan formularza (camelCase JSX)  ->  wiersz bazy (snake_case)
--------------------------------------------------------------------------- */
export function mapFormNaWiersz(form, projektId) {
  return {
    projekt_id: projektId,
    numer: parseInt(form.numer, 10) || 1,
    okres_od: pustyNaNull(form.okresOd),
    okres_do: pustyNaNull(form.okresDo),
    data_opracowania: pustyNaNull(form.dataOpracowania),
    adres: form.adres || null,
    tytul_zadania: form.tytulZadania || null,
    rozpoczecie: pustyNaNull(form.rozpoczecie),
    zakonczenie_robot: pustyNaNull(form.zakonczenieRobot),
    pnu: pustyNaNull(form.pnu),
    pnu_nie_dotyczy: !!form.pnuNieDotyczy,
    opracowal: form.opracowal || null,
    info_ogolne: form.infoOgolne || null,
    opoznienia: form.opoznienia || null,
    wykonawcy: form.wykonawcy || null,
    przetargi: form.przetargi || null,
    sprawy_budowy: form.sprawyBudowy || null,
    sprawy_inwestora: form.sprawyInwestora || null,
    plac_budowy: form.placBudowy || null,
    podsumowanie: form.podsumowanie || null,
    harmonogram: form.harmonogram || null,
    grafika_url: form.grafikaInwestycji?.url || form.grafika_url || null,
    harmonogram_urls: form.harmonogram_urls || [],
    zdjecia: form.zdjecia || [],
  };
}

/* ---------------------------------------------------------------------------
   MAPOWANIE: wiersz bazy (snake_case)  ->  stan formularza (camelCase JSX)
   Używane przy wczytaniu poprzedniego raportu.
   Zdjęcia z bazy mają {url,opis}; aplikacja w podglądzie używa pola dataUrl
   do <img src> — dlatego dataUrl ustawiamy = url (publiczny link działa tak samo).
--------------------------------------------------------------------------- */
// Douzupełnia puste prognozy (rzecz) datą umowy (koniec) — dla wierszy głównych
// i podpozycji. Naprawia stare raporty przy wczytaniu; zapisze się dopiero, gdy
// użytkownik zapisze raport. Nie nadpisuje istniejących prognoz.
function douzupelnijPrognozy(harmonogram) {
  if (!Array.isArray(harmonogram)) return harmonogram || null;
  return harmonogram.map((w) => {
    const nowy = { ...w };
    if (nowy.koniec && !nowy.rzecz) nowy.rzecz = nowy.koniec;
    if (Array.isArray(w.pod)) {
      nowy.pod = w.pod.map((p) => {
        const np = { ...p };
        if (np.koniec && !np.rzecz) np.rzecz = np.koniec;
        return np;
      });
    }
    return nowy;
  });
}

export function mapWierszNaForm(w) {
  return {
    projekt: "", // nadpisywane nazwą w aplikacji
    numer: String(w.numer ?? "1"),
    okresOd: w.okres_od || "",
    okresDo: w.okres_do || "",
    dataOpracowania: w.data_opracowania || "",
    adres: w.adres || "",
    tytulZadania: w.tytul_zadania || "",
    rozpoczecie: w.rozpoczecie || "",
    zakonczenieRobot: w.zakonczenie_robot || "",
    pnu: w.pnu || "",
    pnuNieDotyczy: !!w.pnu_nie_dotyczy,
    opracowal: w.opracowal || "",
    infoOgolne: w.info_ogolne || "",
    opoznienia: w.opoznienia || "",
    wykonawcy: w.wykonawcy || "",
    przetargi: w.przetargi || "",
    sprawyBudowy: w.sprawy_budowy || "",
    sprawyInwestora: w.sprawy_inwestora || "",
    placBudowy: w.plac_budowy || "",
    podsumowanie: w.podsumowanie || "",
    grafikaInwestycji: w.grafika_url ? { nazwa: "grafika", dataUrl: w.grafika_url, url: w.grafika_url } : null,
    harmonogram: douzupelnijPrognozy(w.harmonogram),
    harmonogram_urls: w.harmonogram_urls || [],
    harmonogramObrazy: (w.harmonogram_urls || []).map((url) => ({ nazwa: "harmonogram", dataUrl: url, url })),
    zdjecia: (w.zdjecia || []).map((z) => ({ nazwa: "zdjecie", dataUrl: z.url, url: z.url, opis: z.opis || "", pion: z.pion })),
  };
}

/* ---------------------------------------------------------------------------
   Pomocnicze
--------------------------------------------------------------------------- */
function pustyNaNull(v) {
  return v && v.trim() !== "" ? v : null;
}
// Mapa polskich znaków, które NFD nie rozkłada (ł, ż mają osobne kody Unicode).
const MAPA_PL = { "ł": "l", "Ł": "L", "ż": "z", "Ż": "Z", "ø": "o", "Ø": "O", "đ": "d", "Đ": "D" };

// Normalizuje dowolny tekst na bezpieczny klucz Storage (ASCII, bez spacji i polskich znaków).
// Używane zarówno dla nazw plików, jak i dla ścieżek (prefixów) w buckecie.
export function bezpiecznyKlucz(tekst) {
  return (tekst || "plik")
    .replace(/[łŁżŻøØđĐ]/g, (z) => MAPA_PL[z] || z)
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9._-]+/g, "_")
    .replace(/_+/g, "_")
    .replace(/^_|_$/g, "");
}

function bezpiecznaNazwa(nazwa) {
  // Storage nie lubi spacji i polskich znaków w ścieżce — normalizujemy.
  return bezpiecznyKlucz(nazwa) || "plik";
}

/* ===========================================================================
   UDOSTĘPNIANIE RAPORTÓW LINKIEM (dla inwestora, bez logowania)
   ---------------------------------------------------------------------------
   Tabela `udostepnienia` + funkcja RPC `raport_po_tokenie` (SECURITY DEFINER)
   — SQL do jednorazowego uruchomienia w Supabase: supabase/udostepnienia.sql.
   Link pokazuje ŻYWĄ wersję raportu (po edycji inwestor widzi stan aktualny).
   =========================================================================== */

// Losowy token linku: 32 znaki [A-Za-z0-9] z crypto — praktycznie nieodgadywalny.
function nowyToken() {
  const abc = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  const buf = new Uint8Array(32);
  crypto.getRandomValues(buf);
  return Array.from(buf, (b) => abc[b % abc.length]).join("");
}

// Tworzy nowy link do raportu. Zwraca wiersz udostępnienia (z tokenem).
export async function utworzUdostepnienie(raportId) {
  const { data: u } = await supabase.auth.getUser();
  const { data, error } = await supabase
    .from("udostepnienia")
    .insert({ raport_id: raportId, token: nowyToken(), utworzyl: u?.user?.id || null })
    .select()
    .single();
  if (error) throw error;
  return data;
}

// Lista linków danego raportu (najnowsze pierwsze).
export async function listaUdostepnien(raportId) {
  const { data, error } = await supabase
    .from("udostepnienia")
    .select("*")
    .eq("raport_id", raportId)
    .order("utworzono", { ascending: false });
  if (error) throw error;
  return data || [];
}

// Unieważnia link (zostaje w historii, ale przestaje działać).
export async function wylaczUdostepnienie(id) {
  const { error } = await supabase
    .from("udostepnienia")
    .update({ wylaczony: true })
    .eq("id", id);
  if (error) throw error;
}

// Publiczne pobranie raportu po tokenie (działa bez logowania — przez RPC).
// Zwraca wiersz raportu + pole projekt_nazwa, albo null gdy link nieaktywny.
export async function raportPoTokenie(token) {
  const { data, error } = await supabase.rpc("raport_po_tokenie", { tok: token });
  if (error) throw error;
  return data;
}

/* ===========================================================================
   ASYSTENT AI (Claude API przez Edge Function `asystent-ai`)
   Klucz API jest wyłącznie w sekretach Supabase — przeglądarka woła funkcję
   z sesją zalogowanego użytkownika. Schemat bazy: supabase/asystent_ai.sql.
   =========================================================================== */

// Dzisiejsza data w czasie polskim ("YYYY-MM-DD") — ta sama granica dnia, której
// używa baza przy limicie „jedna analiza portfela dziennie".
export function dzisPL() {
  return new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Warsaw" }).format(new Date());
}

async function wywolajAsystenta(body) {
  const { data, error } = await supabase.functions.invoke("asystent-ai", { body });
  if (error) {
    // Przy kodzie błędu HTTP komunikat funkcji siedzi w treści odpowiedzi (error.context).
    let msg = error.message || "Błąd asystenta AI";
    try {
      const j = await error.context?.json?.();
      if (j?.blad) msg = j.blad;
    } catch { /* treść nie-JSON — zostaje komunikat ogólny */ }
    throw new Error(msg);
  }
  if (data?.blad) throw new Error(data.blad);
  return data;
}

// Kontrola spójności raportu (dane przygotowane przez aplikację). Zwraca { ocena, uwagi[] }.
export async function kontrolaRaportuAI(raport) {
  return (await wywolajAsystenta({ tryb: "kontrola", raport })).wynik;
}

// Redakcja stylu jednego pola. Zwraca { html, zmiany }.
export async function poprawStylAI(pole, html) {
  return (await wywolajAsystenta({ tryb: "styl", pole, html })).wynik;
}

// Start generowania analizy portfela (tylko admin). Zwraca { id, status: "w_toku" }.
export async function generujAnalizePortfela(dane) {
  return wywolajAsystenta({ tryb: "portfel", dane });
}

// Odbiór wyniku analizy liczonej w tle (Batch API) — Edge Function zapisuje go w bazie.
export async function odbierzAnalizePortfela() {
  return wywolajAsystenta({ tryb: "portfel_status" });
}

// Ostatnie analizy portfela (RLS: tylko admin) — najnowsze na górze.
export async function ostatnieAnalizyPortfela() {
  const { data, error } = await supabase
    .from("analizy_portfela")
    .select("id, dzien, status, uniewazniona, utworzono, zakonczono, utworzyl_nazwa, liczba_inwestycji, tresc, model, blad, zresetowano, batch_id")
    .order("utworzono", { ascending: false })
    .limit(5);
  if (error) throw error;
  return data || [];
}

// Przełącznik resetu dziennej analizy (panel admina).
export async function ustawResetAnalizyPortfela(wlacz) {
  const { error } = await supabase.rpc("ustaw_reset_analizy_portfela", { wlacz });
  if (error) throw error;
}

// Szacowany koszt AI od początku bieżącego miesiąca (RLS: tylko admin).
export async function zuzycieAIMiesiac() {
  const teraz = new Date();
  const od = new Date(teraz.getFullYear(), teraz.getMonth(), 1).toISOString();
  const { data, error } = await supabase
    .from("ai_uzycie")
    .select("tryb, koszt_usd")
    .gte("utworzono", od);
  if (error) throw error;
  const wgTrybu = {};
  let suma = 0;
  for (const r of data || []) {
    const k = Number(r.koszt_usd) || 0;
    suma += k;
    wgTrybu[r.tryb] = (wgTrybu[r.tryb] || { liczba: 0, koszt: 0 });
    wgTrybu[r.tryb].liczba += 1;
    wgTrybu[r.tryb].koszt += k;
  }
  return { suma, wgTrybu, liczba: (data || []).length };
}

// Dwa najnowsze raporty (pełna treść, bez zdjęć) każdej z podanych inwestycji —
// materiał do analizy portfela. Zwraca { projekt_id: [najnowszy, poprzedni] }.
const POLA_DO_ANALIZY =
  "id, projekt_id, numer, okres_od, okres_do, data_opracowania, opracowal, rozpoczecie, zakonczenie_robot, pnu, pnu_nie_dotyczy, info_ogolne, opoznienia, wykonawcy, przetargi, sprawy_budowy, sprawy_inwestora, plac_budowy, podsumowanie, harmonogram";
export async function raportyDoAnalizy(projektIds) {
  const wyniki = await Promise.all(projektIds.map(async (id) => {
    const { data, error } = await supabase
      .from("raporty")
      .select(POLA_DO_ANALIZY)
      .eq("projekt_id", id)
      .order("numer", { ascending: false })
      .limit(2);
    if (error) throw error;
    return [id, data || []];
  }));
  return Object.fromEntries(wyniki);
}

// Raport poprzedzający raport o numerze `numer` tej samej budowy (do kontroli zmian).
export async function poprzedniRaportDoAnalizy(projektId, numer) {
  if (!projektId) return null;
  const { data, error } = await supabase
    .from("raporty")
    .select(POLA_DO_ANALIZY)
    .eq("projekt_id", projektId)
    .lt("numer", parseInt(numer, 10) || 0)
    .order("numer", { ascending: false })
    .limit(1);
  if (error) throw error;
  return data && data.length > 0 ? data[0] : null;
}

/* ===========================================================================
   WPŁYWY OD KONTRAHENTÓW (faktury i zapłaty — NIE mylić z harmonogramem
   finansowym z raportów). Uprawnienia egzekwuje baza (supabase/wplywy.sql):
   PM zmienia tylko transze bez FV (prognozy), Księgowość/Admin — wszystko.
   =========================================================================== */
const POLA_KONTRAKTU = ["projekt_id", "nazwa", "klient", "strona", "status", "wartosc_netto", "stawka_vat",
  "data_zakonczenia", "sprzedawca", "pm_id", "rozliczony", "uwagi", "rozliczanie"];
// Model „jak w Excelu”: transza = data płatności + kwota. Bez nr FV = prognoza PM.
const POLA_PM = ["kontrakt_id", "lp", "opis", "termin_platnosci", "netto", "stawka_vat", "brutto"];
const POLA_KSIEGOWE = ["nr_fv", "data_wystawienia", "brutto", "status_zaplaty"];

// Puste stringi z formularza -> null (kolumny date/numeric nie przyjmą "").
function wybierz(obj, pola) {
  const o = {};
  for (const k of pola) if (k in obj) o[k] = obj[k] === "" ? null : obj[k];
  return o;
}

// Wszystkie kontrakty z pozycjami (posortowane: nazwa kontraktu, lp, data).
export async function listaWplywow() {
  const { data, error } = await supabase
    .from("wplywy_kontrakty")
    .select("*, wplywy_pozycje(*)")
    .order("nazwa", { ascending: true });
  if (error) throw error;
  return (data || []).map((k) => ({
    ...k,
    pozycje: (k.wplywy_pozycje || []).slice().sort((a, b) =>
      (a.lp ?? 9999) - (b.lp ?? 9999) || String(a.utworzono).localeCompare(String(b.utworzono))),
  }));
}

// Lista inwestycji (aktywnych i nieaktywnych) do powiązania kontraktu.
export async function projektyDoWplywow() {
  const { data, error } = await supabase
    .from("projekty")
    .select("id, nazwa, aktywny")
    .order("nazwa", { ascending: true });
  if (error) throw error;
  return data || [];
}

// Przypisania PM↔projekt — do ustalenia, które kontrakty PM może prognozować.
export async function przypisaniaDoWplywow() {
  const { data, error } = await supabase.from("przypisania").select("uzytkownik, projekt_id");
  if (error) throw error;
  return data || [];
}

// Lista osób (do wyboru PM kontraktu).
export async function osobyDoWplywow() {
  const { data, error } = await supabase
    .from("uzytkownicy")
    .select("id, email, rola, imie_nazwisko")
    .order("imie_nazwisko", { ascending: true, nullsFirst: false });
  if (error) throw error;
  return data || [];
}

export async function zapiszKontraktWplywow(k) {
  const wiersz = wybierz(k, POLA_KONTRAKTU);
  const q = k.id
    ? supabase.from("wplywy_kontrakty").update(wiersz).eq("id", k.id)
    : supabase.from("wplywy_kontrakty").insert(wiersz);
  const { data, error } = await q.select().single();
  if (error) throw error;
  return data;
}

export async function usunKontraktWplywow(id) {
  const { error } = await supabase.from("wplywy_kontrakty").delete().eq("id", id);
  if (error) throw error;
}

// tryb "pm": wysyłamy WYŁĄCZNIE pola prognozy (brutto liczy baza) — resztę baza odrzuci.
export async function zapiszPozycjeWplywow(p, { tryb = "pm" } = {}) {
  const pola = tryb === "ksiegowosc" ? [...POLA_PM, ...POLA_KSIEGOWE] : POLA_PM;
  const wiersz = wybierz(p, pola);
  if (p.id) delete wiersz.kontrakt_id;
  const q = p.id
    ? supabase.from("wplywy_pozycje").update(wiersz).eq("id", p.id)
    : supabase.from("wplywy_pozycje").insert(wiersz);
  const { data, error } = await q.select();
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Brak uprawnień do zmiany tej pozycji.");
  return data[0];
}

export async function usunPozycjeWplywow(id) {
  const { data, error } = await supabase.from("wplywy_pozycje").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Brak uprawnień do usunięcia tej pozycji.");
}

// Ostatnie wpływy: transze oznaczone jako zapłacone w ostatnich `dni` dniach
// (data oznaczenia i kto oznaczył) — dla wszystkich z dostępem do modułu.
export async function ostatnieWplaty(dni = 14) {
  const { data, error } = await supabase.rpc("wplywy_ostatnie_wplaty", { p_dni: dni });
  if (error) throw error;
  return data || [];
}

// Historia zmian rekordu (kontraktu lub pozycji) — Admin i Księgowość.
export async function historiaWplywow(rekordId) {
  const { data, error } = await supabase
    .from("wplywy_historia")
    .select("*")
    .eq("rekord_id", rekordId)
    .order("kiedy", { ascending: false })
    .limit(50);
  if (error) throw error;
  return data || [];
}

/* ===========================================================================
   NARADA — notatka z cotygodniowej narady (schemat: supabase/narada.sql)
   Karta inwestycji (dane stałe + kontraktowanie/uwagi), datowane wpisy PM,
   nagłówek narady i migawka notatki zapisywana przy zamknięciu.
   =========================================================================== */

// Ostatni raport każdej inwestycji — skrót do notatki (podsumowanie, opóźnienia,
// harmonogram do % zaawansowania). Zwraca mapę { projekt_id: wiersz }.
export async function ostatnieRaportyDoNarady() {
  const { data, error } = await supabase
    .from("raporty")
    .select("projekt_id, numer, data_opracowania, okres_do, podsumowanie, opoznienia, harmonogram")
    .order("data_opracowania", { ascending: false, nullsFirst: false })
    .order("numer", { ascending: false });
  if (error) throw error;
  const mapa = {};
  for (const r of data || []) if (!mapa[r.projekt_id]) mapa[r.projekt_id] = r;
  return mapa;
}

// Wszystko, czego potrzebuje zakładka Narada — jednym wywołaniem.
// Wpływy są dodatkiem: ich błąd nie blokuje modułu (zwraca pustą listę).
export async function daneNarady() {
  const [narady, karty, wpisy, projekty, przypisania, uzytkownicy, terminy, raporty, kontrakty, ustalenia] = await Promise.all([
    supabase.from("narady")
      .select("id, rok, numer, data, uczestnicy, do_wiadomosci, obecni, dopisani, zamknieta, zamknieto, utworzono, ma_migawke:migawka->>wersja")
      .order("rok", { ascending: false }).order("numer", { ascending: false })
      .then(({ data, error }) => { if (error) throw error; return data || []; }),
    supabase.from("narada_karty").select("*")
      .then(({ data, error }) => { if (error) throw error; return data || []; }),
    supabase.from("narada_wpisy").select("*").order("lp", { ascending: true })
      .then(({ data, error }) => { if (error) throw error; return data || []; }),
    listaAktywnychProjektow(),
    listaPrzypisan(),
    listaUzytkownikow(),
    terminyZRaportow(),
    ostatnieRaportyDoNarady(),
    listaWplywow().catch((e) => { console.error(e); return null; }), // null = nie wczytano
    supabase.from("narada_ustalenia").select("*").order("utworzono", { ascending: true })
      .then(({ data, error }) => { if (error) throw error; return data || []; }),
  ]);
  return { narady, karty, wpisy, projekty, przypisania, uzytkownicy, terminy, raporty, kontrakty, ustalenia };
}

const POLA_KARTY = ["segment", "kolejnosc", "opis", "inwestor", "kontrakt", "kontrakt_mab", "opiekun", "stan", "terminy", "pilne_zaplata", "kontraktowanie", "uwagi"];

// Zapis karty inwestycji (upsert po projekt_id). Puste teksty -> null.
// Segment i kolejność wysyła tylko admin (dla PM baza i tak by je odrzuciła).
export async function zapiszKarteNarady(projektId, pola, { admin = false } = {}) {
  const wiersz = { projekt_id: projektId };
  for (const k of POLA_KARTY) {
    if (!(k in pola)) continue;
    if (!admin && (k === "segment" || k === "kolejnosc")) continue;
    const v = pola[k];
    wiersz[k] = v === "" || v === undefined ? null : (k === "kolejnosc" ? Number(v) : v);
  }
  const { error } = await supabase.from("narada_karty").upsert(wiersz, { onConflict: "projekt_id" });
  if (error) throw error;
}

// Ustalenia w trakcie narady. Pusta odpowiedź z `.select()` = RLS odrzuciło zmianę.
export async function dodajUstalenieNarady({ projekt_id, tresc }) {
  const { error } = await supabase.from("narada_ustalenia").insert({ projekt_id, tresc });
  if (error) throw error;
}
export async function zmienUstalenieNarady(id, pola) {
  const { data, error } = await supabase.from("narada_ustalenia").update(pola).eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Brak uprawnień do zmiany tego ustalenia");
}
export async function usunUstalenieNarady(id) {
  const { data, error } = await supabase.from("narada_ustalenia").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!data || data.length === 0) throw new Error("Brak uprawnień: ustalenie z zamkniętej narady usuwa administrator");
}

export async function dodajWpisNarady({ projekt_id, data, tresc }) {
  const { error } = await supabase.from("narada_wpisy").insert({ projekt_id, data: data || null, tresc });
  if (error) throw error;
}

// Zmiana wpisu. `.select()` — RLS po cichu pomija wiersze bez uprawnień, więc
// pusta odpowiedź = brak prawa (np. wpis z już zamkniętej narady).
export async function zmienWpisNarady(id, { data, tresc }) {
  const { data: w, error } = await supabase.from("narada_wpisy")
    .update({ data: data || null, tresc }).eq("id", id).select("id");
  if (error) throw error;
  if (!w || w.length === 0) throw new Error("Brak uprawnień: wpis z zamkniętej narady poprawia administrator");
}

export async function usunWpisNarady(id) {
  const { data: w, error } = await supabase.from("narada_wpisy").delete().eq("id", id).select("id");
  if (error) throw error;
  if (!w || w.length === 0) throw new Error("Brak uprawnień: wpis z zamkniętej narady usuwa administrator");
}

export async function zalozNarade(pola) {
  const { data, error } = await supabase.from("narady").insert(pola).select().single();
  if (error) throw error;
  return data;
}

export async function zapiszNarade(id, pola) {
  const { error } = await supabase.from("narady").update(pola).eq("id", id);
  if (error) throw error;
}

// Zamknięcie: zapis migawki notatki (to, co zostało omówione) i znacznika czasu —
// od tej chwili liczy się „nowe od ostatniej narady”.
export async function zamknijNarade(id, migawka) {
  const { error } = await supabase.from("narady")
    .update({ zamknieta: true, zamknieto: new Date().toISOString(), migawka }).eq("id", id);
  if (error) throw error;
}

// Ponowne otwarcie (admin, do poprawek). Migawka zostaje do kolejnego zamknięcia.
export async function otworzPonownieNarade(id) {
  const { error } = await supabase.from("narady").update({ zamknieta: false }).eq("id", id);
  if (error) throw error;
}

export async function migawkaNarady(id) {
  const { data, error } = await supabase.from("narady").select("migawka").eq("id", id).single();
  if (error) throw error;
  return data?.migawka || null;
}

// Historia zmian karty i wpisów jednej inwestycji (najnowsze na górze).
// Zmiany na żywo (Supabase Realtime): narada, karty, wpisy, ustalenia i wpływy.
// RLS obowiązuje — każdy dostaje tylko zdarzenia z wierszy, które może czytać.
// Zwraca funkcję odpinającą subskrypcję.
const NARADA_TABELE_RT = ["narady", "narada_karty", "narada_wpisy", "narada_ustalenia", "wplywy_kontrakty", "wplywy_pozycje"];
export function subskrybujNarade(onZmiana) {
  const ch = supabase.channel(`narada-${Math.random().toString(36).slice(2)}`);
  for (const t of NARADA_TABELE_RT) ch.on("postgres_changes", { event: "*", schema: "public", table: t }, () => onZmiana(t));
  ch.subscribe();
  return () => { supabase.removeChannel(ch); };
}

export async function historiaNarady(projektId) {
  const { data, error } = await supabase.from("narada_historia")
    .select("*").eq("projekt_id", projektId)
    .order("kiedy", { ascending: false }).limit(100);
  if (error) throw error;
  return data || [];
}

/* ===========================================================================
   POWIADOMIENIA PUSH (PWA) — „wpłynęła płatność”
   Schemat: supabase/powiadomienia_push.sql, wysyłka: Edge Function
   `powiadomienia-push`. Subskrypcja jest per urządzenie/przeglądarka.
   =========================================================================== */

const FUNKCJA_PUSH = `${SUPABASE_URL}/functions/v1/powiadomienia-push`;

export const pushObslugiwany = () =>
  typeof window !== "undefined" && "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

// iPhone/iPad: Web Push działa tylko w aplikacji dodanej do ekranu początkowego.
export const pushWymagaInstalacji = () => {
  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
  const pwa = window.matchMedia?.("(display-mode: standalone)").matches || navigator.standalone === true;
  return ios && !pwa;
};

function b64urlNaBajty(s) {
  const b = atob((s + "=".repeat((4 - (s.length % 4)) % 4)).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(b, (c) => c.charCodeAt(0));
}

export async function pushBiezacaSubskrypcja() {
  if (!pushObslugiwany()) return null;
  const reg = await navigator.serviceWorker.getRegistration();
  return reg ? reg.pushManager.getSubscription() : null;
}

export async function wlaczPowiadomienia() {
  if (!pushObslugiwany()) throw new Error("Ta przeglądarka nie obsługuje powiadomień push");
  const zgoda = await Notification.requestPermission();
  if (zgoda !== "granted") throw new Error("Brak zgody na powiadomienia (zmienisz to w ustawieniach przeglądarki / telefonu)");
  const reg = await navigator.serviceWorker.register("/sw.js").then(() => navigator.serviceWorker.ready);
  const odp = await fetch(`${FUNKCJA_PUSH}?klucz=1`);
  if (!odp.ok) throw new Error("Nie udało się pobrać klucza powiadomień");
  const { klucz } = await odp.json();
  let sub = await reg.pushManager.getSubscription();
  // Subskrypcja z innym kluczem (np. po wymianie kluczy) — tworzymy nową.
  if (sub && sub.options?.applicationServerKey) {
    const stary = new Uint8Array(sub.options.applicationServerKey);
    const nowy = b64urlNaBajty(klucz);
    if (stary.length !== nowy.length || stary.some((v, i) => v !== nowy[i])) { await sub.unsubscribe(); sub = null; }
  }
  if (!sub) {
    const opcje = { userVisibleOnly: true, applicationServerKey: b64urlNaBajty(klucz) };
    try { sub = await reg.pushManager.subscribe(opcje); }
    catch (e1) {
      // Chrome/Edge potrafią odrzucić pierwszą próbę zaraz po rejestracji SW — ponawiamy raz.
      await new Promise((r) => setTimeout(r, 1500));
      try { sub = await reg.pushManager.subscribe(opcje); }
      catch (e2) {
        console.error("push subscribe", e1, e2);
        const brave = navigator.brave && (await navigator.brave.isBrave().catch(() => false));
        if (/push service/i.test(e2?.message || "")) {
          throw new Error(brave
            ? "Przeglądarka Brave ma domyślnie wyłączone powiadomienia push. Włącz: brave://settings/privacy → „Use Google services for push messaging”, uruchom Brave ponownie i spróbuj jeszcze raz."
            : "Przeglądarka nie połączyła się z usługą powiadomień (" + e2.message + "). Najczęściej blokuje to sieć firmowa / VPN / antywirus albo wyłączone powiadomienia w Windows (Ustawienia → System → Powiadomienia). Spróbuj w Chrome lub Edge bez VPN albo na telefonie.");
        }
        throw e2;
      }
    }
  }
  const j = sub.toJSON();
  const { error } = await supabase.rpc("push_zapisz_subskrypcje", {
    p_endpoint: j.endpoint, p_p256dh: j.keys.p256dh, p_auth: j.keys.auth, p_urzadzenie: navigator.userAgent.slice(0, 200),
  });
  if (error) throw error;
  return sub;
}

export async function wylaczPowiadomienia() {
  const sub = await pushBiezacaSubskrypcja();
  if (!sub) return;
  await supabase.from("push_subskrypcje").delete().eq("endpoint", sub.endpoint);
  await sub.unsubscribe();
}

export async function testPowiadomienia() {
  const { data, error } = await supabase.functions.invoke("powiadomienia-push", { body: { test: true } });
  if (error) throw error;
  return data; // { urzadzenia, wyslane }
}
