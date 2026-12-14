#!/usr/bin/env python3
"""Jednorazowy import notatki z narady (.docx, układ „NOTATKA ABYARD PREF”) do modułu Narada.

Użycie:
  python3 scripts/import-narada-docx.py NOTATKA.docx --numer 46 --rok 2026 --data 2026-12-09 \
      --mapowanie scripts/narada-mapowanie.csv > supabase/narada_import.sql

Mapowanie: CSV „nazwa w notatce;nazwa inwestycji w generatorze” (kolumna 2 tabeli notatki,
pierwsza linia komórki). Wiersz bez mapowania jest pomijany i wypisywany na stderr.

Zasady:
 - Opis / Inwestor / Kontrakt / Kontrakt MAB / Opiekun klienta / Kontraktowanie / Terminy -> pola karty,
 - PM / KB -> pomijane (PM bierze się z przypisań w generatorze; rozbieżności -> stderr),
 - Stan: pierwszy wiersz (krótki, <= 60 znaków) -> karta.stan, reszta -> wpisy,
 - Zaawansowanie -> wpisy (każdy akapit = jeden wpis, treść dosłownie, bez daty w polu data),
 - Uwagi: akapity z datą (dd.mm) -> wpisy, pozostałe -> karta.uwagi.
Wpisy i karty dostają znacznik czasu narady (godz. 12:00), więc nie są „nowe” na kolejnej naradzie.
"""
import argparse, csv, re, sys
import docx

def q(s):
    return "null" if s is None or str(s).strip() == "" else "'" + str(s).strip().replace("'", "''") + "'"

NAGL = [
    ("opis", r"opis"), ("inwestor", r"inwestor"),
    ("kontrakt_mab", r"kontrakt\s*mab\s*/\s*\w+"), ("kontrakt", r"kontrakt"),
    ("pm", r"pm|kb"), ("stan", r"stan"), ("zaaw", r"zaawansowanie(?: na budowie)?"),
    ("terminy", r"terminy"), ("kontraktowanie", r"kontraktowanie"), ("uwagi", r"uwagi"),
    ("opiekun", r"opiekun\s+klienta"),
]
RE_NAGL = [(k, re.compile(r"^\s*(" + r + r")\s*[:–-]?\s*:\s*(.*)$", re.I)) for k, r in NAGL]
RE_NAGL2 = [(k, re.compile(r"^\s*(" + r + r")\s*:\s*(.*)$", re.I)) for k, r in NAGL]
RE_DATA = re.compile(r"\b\d{1,2}\.\d{2}(\.\d{2,4})?\b")

def naglowek(linia):
    for k, rx in RE_NAGL2:
        m = rx.match(linia)
        if m:
            return k, m.group(1), m.group(2).strip()
    return None

def parsuj_komorke(cell):
    karta = {k: [] for k in ["opis", "inwestor", "kontrakt", "kontrakt_mab", "stan", "terminy", "kontraktowanie", "uwagi", "opiekun", "pm"]}
    wpisy = []
    sek = "opis"
    historia_w_uwagach = False   # od pierwszego datowanego akapitu w „Uwagi” reszta to przebieg -> wpisy
    linie = [l for par in cell.paragraphs for l in par.text.replace("\xa0", " ").split("\n")]
    for surowa in linie:
        t = re.sub(r"\s+", " ", surowa).strip()
        if not t or t in (".", "....", "-"):
            continue
        if sek == "terminy" and re.match(r"^(rozpocz[eę]cie|zako[nń]czenie( rob[oó]t)?)\s*[-–:]?\s*$", t, re.I):
            continue
        n = naglowek(t)
        if n:
            sek, etyk, reszta = n
            if sek == "kontrakt_mab":
                reszta = (etyk.strip() + ": " + reszta) if reszta else ""
                if reszta and not re.match(r"kontrakt\s*mab\s*/\s*abyard", etyk, re.I):
                    karta["kontrakt_mab"].append(reszta); continue
                reszta = n[2]
            if sek == "opiekun":
                if reszta: karta["opiekun"].append(reszta)
                sek = "uwagi"; continue
            if not reszta:
                continue
            if sek == "stan":
                if len(reszta) <= 60 and not karta["stan"]:
                    karta["stan"].append(reszta.rstrip("."))
                else:
                    wpisy.append(reszta)
                continue
            if sek == "zaaw":
                wpisy.append(reszta); continue
            if sek == "uwagi" and (historia_w_uwagach or RE_DATA.search(reszta)):
                historia_w_uwagach = True
                wpisy.append(reszta); continue
            karta[sek].append(reszta)
            continue
        # zwykły akapit w bieżącej sekcji
        if sek in ("stan", "zaaw"):
            wpisy.append(t)
        elif sek == "uwagi":
            m = re.match(r"^opiekun\s+klienta\s*[:–-]\s*(.*)$", t, re.I)
            if m:
                karta["opiekun"].append(m.group(1).strip())
            elif historia_w_uwagach or RE_DATA.search(t):
                historia_w_uwagach = True
                wpisy.append(t)
            else:
                karta["uwagi"].append(t)
        else:
            karta[sek].append(t)
    return karta, wpisy

def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("plik"); ap.add_argument("--numer", type=int, required=True)
    ap.add_argument("--rok", type=int, required=True); ap.add_argument("--data", required=True)
    ap.add_argument("--mapowanie", required=True)
    a = ap.parse_args()
    mapa = {}
    with open(a.mapowanie, encoding="utf-8") as f:
        for w in csv.reader(f, delimiter=";"):
            if len(w) >= 2 and w[0].strip() and not w[0].startswith("#"):
                mapa[w[0].strip()] = w[1].strip()
    d = docx.Document(a.plik)
    akapity = [p.text.strip() for p in d.paragraphs]
    uczestnicy, do_wiad = "", []
    for i, t in enumerate(akapity):
        if t.startswith("Uczestnicy"):
            uczestnicy = akapity[i + 1] if i + 1 < len(akapity) else ""
        if t.startswith("Do wiadomości"):
            do_wiad = [x for x in akapity[i + 1:] if x]
    uczestnicy = re.sub(r"\s+", " ", uczestnicy).strip()
    tab = d.tables[1]
    znacznik = f"{a.data} 12:00:00+01"
    out = ["-- Import notatki z narady nr %d/%d (wygenerowane: scripts/import-narada-docx.py)" % (a.numer, a.rok),
           "-- Uruchom PO supabase/narada.sql. Idempotentny: drugi raz nic nie zmieni (karty i wpisy",
           "-- wstawia tylko inwestycjom, które nie mają jeszcze karty).", "begin;"]
    segment, akwizycja = None, ""
    for row in tab.rows[1:]:
        c = row.cells
        lp, nazwa = c[0].text.strip(), c[1].text.strip()
        if c[1].text.strip() in ("B2C", "B2B") and not lp:
            segment = c[1].text.strip(); continue
        if "AKWIZYCJA" in c[2].text:
            segment = "AKW"; continue
        if segment == "AKW":
            akwizycja = re.sub(r"\s+", " ", c[2].text).strip(); continue
        klucz = next((l.strip() for l in c[1].text.split("\n") if l.strip()), "")
        cel = mapa.get(klucz)
        if not cel:
            print(f"POMINIĘTO (brak mapowania): {klucz!r}", file=sys.stderr); continue
        karta, wpisy = parsuj_komorke(c[2])
        if karta["pm"]:
            print(f"{cel}: PM w notatce = {' / '.join(karta['pm'])}", file=sys.stderr)
        pola = {k: "\n".join(v) for k, v in karta.items() if k != "pm"}
        nr = int(re.sub(r"\D", "", lp) or 0)
        out.append(f"\n-- {segment} {nr}. {klucz} -> {cel}  ({len(wpisy)} wpisów)")
        out.append("with p as (select id from public.projekty where nazwa = %s),\n"
                   "k as (insert into public.narada_karty (projekt_id, segment, kolejnosc, opis, inwestor, kontrakt, kontrakt_mab, opiekun, stan, terminy, kontraktowanie, uwagi, utworzono)\n"
                   "  select id, %s, %d, %s, %s, %s, %s, %s, %s, %s, %s, %s, %s from p\n"
                   "  on conflict (projekt_id) do nothing returning projekt_id)\n"
                   "insert into public.narada_wpisy (projekt_id, tresc, utworzono)\n"
                   "select k.projekt_id, w.tresc, %s::timestamptz from k cross join (values\n  %s\n) as w(nr, tresc) order by w.nr;"
                   % (q(cel), q(segment), nr, q(pola["opis"]), q(pola["inwestor"]), q(pola["kontrakt"]), q(pola["kontrakt_mab"]),
                      q(pola["opiekun"]), q(pola["stan"]), q(pola["terminy"]), q(pola["kontraktowanie"]), q(pola["uwagi"]), q(znacznik),
                      q(znacznik), ",\n  ".join(f"({i}, {q(t)})" for i, t in enumerate(wpisy, 1)) or "(1, null)"))
        if not wpisy:
            out[-1] = out[-1].replace("insert into public.narada_wpisy", "-- brak wpisów\nselect 1 from k; -- ").split("\nselect 1 from k; -- ")[0] + "\nselect 1 from k;"
    out.append("\n-- Nagłówek narady (zamknięta, bez migawki: notatka sprzed generatora; PDF tylko w pliku .docx).")
    out.append("insert into public.narady (rok, numer, data, uczestnicy, do_wiadomosci, akwizycja, zamknieta, zamknieto)\n"
               "values (%d, %d, %s, %s, %s, %s, true, %s::timestamptz)\non conflict (rok, numer) do nothing;"
               % (a.rok, a.numer, q(a.data), q(uczestnicy), q("\n".join(do_wiad)), q(akwizycja), q(f"{a.data} 23:59:00+01")))
    out.append("commit;")
    print("\n".join(out))

main()
