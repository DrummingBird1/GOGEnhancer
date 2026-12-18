"""
Chrome Web Store promo images, one set per store language, in that language's folder:
  store-assets/screenshots/<locale>/promo-small-440x280.png
  store-assets/screenshots/<locale>/promo-marquee-1400x560.png

    uv run --with pillow python store-assets/brand/promo.py

The texts other than English and Hebrew are machine translations.
"""
import os
from PIL import ImageDraw
import common as C
from common import *  # noqa: F401,F403

ROOT = os.path.abspath(os.path.join(HERE, ".."))

TEXTS = {
    "en": {"tag": "Know when a game on GOG.com is worth buying", "low": "Lowest price", "conv": "≈ ₪36.4",
           "chips_big": [("↗", "Buy now or wait?"), ("◎", "Price targets"), ("$", "24 currencies"), ("#", "Tags")]},
    "he": {"tag": "לדעת מתי משחק ב-GOG.com שווה קנייה", "low": "המחיר הנמוך ביותר", "conv": "≈ ₪36.4",
           "chips_big": [("↗", "לקנות או לחכות?"), ("◎", "מחירי יעד"), ("$", "24 מטבעות"), ("#", "תגיות")]},
    "de": {"tag": "Wissen, wann sich ein Spiel auf GOG.com lohnt", "low": "Tiefstpreis", "conv": "≈ 9,19 €",
           "chips_big": [("↗", "Jetzt kaufen oder warten?"), ("◎", "Zielpreise"), ("$", "24 Währungen"), ("#", "Tags")]},
    "es": {"tag": "Saber cuándo vale la pena comprar un juego en GOG.com", "low": "Precio mínimo", "conv": "≈ 9,19 €",
           "chips_big": [("↗", "¿Comprar ya o esperar?"), ("◎", "Precios objetivo"), ("$", "24 monedas"), ("#", "Etiquetas")]},
    "fr": {"tag": "Savoir quand un jeu sur GOG.com vaut le coup", "low": "Prix le plus bas", "conv": "≈ 9,19 €",
           "chips_big": [("↗", "Acheter ou attendre ?"), ("◎", "Prix cibles"), ("$", "24 devises"), ("#", "Tags")]},
    "pl": {"tag": "Wiedz, kiedy gra na GOG.com jest warta zakupu", "low": "Najniższa cena", "conv": "≈ 40,00 zł",
           "chips_big": [("↗", "Kupić czy czekać?"), ("◎", "Ceny docelowe"), ("$", "24 waluty"), ("#", "Tagi")]},
    "pt_BR": {"tag": "Saiba quando vale a pena comprar um jogo na GOG.com", "low": "Menor preço", "conv": "≈ R$ 53,95",
              "chips_big": [("↗", "Comprar ou esperar?"), ("◎", "Preços-alvo"), ("$", "24 moedas"), ("#", "Tags")]},
    "ru": {"tag": "Знайте, когда игру на GOG.com стоит покупать", "low": "Самая низкая цена", "conv": "≈ 919 ₽",
           "chips_big": [("↗", "Купить или ждать?"), ("◎", "Целевые цены"), ("$", "24 валюты"), ("#", "Теги")]},
    "zh_CN": {"tag": "知道 GOG.com 上的游戏何时值得买", "low": "最低价", "conv": "≈ ¥71.93",
              "chips_big": [("↗", "现在买还是等等？"), ("◎", "目标价"), ("$", "24 种货币"), ("#", "标签")]},
}

LATIN = (C.BOLD, C.SEMIBOLD, C.REGULAR, C.LIGHT)
CJK = (C.FONT_DIR + "msyhbd.ttc", C.FONT_DIR + "msyhbd.ttc", C.FONT_DIR + "msyh.ttc", C.FONT_DIR + "msyhl.ttc")


def use_fonts(lang):
    """Segoe UI has no Chinese: Microsoft YaHei draws the Chinese set."""
    C.BOLD, C.SEMIBOLD, C.REGULAR, C.LIGHT = CJK if lang == "zh_CN" else LATIN


def chip_width(d, label, size, glyph):
    """The width chip() will draw, worked out the same way."""
    gw = d.textlength(glyph + "  ", font=font(C.SYMBOLS, size)) if glyph else 0
    return d.textlength(label, font=font(C.SEMIBOLD, size)) + gw + size * 0.8 * 2


def out(lang, name):
    d = os.path.join(ROOT, "screenshots", lang)
    os.makedirs(d, exist_ok=True)
    return os.path.join(d, name)


def fitted(d, text, path, size, min_size, width):
    return fit_text(d, text, path, size, min_size, width) if d.textlength(text, font=font(path, size)) > width else font(path, size)


def small(lang):
    use_fonts(lang)
    w, h = 440, 280
    img = make_bg(w, h, stars=25)
    d = ImageDraw.Draw(img)
    t = TEXTS[lang]
    rtl = lang == "he"
    paste_logo(img, 104, (w - 104 - 34) if rtl else 34, 34)
    ax = (w - 34) if rtl else 34
    anchor = "ra" if rtl else "la"
    d.text((ax, 160), "GOG Enhancer", font=font(C.BOLD, 40), fill=TEXT, anchor=anchor)
    tag = he(t["tag"]) if rtl else t["tag"]
    d.text((ax, 208), tag, font=fitted(d, tag, C.REGULAR, 17, 11, w - 68), fill=MUTED, anchor=anchor)
    x = ax
    for g, label in (t["chips_big"][0], t["chips_big"][2]):
        lab = he(label) if rtl else label
        wd = chip(img, x, 250, lab, size=15, rtl=rtl, glyph=g)
        x += -(wd + 8) if rtl else (wd + 8)
    bottom_line(img, 4)
    img.save(out(lang, "promo-small-440x280.png"))


def marquee(lang):
    use_fonts(lang)
    w, h = 1400, 560
    img = make_bg(w, h, stars=70)
    d = ImageDraw.Draw(img)
    t = TEXTS[lang]
    rtl = lang == "he"
    card_w = 380
    card_x = 70 if rtl else w - 70 - card_w
    price_card(img, card_x, 90, card_w, 380, he_mode=rtl, label=he(t["low"]) if rtl else t["low"], conv=t["conv"],
               label_font=C.FONT_DIR + "segoeuib.ttf" if rtl else None)  # Segoe UI Black has no Hebrew
    paste_logo(img, 150, (w - 90 - 150) if rtl else 90, 70)
    # In Hebrew the text block sits to the right of the card, mirrored.
    if rtl:
        ax, anchor = w - 90 - 150 - 36, "ra"
    else:
        ax, anchor = 90 + 150 + 36, "la"
    d.text((ax, 78), "GOG Enhancer", font=font(C.BOLD, 84), fill=TEXT, anchor=anchor)
    tag = he(t["tag"]) if rtl else t["tag"]
    tx = (w - 90) if rtl else 90
    room = (w - 90) - (card_x + card_w + 40) if rtl else card_x - 40 - 90
    d.text((tx, 262), tag, font=fitted(d, tag, C.LIGHT, 34, 22, room), fill=(205, 190, 235), anchor="ra" if rtl else "la")
    x = tx
    y = 360
    for g, label in t["chips_big"]:
        lab = he(label) if rtl else label
        # Measure first, so a chip that would reach the price card starts a new line instead.
        need = chip_width(d, lab, 24, g)
        if x != tx and ((not rtl and x + need > card_x - 25) or (rtl and x - need < card_x + card_w + 25)):
            x = tx
            y += 74
        wd = chip(img, x, y, lab, size=24, rtl=rtl, glyph=g)
        x += -(wd + 12) if rtl else (wd + 12)
    bottom_line(img, 6)
    img.save(out(lang, "promo-marquee-1400x560.png"))


if __name__ == "__main__":
    for lang in TEXTS:
        small(lang)
        marquee(lang)
    print("promo images written for", ", ".join(TEXTS))
