"""Generuje ikony PWA (src/pwa/*.png): żółty „/” i białe „A” na czarnym tle — jak logo z paska.
Uruchomienie: python3 scripts/ikony-pwa.py  (wymaga Pillow). Wynik jest w repo, build tylko kopiuje."""
from PIL import Image, ImageDraw, ImageFont
CZARNY, ZOLTY, BIALY = (22, 21, 18), (245, 179, 1), (255, 255, 255)
FONT = "src/fonts/Roboto-Black.ttf"

def ikona(rozm, maskable=False):
    im = Image.new("RGB", (rozm, rozm), CZARNY)
    d = ImageDraw.Draw(im)
    skala = 0.62 if maskable else 0.78  # maskable: treść w bezpiecznej strefie (80%)
    f = ImageFont.truetype(FONT, int(rozm * skala))
    tekst = [("/", ZOLTY), ("A", BIALY)]
    szer = sum(d.textlength(t, font=f) for t, _ in tekst) - rozm * 0.02
    # pionowe wyśrodkowanie wspólnej ramki obu znaków ("/" schodzi pod linię bazową)
    gora = min(f.getbbox(t)[1] for t, _ in tekst); dol = max(f.getbbox(t)[3] for t, _ in tekst)
    x = (rozm - szer) / 2
    y = (rozm - (dol - gora)) / 2 - gora
    for t, kol in tekst:
        d.text((x, y), t, font=f, fill=kol)
        x += d.textlength(t, font=f) - rozm * 0.02
    return im

for n, r, m in [("ikona-192.png", 192, False), ("ikona-512.png", 512, False), ("ikona-maskable-512.png", 512, True), ("apple-touch-icon.png", 180, False), ("favicon-32.png", 32, False)]:
    ikona(r, m).save(f"src/pwa/{n}", optimize=True)
    print(n)
