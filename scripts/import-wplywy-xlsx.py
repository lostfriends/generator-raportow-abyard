#!/usr/bin/env python3
"""Jednorazowy import pliku „CASH FLOW WPŁYWY Z FV.xlsx” do modułu Wpływy od kontrahentów.

Etap 1 (bez --mapowanie): czyta Excel i zapisuje do katalogu wyjściowego
  - mapowanie_kontraktow.csv — kontrakt z Excela → kandydat projekty.id, strona, status, rozliczony, PM;
    do przejrzenia i poprawienia ręcznie (kolumny projekt_id, strona, status, rozliczony, pm_email, pomin),
  - raport_anomalii.csv     — wszystko, co wymaga decyzji albo zostało zinterpretowane,
  - pozycje_podglad.csv     — jak każda pozycja zostanie zaimportowana.
Etap 2 (z --mapowanie poprawiony.csv): dodatkowo import_wplywy.sql do wklejenia w SQL Editor.

Wejście pomocnicze (eksport z SQL Editor → CSV):
  --projekty: select id, nazwa, aktywny from projekty;   (kolumny: id, nazwa, aktywny)
  --osoby:    select id, email, imie_nazwisko from uzytkownicy;

Zasady interpretacji (zgodne z mailami K. Darula z 25.11 i 07.12.2026):
  - Zapłacono = TAK         → FV + wpływ (kwota = brutto, data wpływu = data płatności — Excel nie ma daty wpłaty),
  - NIE + numer FV          → należność (FV wystawiona, niezapłacona),
  - NIE bez numeru FV       → prognoza wpływu (data = data płatności, kwota = netto).
  - Status: kolor wypełnienia nagłówka wg arkusza „DANE LEGENDA”; szare tło (motyw 0) nie jest w legendzie —
    wtedy kolor z kolumny F albo „podpisany” (do przejrzenia).
  - Rozliczony („wyszarzony”): szara czcionka nagłówka (motyw 0, odcień −25%) albo ukryty wiersz.
    Sprawdzane: czy wszystkie pozycje mają TAK. Rozliczone są pomijane (pomin = 1), chyba że
    pasują do inwestycji wciąż aktywnej w generatorze (projekty.aktywny).
  - Kontrakty niemieckie (DE …, URBAQUELL, URBAGERMANY) są pomijane.

Wymaga: openpyxl. Uruchamiaj z -I, plik wejściowy podawaj jako argument.
"""
import argparse
import csv
import datetime as dt
import difflib
import os
import re
import sys
import unicodedata
import uuid

import openpyxl

KOLORY = {
    "FFE9EDF3": "podpisany",
    "FF00B0F0": "podpisany_pnb",
    "FFFFC000": "niepodpisany_szansa",
    "th9": "wewnetrzny",
}
SZARE_TLO = "th0"
DE = re.compile(r"^\s*DE\s|URBAQUELL|URBAGERMANY", re.I)
NR_FV = re.compile(r"\d.*/|/.*\d")  # numer FV ma cyfry i ukośnik (FPF/3/2025, 1/10/2025/FA, 003/RF/12/25)
STRONY = {"ABYARD": "ABYARD", "ABY": "ABYARD", "MABUDO": "MABUDO", "URBA": "URBA"}


def kolor(cell):
    f = cell.fill
    if not f or f.patternType != "solid":
        return None
    c = f.fgColor
    if c.type == "rgb":
        return c.rgb if c.rgb not in ("00000000",) else None
    if c.type == "theme":
        return f"th{c.theme}"
    return None


def puste(v):
    return v is None or (isinstance(v, str) and not v.strip())


def zero_lub_puste(v):
    return puste(v) or v == 0 or (isinstance(v, str) and v.strip() == "0")


def liczba(v):
    if puste(v):
        return None
    if isinstance(v, (int, float)):
        return float(v)
    s = str(v).replace("\xa0", "").replace(" ", "").replace(",", ".")
    try:
        return float(s)
    except ValueError:
        return None


def data(v):
    if puste(v):
        return None
    if isinstance(v, dt.datetime):
        return v.date()
    if isinstance(v, dt.date):
        return v
    s = str(v).strip()
    for fmt in ("%d.%m.%Y", "%Y-%m-%d", "%d-%m-%Y", "%d/%m/%Y"):
        try:
            return dt.datetime.strptime(s, fmt).date()
        except ValueError:
            pass
    return None


def norm(s):
    s = unicodedata.normalize("NFKD", str(s or "")).encode("ascii", "ignore").decode().upper()
    s = re.sub(r"\(.*?\)|FIT-?OUT|FINISH|PLUS|[-_,.]", " ", s)
    return re.sub(r"\s+", " ", s).strip()


def czytaj_csv(sciezka):
    if not sciezka:
        return []
    with open(sciezka, newline="", encoding="utf-8-sig") as f:
        return list(csv.DictReader(f))


def stawka_z(netto, brutto):
    if not netto or not brutto:
        return 8.0
    r = brutto / netto - 1
    return min((0.0, 8.0, 23.0), key=lambda x: abs(x / 100 - r))


def wczytaj(sciezka):
    wf = openpyxl.load_workbook(sciezka)              # formuły i kolory
    wv = openpyxl.load_workbook(sciezka, data_only=True)  # wartości zapisane przez Excel
    ws, vs = wf.worksheets[0], wv.worksheets[0]

    legenda_pm = {}
    if "DANE LEGENDA" in wf.sheetnames:
        for row in wf["DANE LEGENDA"].iter_rows(values_only=True):
            vals = [v for v in row if v is not None]
            if len(vals) >= 2 and isinstance(vals[0], str) and re.fullmatch(r"[A-ZŁŚŻ]{2}", vals[0].strip()):
                legenda_pm[vals[0].strip()] = str(vals[1]).strip()

    kontrakty, anomalie = [], []

    def anomalia(wiersz, kontrakt, rodzaj, opis):
        anomalie.append({"wiersz": wiersz, "kontrakt": kontrakt, "rodzaj": rodzaj, "opis": opis})

    k = None
    for r in range(5, ws.max_row + 1):
        a, b = ws.cell(r, 1).value, ws.cell(r, 2).value
        v = lambda c: vs.cell(r, c).value
        f = lambda c: ws.cell(r, c).value
        if all(zero_lub_puste(v(c)) and zero_lub_puste(f(c)) for c in range(1, 11)):
            continue  # wiersz pusty lub separator z zerami
        naglowek = isinstance(a, str) and not a.strip().isdigit() and puste(b)
        if naglowek:
            nazwa = a.strip()
            kol = kolor(ws.cell(r, 1))
            fc = ws.cell(r, 1).font.color
            szara_czcionka = fc is not None and fc.type == "theme" and fc.theme == 0 and (fc.tint or 0) < -0.1
            rozl = szara_czcionka or bool(ws.row_dimensions[r].hidden)
            kol_stat = kolor(ws.cell(r, 6)) if kol == SZARE_TLO else kol
            status = KOLORY.get(kol_stat, "podpisany")
            if kol_stat not in KOLORY:
                anomalia(r, nazwa, "status", f"nieznany kolor nagłówka ({kol_stat}) — przyjęto „podpisany”")
            strona_txt = str(v(9) or "").strip().upper()
            k = {
                "wiersz": r, "nazwa": nazwa, "de": bool(DE.search(nazwa)),
                "wartosc_netto": liczba(v(6)), "strona": STRONY.get(strona_txt),
                "status": status, "rozliczony": rozl, "data_zakonczenia": data(v(8)),
                "pozycje": [], "pm_inicjaly": set(),
            }
            if k["wartosc_netto"] is None and not k["de"]:
                anomalia(r, nazwa, "wartość", "brak wartości kontraktu — przyjęto sumę netto pozycji")
            kontrakty.append(k)
            continue
        if k is None:
            continue
        nr = str(v(3) or "").strip()
        netto, brutto = liczba(v(6)), liczba(v(7))
        d_wyst, d_plat = data(v(4)), data(v(5))
        zap = str(v(8) or "").strip().upper()
        if not nr and netto is None and brutto is None and d_plat is None:
            anomalia(r, k["nazwa"], "pominięto", f"pozycja l.p. {a} bez kwoty, daty i opisu")
            continue
        for kol_d, raw in ((4, f(4)), (5, f(5))):
            if isinstance(raw, str) and not raw.startswith("=") and data(raw):
                anomalia(r, k["nazwa"], "data tekstem", f"kolumna {'DE'[kol_d-4]}: „{raw.strip()}” → {data(raw)}")
        if b and str(b).strip():
            ini = str(b).strip().upper()
            k["pm_inicjaly"].add(ini)
            if ini not in legenda_pm:
                anomalia(r, k["nazwa"], "PM", f"inicjały „{b}” spoza legendy")
        strona_poz = STRONY.get(str(v(9) or "").strip().upper())
        if strona_poz and not k["strona"]:
            k["strona"] = strona_poz
        stawka = stawka_z(netto, brutto)
        if netto and brutto is None:
            brutto = round(netto * (1 + stawka / 100), 2)
        if netto and brutto and abs(netto * (1 + stawka / 100) - brutto) > 1:
            anomalia(r, k["nazwa"], "brutto", f"brutto {brutto:.2f} ≠ netto {netto:.2f} × {1+stawka/100:.2f} "
                     f"= {netto*(1+stawka/100):.2f} — zaimportowano brutto z pliku")
        jest_fv = bool(nr and NR_FV.search(nr))
        p = {"wiersz": r, "lp": None, "opis": None, "prognoza_data": None, "prognoza_netto": None,
             "nr_fv": None, "data_wystawienia": None, "termin_platnosci": None, "netto": None,
             "stawka_vat": None, "brutto": None, "status_zaplaty": "NIE", "kwota_wplywu": None,
             "data_wplywu": None, "rodzaj": None}
        if zap == "TAK":
            p.update(nr_fv=nr if jest_fv else None, opis=None if jest_fv else (nr or None),
                     data_wystawienia=d_wyst, termin_platnosci=d_plat, netto=netto, stawka_vat=stawka,
                     brutto=brutto, status_zaplaty="TAK", kwota_wplywu=brutto, data_wplywu=d_plat or d_wyst,
                     rodzaj="wpływ")
            if not jest_fv:
                anomalia(r, k["nazwa"], "TAK bez nr FV", f"„{nr}” — zapłata bez numeru FV, do uzupełnienia przez Księgowość")
        elif jest_fv:
            p.update(nr_fv=nr, data_wystawienia=d_wyst, termin_platnosci=d_plat, netto=netto,
                     stawka_vat=stawka, brutto=brutto, rodzaj="należność")
        else:
            p.update(opis=nr or None, prognoza_data=d_plat or d_wyst, prognoza_netto=netto, rodzaj="prognoza wpływu")
            if d_wyst and not jest_fv:
                anomalia(r, k["nazwa"], "prognoza z datą wystawienia", f"„{nr}” ma datę wystawienia {d_wyst}, ale brak nr FV")
        if zap not in ("TAK", "NIE"):
            anomalia(r, k["nazwa"], "zapłacono", f"wartość „{v(8)}” — przyjęto NIE")
        k["pozycje"].append(p)

    for k in kontrakty:
        for i, p in enumerate(k["pozycje"], 1):
            p["lp"] = i
        if k["de"]:
            continue
        if k["wartosc_netto"] is None:
            k["wartosc_netto"] = round(sum((p["netto"] or p["prognoza_netto"] or 0) for p in k["pozycje"]), 2) or None
        if not k["strona"]:
            anomalia(k["wiersz"], k["nazwa"], "strona", "brak strony (Abyard/Mabudo/URBA) — przyjęto ABYARD")
            k["strona"] = "ABYARD"
        niezaplacone = [p for p in k["pozycje"] if p["status_zaplaty"] != "TAK"]
        if k["rozliczony"] and niezaplacone:
            anomalia(k["wiersz"], k["nazwa"], "rozliczony?", f"wyszarzony, ale {len(niezaplacone)} poz. niezapłaconych "
                     "— proponuję rozliczony = 0")
            k["rozliczony"] = False
        if not k["pozycje"]:
            anomalia(k["wiersz"], k["nazwa"], "pusty", "kontrakt bez pozycji")
        if len(k["pm_inicjaly"]) > 1:
            anomalia(k["wiersz"], k["nazwa"], "PM", f"kilku PM w pozycjach: {', '.join(sorted(k['pm_inicjaly']))}")
    return kontrakty, anomalie, legenda_pm


def aktywny(projekt):
    return str(projekt.get("aktywny", "")).strip().lower() in ("t", "true", "1", "tak")


def kandydaci(nazwa, projekty):
    n = norm(nazwa)
    wyn = []
    for p in projekty:
        pn = norm(p.get("nazwa"))
        if not pn:
            continue
        s = difflib.SequenceMatcher(None, n, pn).ratio()
        slowa = set(n.split()) & set(pn.split())
        s = max(s, len(slowa) / max(1, len(set(n.split()))) * 0.95)
        wyn.append((round(s, 2), p))
    return sorted(wyn, key=lambda x: -x[0])[:3]


def osoba_pm(inicjaly, legenda_pm, osoby):
    if len(inicjaly) != 1:
        return None
    imie = legenda_pm.get(next(iter(inicjaly)))
    if not imie:
        return None
    for o in osoby:
        if norm(o.get("imie_nazwisko")) == norm(imie):
            return o
    return {"email": "", "id": "", "imie_nazwisko": imie}


def sql_lit(v):
    if v is None or v == "":
        return "null"
    if isinstance(v, bool):
        return "true" if v else "false"
    if isinstance(v, (int, float)):
        return f"{v:.2f}" if isinstance(v, float) else str(v)
    if isinstance(v, dt.date):
        return f"'{v.isoformat()}'"
    return "'" + str(v).replace("'", "''") + "'"


def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("xlsx")
    ap.add_argument("--projekty", help="CSV: id, nazwa")
    ap.add_argument("--osoby", help="CSV: id, email, imie_nazwisko")
    ap.add_argument("--mapowanie", help="poprawiony mapowanie_kontraktow.csv → generuje import_wplywy.sql")
    ap.add_argument("--wyjscie", default="import")
    a = ap.parse_args()
    os.makedirs(a.wyjscie, exist_ok=True)

    kontrakty, anomalie, legenda_pm = wczytaj(a.xlsx)
    projekty, osoby = czytaj_csv(a.projekty), czytaj_csv(a.osoby)
    pl = [k for k in kontrakty if not k["de"]]

    with open(os.path.join(a.wyjscie, "mapowanie_kontraktow.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.writer(f, delimiter=";")
        w.writerow(["wiersz", "nazwa_excel", "projekt_id", "projekt_nazwa", "pewnosc", "kandydat_2", "kandydat_3",
                    "strona", "status", "rozliczony", "pm_email", "pm_excel", "wartosc_netto", "pozycji", "pomin"])
        for k in pl:
            kand = kandydaci(k["nazwa"], projekty)
            best = kand[0] if kand and kand[0][0] >= 0.8 else None
            o = osoba_pm(k["pm_inicjaly"], legenda_pm, osoby)
            w.writerow([k["wiersz"], k["nazwa"], best[1]["id"] if best else "", best[1]["nazwa"] if best else "",
                        kand[0][0] if kand else "",
                        *[f"{c[1]['nazwa']} ({c[0]}) {c[1]['id']}" for c in kand[1:3]], *[""] * (2 - len(kand[1:3])),
                        k["strona"], k["status"], int(k["rozliczony"]), (o or {}).get("email", ""),
                        "/".join(sorted(k["pm_inicjaly"])) + (f" = {o['imie_nazwisko']}" if o else ""),
                        k["wartosc_netto"] or "", len(k["pozycje"]),
                        int(k["rozliczony"] and not (best and aktywny(best[1])))])

    with open(os.path.join(a.wyjscie, "raport_anomalii.csv"), "w", newline="", encoding="utf-8-sig") as f:
        w = csv.DictWriter(f, fieldnames=["wiersz", "kontrakt", "rodzaj", "opis"], delimiter=";")
        w.writeheader()
        w.writerows(x for x in anomalie if not DE.search(x["kontrakt"]))

    with open(os.path.join(a.wyjscie, "pozycje_podglad.csv"), "w", newline="", encoding="utf-8-sig") as f:
        pola = ["wiersz", "lp", "rodzaj", "opis", "prognoza_data", "prognoza_netto", "nr_fv", "data_wystawienia",
                "termin_platnosci", "netto", "stawka_vat", "brutto", "status_zaplaty", "kwota_wplywu", "data_wplywu"]
        w = csv.writer(f, delimiter=";")
        w.writerow(["kontrakt", *pola])
        for k in pl:
            for p in k["pozycje"]:
                w.writerow([k["nazwa"], *[p[x] if p[x] is not None else "" for x in pola]])

    # sumy kontrolne
    poz = [p for k in pl for p in k["pozycje"]]
    zapl = sum(p["kwota_wplywu"] or 0 for p in poz)
    nal = sum(p["brutto"] or 0 for p in poz if p["rodzaj"] == "należność")
    prog = sum(p["prognoza_netto"] or 0 for p in poz if p["rodzaj"] == "prognoza wpływu")
    print(f"Kontrakty: {len(kontrakty)} (pominięte DE: {len(kontrakty) - len(pl)}), pozycje: {len(poz)}")
    print(f"Wpłynęło brutto: {zapl:,.2f} zł | należności brutto: {nal:,.2f} zł | prognozy netto: {prog:,.2f} zł")
    print(f"Anomalie: {sum(1 for x in anomalie if not DE.search(x['kontrakt']))} → {a.wyjscie}/raport_anomalii.csv")

    if not a.mapowanie:
        print(f"Przejrzyj {a.wyjscie}/mapowanie_kontraktow.csv i uruchom ponownie z --mapowanie.")
        return

    mapa = {int(m["wiersz"]): m for m in csv.DictReader(open(a.mapowanie, newline="", encoding="utf-8-sig"), delimiter=";")}
    emaile = {o["email"].lower(): o["id"] for o in osoby if o.get("email")}
    linie = ["-- Import z pliku „CASH FLOW WPŁYWY Z FV.xlsx” — wygenerowano " + dt.date.today().isoformat(),
             "-- Uruchom raz, w SQL Editor. Całość w transakcji.", "begin;"]
    n_k = n_p = 0
    for k in pl:
        m = mapa.get(k["wiersz"])
        if m is None:
            print(f"UWAGA: brak w mapowaniu: {k['nazwa']} (wiersz {k['wiersz']}) — pominięto", file=sys.stderr)
            continue
        if str(m.get("pomin", "0")).strip() not in ("", "0"):
            continue
        kid = str(uuid.uuid4())
        pm_id = emaile.get((m.get("pm_email") or "").strip().lower())
        if (m.get("pm_email") or "").strip() and not pm_id:
            print(f"UWAGA: nie znaleziono PM {m['pm_email']} dla {k['nazwa']}", file=sys.stderr)
        pm_sql = sql_lit(pm_id)
        imie = (m.get("pm_excel") or "").partition(" = ")[2].strip()
        if not pm_id and imie:  # bez listy osób: dopasowanie po imieniu i nazwisku w bazie
            pm_sql = f"(select id from public.uzytkownicy where lower(trim(imie_nazwisko)) = lower({sql_lit(imie)}) limit 1)"
        linie.append(
            "insert into public.wplywy_kontrakty (id, projekt_id, nazwa, strona, status, wartosc_netto, data_zakonczenia, "
            "pm_id, rozliczony, uwagi) values (" + ", ".join(sql_lit(x) for x in [
                kid, (m.get("projekt_id") or "").strip() or None, k["nazwa"], m.get("strona") or k["strona"],
                m.get("status") or k["status"], k["wartosc_netto"], k["data_zakonczenia"], "@PM@",
                str(m.get("rozliczony", "0")).strip() == "1", f"Import z Excela (wiersz {k['wiersz']})"]).replace("'@PM@'", pm_sql) + ");")
        n_k += 1
        for p in k["pozycje"]:
            linie.append(
                "insert into public.wplywy_pozycje (kontrakt_id, lp, opis, prognoza_data, prognoza_netto, nr_fv, "
                "data_wystawienia, termin_platnosci, netto, stawka_vat, brutto, status_zaplaty, kwota_wplywu, data_wplywu) "
                "values (" + ", ".join(sql_lit(p[x]) if x != "kontrakt_id" else sql_lit(kid) for x in [
                    "kontrakt_id", "lp", "opis", "prognoza_data", "prognoza_netto", "nr_fv", "data_wystawienia",
                    "termin_platnosci", "netto", "stawka_vat", "brutto", "status_zaplaty", "kwota_wplywu",
                    "data_wplywu"]) + ");")
            n_p += 1
    linie.append("commit;")
    with open(os.path.join(a.wyjscie, "import_wplywy.sql"), "w", encoding="utf-8") as f:
        f.write("\n".join(linie) + "\n")
    print(f"import_wplywy.sql: {n_k} kontraktów, {n_p} pozycji")


if __name__ == "__main__":
    main()
