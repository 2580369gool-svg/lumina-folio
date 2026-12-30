#!/usr/bin/env python3
"""
Generate all Android (Adaptive + Legacy + Splash) and Web icon assets for
流光影集 (Lumina Folio) directly from the 2048x2048 master artwork.

Design goals:
- Preserve 100% of the master artwork's exact proportions (w=54.7%, h=64.9%)
  inside the visible 72x72dp Android Adaptive Icon viewport.
- Apply a uniform-width brushed champagne-titanium metallic rim matched to the
  reference mockup, using exact first-order SDF anti-aliasing on an iOS/ColorOS
  continuous squircle (n = 4.45).
- Extend the metallic rim cleanly into the outer Android 108dp bleed zone so
  ColorOS squircle masking and press/drag parallax never expose black gaps or
  clipped corners.
"""

from __future__ import annotations

import argparse
import math
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


# Measured 8-compass champagne-titanium metallic rim stops from target mockup
# Angle convention: atan2(y, x) in degrees, 0=Right, 90=Bottom, 180/-180=Left, -90=Top
RIM_ANGLE_STOPS_DEG = np.array(
    [-180.0, -135.0, -90.0, -45.0, 0.0, 45.0, 90.0, 135.0, 180.0],
    dtype=np.float32,
)
RIM_COLOR_STOPS_RGB = np.array(
    [
        [136, 122, 106],  # -180 Left (sleek satin bronze)
        [238, 228, 214],  # -135 Top-Left (primary specular key light)
        [196, 180, 162],  #  -90 Top
        [176, 163, 146],  #  -45 Top-Right
        [128, 114, 98],   #    0 Right (sleek satin bronze)
        [184, 168, 152],  #   45 Bottom-Right (secondary warm bounce light)
        [106, 94, 83],    #   90 Bottom
        [102, 92, 82],    #  135 Bottom-Left (deepest bronze shadow)
        [136, 122, 106],  #  180 Left
    ],
    dtype=np.float32,
)


def squircle_sdf(size: int, r_vis: float, n: float = 4.45) -> tuple[np.ndarray, np.ndarray]:
    """
    Compute first-order Euclidean signed distance (in pixels) to the superellipse
    (|x/r_vis|^n + |y/r_vis|^n)^(1/n) = 1.0, plus polar angle in degrees.
    Negative = inside squircle, 0 = on squircle boundary, positive = outside.
    """
    coords = np.arange(size, dtype=np.float32) - (size - 1) / 2.0
    yy, xx = np.meshgrid(coords, coords, indexing="ij")

    ax = np.abs(xx) / r_vis
    ay = np.abs(yy) / r_vis

    eps = 1e-7
    s_pow = np.power(ax, n) + np.power(ay, n)
    s = np.power(np.maximum(s_pow, eps), 1.0 / n)

    # Exact gradient magnitude |grad(s)| for uniform rim thickness around corners
    scale = np.power(np.maximum(s, eps), 1.0 - n) / r_vis
    ds_dx = scale * np.power(np.maximum(ax, eps), n - 1.0)
    ds_dy = scale * np.power(np.maximum(ay, eps), n - 1.0)
    grad_mag = np.sqrt(ds_dx * ds_dx + ds_dy * ds_dy)
    grad_mag = np.maximum(grad_mag, 1.0 / r_vis)

    sdf_px = (s - 1.0) / grad_mag
    angles_deg = np.degrees(np.arctan2(yy, xx)).astype(np.float32)
    return sdf_px, angles_deg


def circle_sdf(size: int, radius: float) -> tuple[np.ndarray, np.ndarray]:
    coords = np.arange(size, dtype=np.float32) - (size - 1) / 2.0
    yy, xx = np.meshgrid(coords, coords, indexing="ij")
    dist = np.sqrt(xx * xx + yy * yy)
    angles_deg = np.degrees(np.arctan2(yy, xx)).astype(np.float32)
    return dist - radius, angles_deg


def evaluate_rim_rgb(
    angles_deg: np.ndarray,
    sdf_px: np.ndarray,
    rim_width: float,
    extend_outward: bool = False,
) -> np.ndarray:
    """
    Generate realistic brushed champagne-titanium metallic rim RGB across
    sdf_px in [-rim_width, 0] (and optionally extended outward for Android bleed).
    """
    h, w = angles_deg.shape
    flat_ang = angles_deg.ravel()
    rim_rgb = np.empty((h * w, 3), dtype=np.float32)
    for c in range(3):
        rim_rgb[:, c] = np.interp(flat_ang, RIM_ANGLE_STOPS_DEG, RIM_COLOR_STOPS_RGB[:, c])
    rim_rgb = rim_rgb.reshape(h, w, 3)

    # Cross-section bevel profile: t=0 at inner rim edge, t=1 at outer visible edge (sdf=0)
    t = np.clip((sdf_px + rim_width) / max(rim_width, 1e-5), 0.0, 1.0)

    # Machined chamfer highlight: crisp bright inner shoulder + silky satin outer bevel
    bevel = (
        0.92
        + 0.16 * np.exp(-((t - 0.18) / 0.16) ** 2)  # inner specular ridge
        + 0.06 * np.sin(t * math.pi)                # subtle dome sheen
        - 0.10 * np.power(t, 2.4)                   # gentle outer bevel roll-off
    )

    if extend_outward:
        # Beyond sdf_px > 0 (hidden OS bleed), smoothly keep the metallic tone
        # for ~45px (covers any ColorOS squircle variation or parallax shift),
        # then softly darken toward obsidian near the 108dp edge.
        outer_fade = np.clip((sdf_px - 42.0) / 90.0, 0.0, 1.0)
        bevel = np.where(sdf_px > 0.0, 0.90 * (1.0 - 0.65 * outer_fade), bevel)

    # Fine deterministic micro-brushed sheen along the rim
    rng = np.random.default_rng(20261230)
    grain = rng.normal(0.0, 1.6, size=(h, w, 1)).astype(np.float32)
    shaded = np.clip(rim_rgb * bevel[:, :, None] + grain, 0.0, 255.0)
    return shaded


def build_squircle_icon(master: Image.Image, size: int = 1024, rim_ratio: float = 0.0138, n: float = 4.85) -> Image.Image:
    """
    Build standalone RGBA squircle icon matching the target mockup:
    - Full-bleed master artwork inside the squircle
    - Recessed dark inner groove right inside the rim
    - Uniform brushed champagne-titanium outer rim
    - Smooth anti-aliased transparent exterior
    """
    base = master.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    base_arr = np.array(base, dtype=np.float32)

    r_vis = size / 2.0
    rim_w = size * rim_ratio  # ~15.9px on 1024px (matches 12px/824 = 1.46%)
    sdf_px, angles_deg = squircle_sdf(size, r_vis - 0.5, n=n)

    # Recessed dark bevel just inside the metallic rim (2.5px soft darkening)
    inner_groove = np.exp(-((sdf_px + rim_w + 1.8) / 2.2) ** 2) * (sdf_px < -rim_w + 0.5)
    art = base_arr * (1.0 - 0.30 * inner_groove[:, :, None])

    rim_rgb = evaluate_rim_rgb(angles_deg, sdf_px, rim_w, extend_outward=False)

    # Anti-aliased blend from artwork to metallic rim at sdf = -rim_w
    rim_blend = np.clip((sdf_px + rim_w + 0.75) / 1.5, 0.0, 1.0)
    composed_rgb = art * (1.0 - rim_blend[:, :, None]) + rim_rgb * rim_blend[:, :, None]

    # Anti-aliased outer squircle alpha at sdf = 0
    alpha = np.clip((0.75 - sdf_px) / 1.5, 0.0, 1.0) * 255.0

    rgba = np.dstack([np.clip(composed_rgb, 0, 255), alpha]).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def build_round_icon(master: Image.Image, size: int = 512, rim_ratio: float = 0.017) -> Image.Image:
    """Build legacy circular icon with matching brushed champagne-titanium rim."""
    # Scale artwork slightly to 0.94x inside circle so L-frame corners breathe cleanly
    bg_color = (20, 25, 34)
    canvas = Image.new("RGB", (size, size), bg_color)
    inner_sz = int(round(size * 0.94))
    resized = master.convert("RGB").resize((inner_sz, inner_sz), Image.Resampling.LANCZOS)
    offset = (size - inner_sz) // 2
    canvas.paste(resized, (offset, offset))
    base_arr = np.array(canvas, dtype=np.float32)

    r_vis = size / 2.0 - 0.5
    rim_w = size * rim_ratio
    sdf_px, angles_deg = circle_sdf(size, r_vis)

    inner_groove = np.exp(-((sdf_px + rim_w + 1.4) / 1.8) ** 2) * (sdf_px < -rim_w + 0.5)
    art = base_arr * (1.0 - 0.30 * inner_groove[:, :, None])

    rim_rgb = evaluate_rim_rgb(angles_deg, sdf_px, rim_w, extend_outward=False)
    rim_blend = np.clip((sdf_px + rim_w + 0.75) / 1.5, 0.0, 1.0)
    composed_rgb = art * (1.0 - rim_blend[:, :, None]) + rim_rgb * rim_blend[:, :, None]
    alpha = np.clip((0.75 - sdf_px) / 1.5, 0.0, 1.0) * 255.0

    rgba = np.dstack([np.clip(composed_rgb, 0, 255), alpha]).astype(np.uint8)
    return Image.fromarray(rgba, mode="RGBA")


def build_adaptive_foreground(master: Image.Image, full_size: int = 1536, rim_ratio: float = 0.0145, n: float = 4.75) -> Image.Image:
    """
    Build Android Adaptive Icon 108x108dp foreground image.
    - Visible Android/ColorOS viewport is the central 72x72dp (2/3 of full_size = 1024px).
    - Master artwork is placed 1:1 into that 72x72dp viewport so proportions match
      the target mockup exactly.
    - Champagne-titanium metallic rim starts just inside 72dp (at 69.6dp) and
      extends seamlessly outward into the 18dp OS bleed zone so ColorOS squircle
      masking and press/drag parallax always show a clean, unbroken metallic rim.
    """
    vis_size = int(round(full_size * (72.0 / 108.0)))  # 1024 when full_size=1536
    pad = (full_size - vis_size) // 2

    # Place master artwork in the central 72dp viewport, clamping edge pixels outward
    # underneath the metallic bleed (only used near the inner edge before rim starts).
    vis_art = master.convert("RGB").resize((vis_size, vis_size), Image.Resampling.LANCZOS)
    vis_arr = np.array(vis_art, dtype=np.float32)
    padded_arr = np.pad(vis_arr, ((pad, full_size - vis_size - pad), (pad, full_size - vis_size - pad), (0, 0)), mode="edge")

    r_vis = vis_size / 2.0
    rim_w = vis_size * rim_ratio  # ~16.9px on 1024px visible viewport (~1.19dp on 72dp)
    sdf_px, angles_deg = squircle_sdf(full_size, r_vis, n=n)

    # Dark inner groove just inside the metallic rim
    inner_groove = np.exp(-((sdf_px + rim_w + 1.8) / 2.2) ** 2) * (sdf_px < -rim_w + 0.5)
    art = padded_arr * (1.0 - 0.30 * inner_groove[:, :, None])

    rim_rgb = evaluate_rim_rgb(angles_deg, sdf_px, rim_w, extend_outward=True)

    # Blend smoothly from artwork -> metallic rim at sdf = -rim_w
    rim_blend = np.clip((sdf_px + rim_w + 0.85) / 1.7, 0.0, 1.0)
    composed_rgb = art * (1.0 - rim_blend[:, :, None]) + rim_rgb * rim_blend[:, :, None]

    return Image.fromarray(np.clip(composed_rgb, 0, 255).astype(np.uint8), mode="RGB")


def build_splash_icon(squircle_1024: Image.Image, canvas_size: int = 576) -> Image.Image:
    """
    Build Android 12+ SplashScreen animated icon (240x240dp canvas; safe visible
    center circle is diameter 160dp = 66.7%).
    Place the champagne-rimmed squircle icon cleanly centered inside the safe circle
    (52% width -> diagonal stays strictly inside 66.7% circle) with soft ambient shadow.
    """
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    icon_sz = int(round(canvas_size * 0.50))  # 288px -> corner-to-corner ~350px < 384px safe circle
    icon = squircle_1024.resize((icon_sz, icon_sz), Image.Resampling.LANCZOS)

    # Soft dark drop shadow underneath floating icon
    shadow_alpha = icon.getchannel("A")
    shadow_layer = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    off = (canvas_size - icon_sz) // 2
    shadow_box = Image.new("RGBA", (icon_sz, icon_sz), (0, 0, 0, 145))
    shadow_box.putalpha(shadow_alpha.point(lambda p: int(p * 0.55)))
    shadow_layer.paste(shadow_box, (off, off + int(canvas_size * 0.018)))
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=canvas_size * 0.028))

    canvas = Image.alpha_composite(canvas, shadow_layer)
    canvas.paste(icon, (off, off), icon)
    return canvas


def build_legacy_splash(squircle_1024: Image.Image, width: int, height: int) -> Image.Image:
    """Build legacy darkroom splash screen matching #10141C obsidian tone."""
    bg = Image.new("RGBA", (width, height), (16, 20, 28, 255))
    icon_sz = int(round(min(width, height) * 0.34))
    icon = squircle_1024.resize((icon_sz, icon_sz), Image.Resampling.LANCZOS)
    off_x = (width - icon_sz) // 2
    off_y = (height - icon_sz) // 2

    shadow_layer = Image.new("RGBA", (width, height), (0, 0, 0, 0))
    shadow_box = Image.new("RGBA", (icon_sz, icon_sz), (0, 0, 0, 160))
    shadow_box.putalpha(icon.getchannel("A").point(lambda p: int(p * 0.55)))
    shadow_layer.paste(shadow_box, (off_x, off_y + max(4, icon_sz // 28)))
    shadow_layer = shadow_layer.filter(ImageFilter.GaussianBlur(radius=max(6, icon_sz // 16)))

    composed = Image.alpha_composite(bg, shadow_layer)
    composed.paste(icon, (off_x, off_y), icon)
    return composed.convert("RGB")


def simulate_launcher_mask(adaptive_fg: Image.Image, out_size: int, n: float) -> Image.Image:
    """Simulate how ColorOS / Android masks the central 72dp of a 108dp adaptive icon."""
    full_sz = adaptive_fg.width
    vis_sz = int(round(full_sz * (72.0 / 108.0)))
    pad = (full_sz - vis_sz) // 2
    cropped = adaptive_fg.crop((pad, pad, pad + vis_sz, pad + vis_sz)).resize(
        (out_size, out_size), Image.Resampling.LANCZOS
    )
    sdf_px, _ = squircle_sdf(out_size, out_size / 2.0 - 0.5, n=n)
    alpha = np.clip((0.75 - sdf_px) / 1.5, 0.0, 1.0) * 255.0
    arr = np.array(cropped, dtype=np.uint8)
    rgba = np.dstack([arr, alpha.astype(np.uint8)])
    return Image.fromarray(rgba, mode="RGBA")


def write_preview_sheet(
    target_path: Path | None,
    squircle_1024: Image.Image,
    adaptive_fg_1536: Image.Image,
    splash_icon_576: Image.Image,
    out_path: Path,
) -> None:
    """Create side-by-side visual QA contact sheet in scratch dir."""
    W, H = 1600, 960
    sheet = Image.new("RGB", (W, H), (22, 33, 50))
    draw = ImageDraw.Draw(sheet)

    # 1. Target reference crop (top-left)
    if target_path and target_path.exists():
        t_img = Image.open(target_path).convert("RGB")
        t_crop = t_img.crop((310, 480, 1190, 1360)).resize((340, 340), Image.Resampling.LANCZOS)
        sheet.paste(t_crop, (40, 60))
        draw.text((40, 34), "1. Target Reference (Mockup)", fill=(230, 224, 210))

    # 2. Our Standalone Squircle Icon (1024 -> 340)
    sq_340 = squircle_1024.resize((340, 340), Image.Resampling.LANCZOS)
    sheet.paste(sq_340, (430, 60), sq_340)
    draw.text((430, 34), "2. Our Squircle Icon (Web / Legacy)", fill=(230, 224, 210))

    # 3. ColorOS Default Squircle Simulation (n=4.85) from Adaptive 108dp
    sim_default = simulate_launcher_mask(adaptive_fg_1536, 340, n=4.85)
    sheet.paste(sim_default, (820, 60), sim_default)
    draw.text((820, 34), "3. ColorOS Adaptive Mask (n=4.85)", fill=(230, 224, 210))

    # 4. Tighter ColorOS Squircle Simulation (n=4.2) from Adaptive 108dp
    sim_tight = simulate_launcher_mask(adaptive_fg_1536, 340, n=4.2)
    sheet.paste(sim_tight, (1210, 60), sim_tight)
    draw.text((1210, 34), "4. Tighter Squircle Mask (n=4.2)", fill=(230, 224, 210))

    # Bottom row: Raw 108dp adaptive canvas, Android 12 Splash preview, and small 60dp home screen checks
    raw_300 = adaptive_fg_1536.resize((300, 300), Image.Resampling.LANCZOS)
    sheet.paste(raw_300, (60, 480))
    draw.text((60, 454), "5. Raw 108dp Adaptive Foreground", fill=(230, 224, 210))

    # Android 12 Splash screen preview on #10141C
    splash_bg = Image.new("RGBA", (300, 300), (16, 20, 28, 255))
    sp_300 = splash_icon_576.resize((300, 300), Image.Resampling.LANCZOS)
    splash_bg = Image.alpha_composite(splash_bg, sp_300)
    sheet.paste(splash_bg.convert("RGB"), (430, 480))
    draw.text((430, 454), "6. Android 12+ Cold Splash", fill=(230, 224, 210))

    # Home screen small-size checks (dark / light / colorful wallpaper patches)
    wallpapers = [
        ("Dark Home", (12, 14, 18), 820),
        ("Light Home", (236, 238, 242), 1060),
        ("Photo Home", (64, 92, 118), 1300),
    ]
    for label, col, x0 in wallpapers:
        draw.rectangle([x0, 480, x0 + 210, 780], fill=col)
        draw.text((x0, 454), f"7. {label} (60/48dp)", fill=(230, 224, 210))
        ic_96 = sim_default.resize((96, 96), Image.Resampling.LANCZOS)
        ic_64 = sim_default.resize((64, 64), Image.Resampling.LANCZOS)
        sheet.paste(ic_96, (x0 + 57, 520), ic_96)
        sheet.paste(ic_64, (x0 + 73, 660), ic_64)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="PNG")
    print(f"Saved QA preview sheet -> {out_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Render Lumina Folio icons from master artwork.")
    parser.add_argument("--master", type=Path, default=Path("assets/icon-master.jpeg"))
    parser.add_argument("--res-root", type=Path, default=Path("android/app/src/main/res"))
    parser.add_argument("--public-dir", type=Path, default=Path("public"))
    parser.add_argument("--preview-out", type=Path, default=None)
    parser.add_argument("--target-ref", type=Path, default=None)
    parser.add_argument("--preview-only", action="store_true")
    args = parser.parse_args()

    if not args.master.exists():
        raise FileNotFoundError(f"Master icon not found: {args.master}")

    master = Image.open(args.master).convert("RGB")
    squircle_1024 = build_squircle_icon(master, size=1024)
    round_512 = build_round_icon(master, size=512)
    adaptive_fg_1536 = build_adaptive_foreground(master, full_size=1536)
    splash_icon_576 = build_splash_icon(squircle_1024, canvas_size=576)

    if args.preview_out is not None:
        write_preview_sheet(args.target_ref, squircle_1024, adaptive_fg_1536, splash_icon_576, args.preview_out)

    if args.preview_only:
        return

    res_root = args.res_root

    # 1. Android Adaptive Icon foreground (108dp across densities) + legacy launcher icons (48dp across densities)
    densities = [
        ("mipmap-mdpi", 48, 108),
        ("mipmap-hdpi", 72, 162),
        ("mipmap-xhdpi", 96, 216),
        ("mipmap-xxhdpi", 144, 324),
        ("mipmap-xxxhdpi", 192, 432),
    ]
    for folder, legacy_px, adaptive_px in densities:
        d = res_root / folder
        d.mkdir(parents=True, exist_ok=True)
        squircle_1024.resize((legacy_px, legacy_px), Image.Resampling.LANCZOS).save(d / "ic_launcher.png", optimize=True)
        round_512.resize((legacy_px, legacy_px), Image.Resampling.LANCZOS).save(d / "ic_launcher_round.png", optimize=True)
        adaptive_fg_1536.resize((adaptive_px, adaptive_px), Image.Resampling.LANCZOS).save(
            d / "ic_launcher_foreground.png", optimize=True
        )

    # 2. Android 12+ Cold Launch Splash Screen icon (drawable-xxxhdpi / nodpi)
    splash_icon_dir = res_root / "drawable-nodpi"
    splash_icon_dir.mkdir(parents=True, exist_ok=True)
    splash_icon_576.save(splash_icon_dir / "ic_splash_logo.png", optimize=True)

    # 3. Legacy drawable*/splash.png replacements
    splash_sizes = {
        "drawable": (480, 480),
        "drawable-port-mdpi": (320, 480),
        "drawable-port-hdpi": (480, 800),
        "drawable-port-xhdpi": (720, 1280),
        "drawable-port-xxhdpi": (960, 1600),
        "drawable-port-xxxhdpi": (1280, 1920),
        "drawable-land-mdpi": (480, 320),
        "drawable-land-hdpi": (800, 480),
        "drawable-land-xhdpi": (1280, 720),
        "drawable-land-xxhdpi": (1600, 960),
        "drawable-land-xxxhdpi": (1920, 1280),
    }
    for entry in os.listdir(res_root):
        if entry in splash_sizes:
            w, h = splash_sizes[entry]
            sp_path = res_root / entry / "splash.png"
            if sp_path.exists():
                build_legacy_splash(squircle_1024, w, h).save(sp_path, optimize=True)

    # 4. Web / PWA favicon & icon
    args.public_dir.mkdir(parents=True, exist_ok=True)
    squircle_1024.resize((512, 512), Image.Resampling.LANCZOS).save(args.public_dir / "app-icon.png", optimize=True)

    print("Successfully rendered all Android Adaptive, Legacy, Splash, and Web icons from master artwork.")


if __name__ == "__main__":
    main()
