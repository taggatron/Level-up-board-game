#!/usr/bin/env python3
"""
Generates all Apple App Store (iOS/iPadOS) and Google Play Store (Android) icon,
adaptive icon, splash screen, feature graphic, and web favicon assets from the
full-bleed square source artwork (`assets/source/icon-source.jpg`) and feature
graphic (`assets/source/feature-graphic-source.jpg`).

Invariants enforced:
- iOS 1024x1024 App Icon and 2732x2732 Splash PNGs are strictly opaque 8-bit RGB
  (colorType=2, no alpha channel, no tRNS chunk) with full-bleed edge-to-edge artwork.
- Google Play 512x512 icon and 1024x500 feature graphic are strictly opaque 8-bit RGB.
- Android Adaptive Icon foregrounds place the hero art cleanly inside the 66/108dp safe zone
  so circular, squircle, and rounded-square launchers never clip the subject.
"""

from pathlib import Path
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parent.parent
SRC_ICON = ROOT / "assets" / "source" / "icon-source.jpg"
SRC_FEATURE = ROOT / "assets" / "source" / "feature-graphic-source.jpg"

BG_HEX = "#1A252F"
BG_RGB = (26, 37, 47)


def center_crop_aspect(img: Image.Image, target_w: int, target_h: int) -> Image.Image:
    src_w, src_h = img.size
    target_ratio = target_w / target_h
    src_ratio = src_w / src_h
    if src_ratio > target_ratio:
        new_w = int(round(src_h * target_ratio))
        left = (src_w - new_w) // 2
        box = (left, 0, left + new_w, src_h)
    else:
        new_h = int(round(src_w / target_ratio))
        top = (src_h - new_h) // 2
        box = (0, top, src_w, top + new_h)
    return img.crop(box).resize((target_w, target_h), Image.Resampling.LANCZOS)


def save_opaque_rgb_png(img: Image.Image, dest: Path) -> None:
    dest.parent.mkdir(parents=True, exist_ok=True)
    if img.mode != "RGB":
        bg = Image.new("RGB", img.size, BG_RGB)
        if img.mode in ("RGBA", "LA"):
            bg.paste(img, mask=img.split()[-1])
        else:
            bg.paste(img.convert("RGB"))
        img = bg
    img.save(dest, format="PNG", optimize=True)


def make_rounded_emblem(icon_rgb: Image.Image, size: int, radius_ratio: float = 0.22) -> Image.Image:
    emblem = icon_rgb.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    r = int(round(size * radius_ratio))
    draw.rounded_rectangle((0, 0, size - 1, size - 1), radius=r, fill=255)
    emblem.putalpha(mask)
    return emblem


def make_circle_icon(icon_rgb: Image.Image, size: int) -> Image.Image:
    out = icon_rgb.resize((size, size), Image.Resampling.LANCZOS).convert("RGBA")
    mask = Image.new("L", (size, size), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((0, 0, size - 1, size - 1), fill=255)
    out.putalpha(mask)
    return out


def make_splash(icon_rgb: Image.Image, width: int, height: int) -> Image.Image:
    canvas = Image.new("RGBA", (width, height), (*BG_RGB, 255))
    min_dim = min(width, height)
    emblem_size = int(round(min_dim * 0.34))

    # Subtle radial glow behind emblem
    glow_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    gdraw = ImageDraw.Draw(glow_layer)
    cx, cy = width // 2, height // 2
    glow_r = int(round(emblem_size * 0.72))
    gdraw.ellipse(
        (cx - glow_r, cy - glow_r, cx + glow_r, cy + glow_r),
        fill=(78, 205, 196, 52),
    )
    glow_layer = glow_layer.filter(ImageFilter.GaussianBlur(radius=max(12, min_dim // 28)))
    canvas = Image.alpha_composite(canvas, glow_layer)

    emblem = make_rounded_emblem(icon_rgb, emblem_size, radius_ratio=0.225)
    # Crisp subtle border around splash emblem
    border_pad = max(3, emblem_size // 72)
    framed_size = emblem_size + border_pad * 2
    framed = Image.new("RGBA", (framed_size, framed_size), (0, 0, 0, 0))
    fdraw = ImageDraw.Draw(framed)
    fdraw.rounded_rectangle(
        (0, 0, framed_size - 1, framed_size - 1),
        radius=int(round(framed_size * 0.23)),
        fill=(255, 230, 109, 210),
    )
    framed.alpha_composite(emblem, (border_pad, border_pad))

    paste_x = (width - framed_size) // 2
    paste_y = (height - framed_size) // 2
    canvas.alpha_composite(framed, (paste_x, paste_y))
    return canvas.convert("RGB")


def make_adaptive_foreground(icon_rgb: Image.Image, canvas_px: int) -> Image.Image:
    """
    Android adaptive icon layer is 108dp with a 66dp (~61.1%) guaranteed safe zone and
    72dp visible viewport. Placing the artwork at ~66% centered with a soft feathered edge
    fade (no hard rounded-square border) keeps all hero pieces inside the 66dp safe circle
    and blends seamlessly into the `#1A252F` background across circle, squircle, teardrop,
    and parallax launcher masks.
    """
    layer = Image.new("RGBA", (canvas_px, canvas_px), (0, 0, 0, 0))
    inner_px = int(round(canvas_px * 0.66))
    art = icon_rgb.resize((inner_px, inner_px), Image.Resampling.LANCZOS).convert("RGBA")

    # Build a smooth feathered alpha mask so there is zero hard border seam on squircle/parallax masks
    feather = max(4, int(round(inner_px * 0.09)))
    mask = Image.new("L", (inner_px, inner_px), 0)
    draw = ImageDraw.Draw(mask)
    draw.ellipse((feather, feather, inner_px - 1 - feather, inner_px - 1 - feather), fill=255)
    mask = mask.filter(ImageFilter.GaussianBlur(radius=max(2, feather * 0.55)))
    art.putalpha(mask)

    offset = (canvas_px - inner_px) // 2
    layer.alpha_composite(art, (offset, offset))
    return layer


def main() -> None:
    if not SRC_ICON.exists():
        raise FileNotFoundError(f"Missing icon source artwork: {SRC_ICON}")

    icon_raw = Image.open(SRC_ICON).convert("RGB")
    icon_1024 = center_crop_aspect(icon_raw, 1024, 1024)

    # Core store & web assets
    save_opaque_rgb_png(icon_1024, ROOT / "assets" / "app-icon-1024.png")
    save_opaque_rgb_png(icon_1024.resize((512, 512), Image.Resampling.LANCZOS), ROOT / "assets" / "play-icon-512.png")
    save_opaque_rgb_png(icon_1024.resize((180, 180), Image.Resampling.LANCZOS), ROOT / "public" / "apple-touch-icon.png")
    favicon = make_rounded_emblem(icon_1024, 192, radius_ratio=0.22)
    (ROOT / "public").mkdir(parents=True, exist_ok=True)
    favicon.save(ROOT / "public" / "favicon.png", format="PNG", optimize=True)

    splash_2732 = make_splash(icon_1024, 2732, 2732)
    save_opaque_rgb_png(splash_2732, ROOT / "assets" / "splash-2732.png")

    if SRC_FEATURE.exists():
        feat_raw = Image.open(SRC_FEATURE).convert("RGB")
        feat_1024x500 = center_crop_aspect(feat_raw, 1024, 500)
        save_opaque_rgb_png(feat_1024x500, ROOT / "assets" / "play-feature-graphic-1024x500.png")

    # Sync into iOS Assets.xcassets if ios/ exists
    ios_assets = ROOT / "ios" / "App" / "App" / "Assets.xcassets"
    if ios_assets.exists():
        appicon_dir = ios_assets / "AppIcon.appiconset"
        save_opaque_rgb_png(icon_1024, appicon_dir / "AppIcon-512@2x.png")

        splash_dir = ios_assets / "Splash.imageset"
        for name in ("splash-2732x2732.png", "splash-2732x2732-1.png", "splash-2732x2732-2.png"):
            save_opaque_rgb_png(splash_2732, splash_dir / name)
        print("Synced opaque RGB AppIcon & Splash into ios/App/App/Assets.xcassets")

    # Sync into Android res/ if android/ exists
    android_res = ROOT / "android" / "app" / "src" / "main" / "res"
    if android_res.exists():
        densities = {
            "mdpi": (48, 108),
            "hdpi": (72, 162),
            "xhdpi": (96, 216),
            "xxhdpi": (144, 324),
            "xxxhdpi": (192, 432),
        }
        for density, (legacy_px, fg_px) in densities.items():
            mdir = android_res / f"mipmap-{density}"
            mdir.mkdir(parents=True, exist_ok=True)
            make_rounded_emblem(icon_1024, legacy_px, radius_ratio=0.18).save(
                mdir / "ic_launcher.png", format="PNG", optimize=True
            )
            make_circle_icon(icon_1024, legacy_px).save(
                mdir / "ic_launcher_round.png", format="PNG", optimize=True
            )
            make_adaptive_foreground(icon_1024, fg_px).save(
                mdir / "ic_launcher_foreground.png", format="PNG", optimize=True
            )

        anydpi = android_res / "mipmap-anydpi-v26"
        anydpi.mkdir(parents=True, exist_ok=True)
        adaptive_xml = """<?xml version="1.0" encoding="utf-8"?>
<adaptive-icon xmlns:android="http://schemas.android.com/apk/res/android">
    <background android:drawable="@color/ic_launcher_background" />
    <foreground android:drawable="@mipmap/ic_launcher_foreground" />
</adaptive-icon>
"""
        (anydpi / "ic_launcher.xml").write_text(adaptive_xml, encoding="utf-8")
        (anydpi / "ic_launcher_round.xml").write_text(adaptive_xml, encoding="utf-8")

        values_dir = android_res / "values"
        values_dir.mkdir(parents=True, exist_ok=True)
        (values_dir / "ic_launcher_background.xml").write_text(
            f"""<?xml version="1.0" encoding="utf-8"?>
<resources>
    <color name="ic_launcher_background">{BG_HEX}</color>
</resources>
""",
            encoding="utf-8",
        )

        # Android splash drawables (base + port/land densities)
        splash_targets = {
            "drawable/splash.png": (720, 1280),
            "drawable-port-mdpi/splash.png": (320, 480),
            "drawable-port-hdpi/splash.png": (480, 800),
            "drawable-port-xhdpi/splash.png": (720, 1280),
            "drawable-port-xxhdpi/splash.png": (960, 1600),
            "drawable-port-xxxhdpi/splash.png": (1280, 1920),
            "drawable-land-mdpi/splash.png": (480, 320),
            "drawable-land-hdpi/splash.png": (800, 480),
            "drawable-land-xhdpi/splash.png": (1280, 720),
            "drawable-land-xxhdpi/splash.png": (1600, 960),
            "drawable-land-xxxhdpi/splash.png": (1920, 1280),
        }
        for rel_path, (sw, sh) in splash_targets.items():
            save_opaque_rgb_png(make_splash(icon_1024, sw, sh), android_res / rel_path)
        print("Synced Android Adaptive Icons & Splash drawables into android/app/src/main/res")

    print("Mobile assets generated successfully.")


if __name__ == "__main__":
    main()
