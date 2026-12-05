#!/usr/bin/env python3
"""Write the synthetic recipe-card fixtures used by Playwright.

Each card is a solid color with the dish title. There are no photos and no
household notes. Requires Pillow (pip install pillow). Re-run from the repo
root after editing CARDS:

    python3 scripts/fixture-cards.py
"""

from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

ROOT = Path(__file__).resolve().parents[1] / "tests" / "fixtures" / "recipes" / "2026-10-26 (Oct 26-Nov 1)"

# (filename, title, background RGB)
CARDS = [
    ("B1 - Oatmeal Bowls.png", "Oatmeal Bowls", (47, 93, 80)),
    ("B2 - Yogurt Parfaits.png", "Yogurt Parfaits", (122, 92, 58)),
    ("L1 - Turkey Wraps.png", "Turkey Wraps", (68, 84, 112)),
    ("L2 - Tomato Soup.png", "Tomato Soup", (140, 72, 58)),
    ("Mon - Bean Tacos.png", "Bean Tacos", (92, 108, 52)),
    ("Wed - Veggie Burgers.png", "Veggie Burgers", (90, 70, 96)),
    ("Bonus - Berry Crisp.png", "Berry Crisp", (128, 64, 80)),
]


def main() -> None:
    ROOT.mkdir(parents=True, exist_ok=True)
    font = ImageFont.load_default(size=64)
    for name, title, color in CARDS:
        image = Image.new("RGB", (800, 1000), color)
        draw = ImageDraw.Draw(image)
        draw.rectangle((48, 48, 752, 952), outline=(255, 255, 255), width=4)
        box = draw.textbbox((0, 0), title, font=font)
        width = box[2] - box[0]
        height = box[3] - box[1]
        draw.text(((800 - width) / 2, (1000 - height) / 2), title, fill=(255, 248, 240), font=font)
        image.save(ROOT / name, "PNG")
        print(name)


if __name__ == "__main__":
    main()
