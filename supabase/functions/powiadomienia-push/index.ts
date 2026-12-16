// ============================================================================
//  ABYARD — Edge Function: powiadomienia push (PWA) o wpłatach
//
//  Wywołania:
//   GET  ?klucz=1                      -> { klucz } publiczny klucz VAPID (dla aplikacji)
//   POST { pozycja_id }                -> trigger wplywy_push_zaplata (pg_net) po
//                                         ustawieniu „Zapłacono: TAK”
//   POST { nowe_konto }                -> trigger uzytkownicy_push_nowe_konto (pg_net) po
//                                         rejestracji (profil z rolą „oczekuje”) — do adminów
//   POST { test: true } + Authorization: Bearer <JWT użytkownika>
//                                      -> powiadomienie testowe na urządzenia tej osoby
//
//  Deploy z verify_jwt = false: trigger w bazie nie ma JWT. Bezpieczeństwo nie
//  opiera się na tajemnicy wywołania — funkcja sama sprawdza w bazie, że transza
//  jest zapłacona (konto czeka na rolę i powstało niedawno) i że nie było jeszcze
//  o tym powiadomienia (push_wyslane / push_nowe_konta), więc
//  obce wywołanie może co najwyżej wysłać to, co i tak by poszło, i tylko raz.
//
//  Klucze VAPID: generowane przy pierwszym wywołaniu, w tabeli push_klucze
//  (dostęp tylko service_role). Sekrety: SUPABASE_URL, SUPABASE_SERVICE_ROLE_KEY
//  (wstrzykiwane automatycznie). Schemat bazy: supabase/powiadomienia_push.sql.
// ============================================================================

import { createClient } from "jsr:@supabase/supabase-js@2";
import webpush from "npm:web-push@3.6.7";

const KONTAKT = "mailto:tech@abyard.pl";
const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
};
const json = (d: unknown, status = 200) =>
  new Response(JSON.stringify(d), { status, headers: { ...CORS, "Content-Type": "application/json" } });

const supa = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!, {
  auth: { persistSession: false },
});

async function klucze(): Promise<{ publiczny: string; prywatny: string }> {
  const { data } = await supa.from("push_klucze").select("publiczny, prywatny").eq("id", 1).maybeSingle();
  if (data) return data;
  const k = webpush.generateVAPIDKeys();
  // Dwa równoległe pierwsze wywołania: wygrywa pierwszy zapis, drugi czyta jego klucze.
  await supa.from("push_klucze").upsert({ id: 1, publiczny: k.publicKey, prywatny: k.privateKey }, { onConflict: "id", ignoreDuplicates: true });
  const { data: d2, error } = await supa.from("push_klucze").select("publiczny, prywatny").eq("id", 1).single();
  if (error) throw error;
  return d2;
}

const zl = (v: number | null) =>
  v == null ? "" : new Intl.NumberFormat("pl-PL", { minimumFractionDigits: 2, maximumFractionDigits: 2 }).format(v).replace(/\u00a0/g, " ") + " zł";

// Wysyłka na wszystkie urządzenia podanych osób; wygasłe subskrypcje usuwa.
async function wyslij(uzytkownicy: string[], tresc: Record<string, unknown>) {
  if (!uzytkownicy.length) return { urzadzenia: 0, wyslane: 0 };
  const k = await klucze();
  webpush.setVapidDetails(KONTAKT, k.publiczny, k.prywatny);
  const { data: subs, error } = await supa.from("push_subskrypcje").select("id, endpoint, p256dh, auth").in("uzytkownik", uzytkownicy);
  if (error) throw error;
  let wyslane = 0;
  const wyniki: { host: string; kod: number | null; blad?: string }[] = [];
  await Promise.all((subs || []).map(async (s) => {
    const host = new URL(s.endpoint).host;
    try {
      const r = await webpush.sendNotification({ endpoint: s.endpoint, keys: { p256dh: s.p256dh, auth: s.auth } }, JSON.stringify(tresc), { TTL: 86400, urgency: "high" });
      wyslane++;
      wyniki.push({ host, kod: r?.statusCode ?? null });
    } catch (e) {
      const kod = (e as { statusCode?: number }).statusCode ?? null;
      const blad = String((e as { body?: string }).body || (e as Error).message).slice(0, 300);
      wyniki.push({ host, kod, blad });
      if (kod === 404 || kod === 410) await supa.from("push_subskrypcje").delete().eq("id", s.id);
    }
  }));
  console.log("push wyniki", JSON.stringify(wyniki));
  return { urzadzenia: (subs || []).length, wyslane, wyniki };
}

async function zaplata(pozycjaId: string) {
  const { data: p, error } = await supa.from("wplywy_pozycje")
    .select("id, kontrakt_id, nr_fv, opis, netto, brutto, status_zaplaty, termin_platnosci, zaktualizowal")
    .eq("id", pozycjaId).maybeSingle();
  if (error) throw error;
  if (!p || p.status_zaplaty !== "TAK") return { pominieto: "niezapłacona" };

  // Rezerwacja: jedno powiadomienie na transzę (równoległe wywołania — wygrywa jedno).
  const { data: rez } = await supa.from("push_wyslane").upsert({ pozycja_id: p.id }, { onConflict: "pozycja_id", ignoreDuplicates: true }).select("pozycja_id");
  if (!rez || !rez.length) return { pominieto: "już wysłane" };

  const { data: k } = await supa.from("wplywy_kontrakty").select("id, nazwa, projekt_id, pm_id").eq("id", p.kontrakt_id).single();
  const odb = new Set<string>();
  if (k?.pm_id) odb.add(k.pm_id);
  if (k?.projekt_id) {
    const { data: prz } = await supa.from("przypisania").select("uzytkownik").eq("projekt_id", k.projekt_id);
    for (const x of prz || []) odb.add(x.uzytkownik);
  }
  const { data: adm } = await supa.from("uzytkownicy").select("id").eq("rola", "admin");
  for (const x of adm || []) odb.add(x.id);
  if (p.zaktualizowal) odb.delete(p.zaktualizowal); // nie powiadamiamy osoby, która oznaczyła

  let kto = "";
  if (p.zaktualizowal) {
    const { data: u } = await supa.from("uzytkownicy").select("imie_nazwisko, email").eq("id", p.zaktualizowal).maybeSingle();
    kto = u?.imie_nazwisko || u?.email || "";
  }
  const kwota = p.brutto != null ? `${zl(p.brutto)} brutto` : p.netto != null ? `${zl(p.netto)} netto` : "";
  const tresc = {
    tytul: `Wpłata: ${k?.nazwa || "kontrakt"}`,
    tekst: [kwota, p.nr_fv ? `FV ${p.nr_fv}` : (p.opis || ""), kto ? `oznaczył(a): ${kto}` : ""].filter(Boolean).join(" · "),
    url: "/?widok=wplywy",
    tag: `wplata-${p.id}`,
  };
  const wynik = await wyslij([...odb], tresc);
  await supa.from("push_wyslane").update({ odbiorcy: odb.size, urzadzenia: wynik.urzadzenia }).eq("pozycja_id", p.id);
  return { odbiorcy: odb.size, ...wynik };
}

async function noweKonto(id: string) {
  const { data: u, error } = await supa.from("uzytkownicy").select("id, email, imie_nazwisko, rola, utworzono").eq("id", id).maybeSingle();
  if (error) throw error;
  if (!u || u.rola !== "oczekuje") return { pominieto: "konto nie czeka na rolę" };
  if (Date.now() - new Date(u.utworzono).getTime() > 3600_000) return { pominieto: "konto starsze niż godzina" };
  const { data: rez } = await supa.from("push_nowe_konta").upsert({ uzytkownik: u.id }, { onConflict: "uzytkownik", ignoreDuplicates: true }).select("uzytkownik");
  if (!rez || !rez.length) return { pominieto: "już wysłane" };
  const { data: adm } = await supa.from("uzytkownicy").select("id").eq("rola", "admin");
  const odb = (adm || []).map((x) => x.id);
  const wynik = await wyslij(odb, {
    tytul: "Nowe konto czeka na nadanie roli",
    tekst: [u.imie_nazwisko, u.email].filter(Boolean).join(" · ") + " — nadaj rolę w Panelu admina",
    url: "/?widok=admin",
    tag: `konto-${u.id}`,
  });
  await supa.from("push_nowe_konta").update({ odbiorcy: odb.length, urzadzenia: wynik.urzadzenia }).eq("uzytkownik", u.id);
  return { odbiorcy: odb.length, ...wynik };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  try {
    const url = new URL(req.url);
    if (req.method === "GET" && url.searchParams.get("klucz")) return json({ klucz: (await klucze()).publiczny });
    if (req.method !== "POST") return json({ blad: "Nieobsługiwane" }, 405);
    const body = await req.json().catch(() => ({}));

    if (body.test) {
      const jwt = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "");
      const { data, error } = await supa.auth.getUser(jwt);
      if (error || !data?.user) return json({ blad: "Brak sesji" }, 401);
      const w = await wyslij([data.user.id], {
        tytul: "Powiadomienia działają",
        tekst: "Tak będzie wyglądać informacja o wpłacie od klienta.",
        url: "/?widok=wplywy", tag: "test",
      });
      return json(w);
    }
    if (typeof body.nowe_konto === "string" && /^[0-9a-f-]{36}$/i.test(body.nowe_konto)) return json(await noweKonto(body.nowe_konto));
    if (typeof body.pozycja_id === "string" && /^[0-9a-f-]{36}$/i.test(body.pozycja_id)) return json(await zaplata(body.pozycja_id));
    return json({ blad: "Brak pozycja_id" }, 400);
  } catch (e) {
    console.error(e);
    return json({ blad: (e as Error).message }, 500);
  }
});
