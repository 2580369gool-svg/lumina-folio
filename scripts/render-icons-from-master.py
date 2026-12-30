#!/usr/bin/env python3
"""
Generate all Android (True Two-Layer Adaptive + Legacy + Splash) and Web icon
assets for 流光影集 (Lumina Folio) directly from the 2048x2048 master artwork.

ColorOS 17 / Android 14+ Morph-Safe Design:
- During ColorOS app open/exit animations, the launcher morphs a tall 9:20
  window into the 1:1 icon (uncovering the top/bottom 18dp bleed zones of the
  108x108dp adaptive icon) AND slides <foreground> independently over
  <background> for 3D spring rebound.
- Therefore:
  1. <background> (`ic_launcher_background.png`, 108x108dp) is a 100% seamless,
     borderless dark-slate obsidian gradient fitted directly to the master
     artwork's backdrop — ZERO outer rim or bleed halo that could peek out as
     a "second layer" during open/exit morphs.
  2. <foreground> (`ic_launcher_foreground.png`, 108x108dp RGBA) cleanly
     isolates the champagne-titanium L-frame + recessed darkroom + prism beam
     with exact inverse-alpha compositing so that:
       - At rest: foreground over background reproduces the master artwork
         seamlessly.
       - During open/exit parallax & vertical morph: ONLY the glowing L-frame
         emblem glides smoothly over continuous dark obsidian with zero box
         seams or ghost layers.
  3. Android 12+ Cold Splash (`ic_splash_logo.png`) floats the clean L-frame
     prism emblem on matching dark obsidian `#141922` (no awkward square box
     inside a circular splash mask).
"""

from __future__ import annotations

import argparse
import os
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


def fit_smooth_background(master_rgb: np.ndarray, full_size: int, vis_size: int) -> np.ndarray:
    """
    Fit a smooth 2D quadratic dark-slate gradient to the clean background
    pixels of the master artwork (excluding the L-frame and bottom-right
    rainbow beam) and evaluate it seamlessly across the entire 108x108dp canvas.
    """
    h, w, _ = master_rgb.shape
    # Sample clean background strips: top edge, left edge, top-right corner, bottom-left corner
    yy_m, xx_m = np.meshgrid(
        np.linspace(-1.0, 1.0, h, dtype=np.float32),
        np.linspace(-1.0, 1.0, w, dtype=np.float32),
        indexing="ij",
    )

    # Mask of known pure-background pixels in the master image (away from frame & BR prism beam)
    bg_mask = (
        (yy_m < -0.72)  # top strip
        | (xx_m < -0.66)  # left strip
        | ((xx_m > 0.68) & (yy_m < 0.05))  # upper-right strip
        | ((yy_m > 0.72) & (xx_m < 0.15))  # lower-left strip
    )
    # Exclude any stray bright pixels just in case
    lum = master_rgb.mean(axis=2)
    bg_mask &= lum < 75.0

    xs = xx_m[bg_mask]
    ys = yy_m[bg_mask]
    # 2D quadratic polynomial basis: [1, x, y, x^2, xy, y^2]
    A = np.column_stack([np.ones_like(xs), xs, ys, xs * xs, xs * ys, ys * ys])

    # Coordinate grid of the full 108dp canvas in the same normalized space
    # where [-1, 1] corresponds to the central vis_size (72dp) viewport.
    scale = full_size / float(vis_size)  # 1.5 for 108dp / 72dp
    coords = np.linspace(-scale, scale, full_size, dtype=np.float32)
    yy_f, xx_f = np.meshgrid(coords, coords, indexing="ij")
    # Gently clamp extrapolation beyond [-1.25, 1.25] so corners never blow up quadratically
    xf_c = np.clip(xx_f, -1.25, 1.25)
    yf_c = np.clip(yy_f, -1.25, 1.25)
    A_full = np.column_stack(
        [
            np.ones(full_size * full_size, dtype=np.float32),
            xf_c.ravel(),
            yf_c.ravel(),
            (xf_c * xf_c).ravel(),
            (xf_c * yf_c).ravel(),
            (yf_c * yf_c).ravel(),
        ]
    )

    bg_full = np.empty((full_size, full_size, 3), dtype=np.float32)
    for c in range(3):
        coef, *_ = np.linalg.lstsq(A, master_rgb[:, :, c][bg_mask], rcond=None)
        plane = (A_full @ coef).reshape(full_size, full_size)
        bg_full[:, :, c] = np.clip(plane, 12.0, 68.0)

    return bg_full


def build_adaptive_layers(master: Image.Image, full_size: int = 1536) -> tuple[Image.Image, Image.Image, Image.Image]:
    """
    Build cleanly separated 108x108dp Adaptive Icon layers:
    - bg_img: seamless full-bleed dark-slate obsidian RGB background
    - fg_img: transparent RGBA foreground with exact 6-vertex L-frame polygon +
      pure-black drop shadow + pure luminous prism beam (ZERO trapped slate
      background halo when ColorOS shifts foreground or shows cold splash!)
    - full_composed: exact full-bleed composite (108x108dp)
    """
    vis_size = int(round(full_size * (72.0 / 108.0)))  # 1024 when full_size=1536
    pad = (full_size - vis_size) // 2

    master_vis = master.convert("RGB").resize((vis_size, vis_size), Image.Resampling.LANCZOS)
    master_arr = np.array(master_vis, dtype=np.float32)

    # 1. Seamless 108dp background plane fitted to master's dark slate
    bg_arr = fit_smooth_background(master_arr, full_size, vis_size)
    bg_vis = bg_arr[pad : pad + vis_size, pad : pad + vis_size]

    # 2. Exact 6-vertex outer polygon of the champagne-titanium L-frame
    #    (measured directly on 2048x2048 master artwork; tight to outer bevel)
    poly_norm = [
        (0.3465, 0.1748),  # top-left chamfer start
        (0.7715, 0.1748),  # top-right corner
        (0.7715, 0.6540),  # right vertical lower tip (just past prism exit)
        (0.5995, 0.8248),  # bottom-right miter corner
        (0.2232, 0.8248),  # bottom-left corner
        (0.2232, 0.2975),  # left vertical top (chamfer end)
    ]
    # Supersample 4x for silky anti-aliased polygon edge
    ss = 4
    poly_hi = Image.new("L", (vis_size * ss, vis_size * ss), 0)
    pts_hi = [(x * vis_size * ss, y * vis_size * ss) for x, y in poly_norm]
    ImageDraw.Draw(poly_hi).polygon(pts_hi, fill=255)
    poly_mask = np.array(poly_hi.resize((vis_size, vis_size), Image.Resampling.LANCZOS), dtype=np.float32) / 255.0

    # Slightly feather outer 1px of polygon for seamless blend into cast shadow/glow
    poly_dilated = np.array(
        poly_hi.filter(ImageFilter.MaxFilter(9)).resize((vis_size, vis_size), Image.Resampling.LANCZOS),
        dtype=np.float32,
    ) / 255.0

    # 3. Outside the L-frame polygon, decompose residual (master - bg) cleanly into:
    #    (a) Pure luminous prism glow (where master > bg)
    #    (b) Pure dark cast drop shadow (where master < bg, localized near the frame)
    diff = master_arr - bg_vis
    pos_diff = np.maximum(diff, 0.0)
    neg_diff = np.maximum(-diff, 0.0)

    # Subtract tiny JPEG compression noise floor (<= 3.0) so background outside is 100% alpha=0
    # while preserving the full richness of the cyan/violet/amber prism tail.
    pos_clean = np.maximum(pos_diff - 3.0, 0.0)
    pos_peak = pos_clean.max(axis=2)

    # Soft radial distance fade ONLY near the very outer rim of the 72dp viewport
    yy_v, xx_v = np.meshgrid(
        np.linspace(0.0, 1.0, vis_size, dtype=np.float32),
        np.linspace(0.0, 1.0, vis_size, dtype=np.float32),
        indexing="ij",
    )
    edge_dist = np.minimum(np.minimum(xx_v, 1.0 - xx_v), np.minimum(yy_v, 1.0 - yy_v))
    edge_fade = np.clip((edge_dist - 0.005) / 0.055, 0.0, 1.0)
    edge_fade = edge_fade * edge_fade * (3.0 - 2.0 * edge_fade)

    # Prism beam straight-alpha: F_beam = clip(B + L / a, 0, 255)
    a_beam = np.clip(pos_peak / 170.0, 0.0, 1.0) * edge_fade
    beam_rgb = np.clip(bg_vis + pos_clean / np.maximum(a_beam, 1e-4)[:, :, None], 0.0, 255.0)

    # Soft dark cast shadow just outside the L-frame (within ~4% of frame boundary)
    shadow_zone_img = Image.fromarray(np.clip(poly_dilated * 255.0, 0, 255).astype(np.uint8), mode="L")
    shadow_zone_img = shadow_zone_img.filter(ImageFilter.GaussianBlur(radius=vis_size * 0.032))
    shadow_zone = np.clip(np.array(shadow_zone_img, dtype=np.float32) / 255.0 * 2.2, 0.0, 1.0)

    neg_lum = np.maximum(neg_diff.mean(axis=2) - 3.5, 0.0)
    bg_lum = np.maximum(bg_vis.mean(axis=2), 18.0)
    a_shadow = np.clip(neg_lum / bg_lum, 0.0, 0.82) * shadow_zone * (1.0 - poly_mask) * edge_fade

    # Combine outside layers (beam over pure-black shadow)
    out_alpha = np.clip(a_beam + a_shadow * (1.0 - a_beam), 0.0, 1.0)
    out_rgb = np.where(
        out_alpha[:, :, None] > 1e-4,
        (beam_rgb * a_beam[:, :, None]) / np.maximum(out_alpha, 1e-4)[:, :, None],
        0.0,
    )

    # Final foreground: exact master pixels inside L-frame polygon over decomposed exterior
    fg_alpha_vis = np.clip(poly_mask + out_alpha * (1.0 - poly_mask), 0.0, 1.0)
    fg_rgb_vis = np.where(
        fg_alpha_vis[:, :, None] > 1e-4,
        (master_arr * poly_mask[:, :, None] + out_rgb * (out_alpha * (1.0 - poly_mask))[:, :, None])
        / np.maximum(fg_alpha_vis, 1e-4)[:, :, None],
        0.0,
    )

    # Assemble 108x108dp transparent RGBA foreground
    fg_full = np.zeros((full_size, full_size, 4), dtype=np.uint8)
    fg_full[pad : pad + vis_size, pad : pad + vis_size, :3] = np.clip(fg_rgb_vis, 0, 255).astype(np.uint8)
    fg_full[pad : pad + vis_size, pad : pad + vis_size, 3] = np.clip(fg_alpha_vis * 255.0, 0, 255).astype(np.uint8)

    bg_img = Image.fromarray(np.clip(bg_arr, 0, 255).astype(np.uint8), mode="RGB")
    fg_img = Image.fromarray(fg_full, mode="RGBA")

    # Full-bleed composite (108dp) for verification
    comp = Image.alpha_composite(bg_img.convert("RGBA"), fg_img).convert("RGB")
    return bg_img, fg_img, comp


def squircle_alpha(size: int, n: float = 4.6) -> np.ndarray:
    coords = np.arange(size, dtype=np.float32) - (size - 1) / 2.0
    yy, xx = np.meshgrid(coords, coords, indexing="ij")
    r_vis = size / 2.0 - 0.5
    ax = np.abs(xx) / r_vis
    ay = np.abs(yy) / r_vis
    eps = 1e-7
    s = np.power(np.maximum(np.power(ax, n) + np.power(ay, n), eps), 1.0 / n)
    scale = np.power(np.maximum(s, eps), 1.0 - n) / r_vis
    grad = np.sqrt((scale * np.power(np.maximum(ax, eps), n - 1.0)) ** 2 + (scale * np.power(np.maximum(ay, eps), n - 1.0)) ** 2)
    sdf = (s - 1.0) / np.maximum(grad, 1.0 / r_vis)
    return np.clip((0.75 - sdf) / 1.5, 0.0, 1.0)


def build_legacy_squircle(master: Image.Image, size: int = 512) -> Image.Image:
    """Clean borderless squircle icon for Web favicon & legacy non-adaptive launchers."""
    base = master.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    arr = np.array(base, dtype=np.uint8)
    alpha = (squircle_alpha(size, n=4.6) * 255.0).astype(np.uint8)
    return Image.fromarray(np.dstack([arr, alpha]), mode="RGBA")


def build_legacy_round(master: Image.Image, size: int = 512) -> Image.Image:
    """Clean borderless circular legacy icon."""
    base = master.convert("RGB").resize((size, size), Image.Resampling.LANCZOS)
    arr = np.array(base, dtype=np.uint8)
    coords = np.arange(size, dtype=np.float32) - (size - 1) / 2.0
    yy, xx = np.meshgrid(coords, coords, indexing="ij")
    dist = np.sqrt(xx * xx + yy * yy)
    alpha = np.clip((size / 2.0 - 0.5 - dist + 0.75) / 1.5, 0.0, 1.0) * 255.0
    return Image.fromarray(np.dstack([arr, alpha.astype(np.uint8)]), mode="RGBA")


def build_splash_logo(fg_1536: Image.Image, canvas_size: int = 576) -> Image.Image:
    """
    Build Android 12+ Cold Launch SplashScreen animated icon (240x240dp canvas;
    safe visible center circle is 160dp = 66.7%).
    Floats ONLY the clean L-frame + prism light emblem cleanly in the center —
    no square box or outer border, so cold launch melts seamlessly into the darkroom UI.
    """
    # Crop central 72dp viewport of transparent foreground and scale into 62% of splash canvas
    vis = int(round(fg_1536.width * (72.0 / 108.0)))
    pad = (fg_1536.width - vis) // 2
    emblem = fg_1536.crop((pad, pad, pad + vis, pad + vis))

    target_sz = int(round(canvas_size * 0.62))
    emblem_resized = emblem.resize((target_sz, target_sz), Image.Resampling.LANCZOS)
    canvas = Image.new("RGBA", (canvas_size, canvas_size), (0, 0, 0, 0))
    off = (canvas_size - target_sz) // 2
    canvas.paste(emblem_resized, (off, off), emblem_resized)
    return canvas


def build_legacy_splash(fg_1536: Image.Image, width: int, height: int) -> Image.Image:
    """Legacy darkroom splash screen matching #161C26 dark slate."""
    bg = Image.new("RGBA", (width, height), (22, 28, 38, 255))
    vis = int(round(fg_1536.width * (72.0 / 108.0)))
    pad = (fg_1536.width - vis) // 2
    emblem = fg_1536.crop((pad, pad, pad + vis, pad + vis))
    sz = int(round(min(width, height) * 0.44))
    emblem_resized = emblem.resize((sz, sz), Image.Resampling.LANCZOS)
    off_x = (width - sz) // 2
    off_y = (height - sz) // 2
    bg.paste(emblem_resized, (off_x, off_y), emblem_resized)
    return bg.convert("RGB")


def simulate_coloros_morph(
    bg_1536: Image.Image,
    fg_1536: Image.Image,
    out_w: int,
    out_h: int,
    fg_shift_y: int = 0,
    corner_r_ratio: float = 0.24,
) -> Image.Image:
    """
    Simulate ColorOS 17 open/exit morph frame where:
    - The visible icon box temporarily stretches vertically (e.g. 72dp x 94dp),
      uncovering the top/bottom 18dp bleed zones of the 108x108dp icon.
    - <foreground> slides slightly relative to <background> (parallax rebound).
    """
    full = bg_1536.width  # 1536
    # Map 72dp width -> 1024px of 1536px
    crop_w = int(round(full * (72.0 / 108.0)))
    crop_h = min(full, int(round(crop_w * (out_h / float(out_w)))))

    # Composite with parallax shift on foreground
    composed = bg_1536.convert("RGBA")
    shifted_fg = Image.new("RGBA", (full, full), (0, 0, 0, 0))
    shifted_fg.paste(fg_1536, (0, fg_shift_y), fg_1536)
    composed = Image.alpha_composite(composed, shifted_fg).convert("RGB")

    x0 = (full - crop_w) // 2
    y0 = (full - crop_h) // 2
    cropped = composed.crop((x0, y0, x0 + crop_w, y0 + crop_h)).resize((out_w, out_h), Image.Resampling.LANCZOS)

    # Rounded-rect mask matching ColorOS morph container
    mask = Image.new("L", (out_w, out_h), 0)
    r = int(round(min(out_w, out_h) * corner_r_ratio))
    ImageDraw.Draw(mask).rounded_rectangle([0, 0, out_w - 1, out_h - 1], radius=r, fill=255)
    out = cropped.convert("RGBA")
    out.putalpha(mask)
    return out


def write_preview_sheet(
    bg_1536: Image.Image,
    fg_1536: Image.Image,
    splash_576: Image.Image,
    out_path: Path,
) -> None:
    W, H = 1600, 900
    sheet = Image.new("RGB", (W, H), (22, 33, 50))
    draw = ImageDraw.Draw(sheet)

    # 1. ColorOS Resting Icon (1:1 squircle)
    rest = simulate_coloros_morph(bg_1536, fg_1536, 300, 300, fg_shift_y=0, corner_r_ratio=0.24)
    sheet.paste(rest, (50, 60), rest)
    draw.text((50, 32), "1. ColorOS Resting Icon (1:1)", fill=(235, 228, 215))

    # 2. ColorOS Exit Morph Frame (tall 72x94dp + upward fg spring shift!)
    morph1 = simulate_coloros_morph(bg_1536, fg_1536, 260, 340, fg_shift_y=-42, corner_r_ratio=0.28)
    sheet.paste(morph1, (430, 50), morph1)
    draw.text((430, 22), "2. Exit Morph (Tall 72x94dp + Shift)", fill=(235, 228, 215))

    # 3. ColorOS Open Morph Frame (tall 72x88dp + downward fg shift)
    morph2 = simulate_coloros_morph(bg_1536, fg_1536, 275, 330, fg_shift_y=36, corner_r_ratio=0.26)
    sheet.paste(morph2, (770, 55), morph2)
    draw.text((770, 22), "3. Open Morph (Tall 72x88dp + Shift)", fill=(235, 228, 215))

    # 4. Android 12+ Cold Launch Splash Screen
    sp_bg = Image.new("RGBA", (320, 320), (22, 28, 38, 255))
    sp_fg = splash_576.resize((320, 320), Image.Resampling.LANCZOS)
    sp_comp = Image.alpha_composite(sp_bg, sp_fg).convert("RGB")
    sheet.paste(sp_comp, (1140, 55))
    draw.text((1140, 22), "4. Android 12+ Cold Launch Splash", fill=(235, 228, 215))

    # Bottom row: Raw <background> 108dp, Raw <foreground> 108dp on checkerboard, Home screen checks
    bg_300 = bg_1536.resize((300, 300), Image.Resampling.LANCZOS)
    sheet.paste(bg_300, (50, 470))
    draw.text((50, 442), "5. Raw <background> (108dp Seamless)", fill=(235, 228, 215))

    # Checkerboard for transparent <foreground>
    chk = Image.new("RGB", (300, 300), (42, 46, 54))
    cdraw = ImageDraw.Draw(chk)
    for y in range(0, 300, 20):
        for x in range(0, 300, 20):
            if ((x // 20) + (y // 20)) % 2 == 0:
                cdraw.rectangle([x, y, x + 19, y + 19], fill=(58, 63, 74))
    fg_300 = fg_1536.resize((300, 300), Image.Resampling.LANCZOS)
    chk_rgba = Image.alpha_composite(chk.convert("RGBA"), fg_300).convert("RGB")
    sheet.paste(chk_rgba, (430, 470))
    draw.text((430, 442), "6. Raw <foreground> (108dp Transparent)", fill=(235, 228, 215))

    # Wallpaper checks
    wallpapers = [
        ("Dark Home", (12, 14, 18), 810),
        ("Light Home", (236, 238, 242), 1060),
        ("Photo Home", (78, 114, 152), 1310),
    ]
    for label, col, x0 in wallpapers:
        draw.rectangle([x0, 470, x0 + 215, 770], fill=col)
        draw.text((x0, 442), f"7. {label}", fill=(235, 228, 215))
        ic_96 = rest.resize((96, 96), Image.Resampling.LANCZOS)
        ic_64 = rest.resize((64, 64), Image.Resampling.LANCZOS)
        sheet.paste(ic_96, (x0 + 60, 515), ic_96)
        sheet.paste(ic_64, (x0 + 76, 650), ic_64)

    out_path.parent.mkdir(parents=True, exist_ok=True)
    sheet.save(out_path, format="PNG")
    print(f"Saved QA preview sheet -> {out_path}")


def main() -> None:
    parser = argparse.ArgumentParser(description="Render morph-safe two-layer icons from master artwork.")
    parser.add_argument("--master", type=Path, default=Path("assets/icon-master.jpeg"))
    parser.add_argument("--res-root", type=Path, default=Path("android/app/src/main/res"))
    parser.add_argument("--public-dir", type=Path, default=Path("public"))
    parser.add_argument("--preview-out", type=Path, default=None)
    parser.add_argument("--preview-only", action="store_true")
    args = parser.parse_args()

    if not args.master.exists():
        raise FileNotFoundError(f"Master icon not found: {args.master}")

    master = Image.open(args.master).convert("RGB")
    bg_1536, fg_1536, _ = build_adaptive_layers(master, full_size=1536)
    legacy_sq = build_legacy_squircle(master, size=512)
    legacy_rd = build_legacy_round(master, size=512)
    splash_576 = build_splash_logo(fg_1536, canvas_size=576)

    if args.preview_out is not None:
        write_preview_sheet(bg_1536, fg_1536, splash_576, args.preview_out)

    if args.preview_only:
        return

    res_root = args.res_root

    # 1. Android Adaptive Icon two-layer mipmaps (108dp) + legacy launcher icons (48dp)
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
        legacy_sq.resize((legacy_px, legacy_px), Image.Resampling.LANCZOS).save(d / "ic_launcher.png", optimize=True)
        legacy_rd.resize((legacy_px, legacy_px), Image.Resampling.LANCZOS).save(d / "ic_launcher_round.png", optimize=True)
        bg_1536.resize((adaptive_px, adaptive_px), Image.Resampling.LANCZOS).save(
            d / "ic_launcher_background.png", optimize=True
        )
        fg_1536.resize((adaptive_px, adaptive_px), Image.Resampling.LANCZOS).save(
            d / "ic_launcher_foreground.png", optimize=True
        )

    # 2. Android 12+ Cold Launch Splash Screen emblem
    splash_icon_dir = res_root / "drawable-nodpi"
    splash_icon_dir.mkdir(parents=True, exist_ok=True)
    splash_576.save(splash_icon_dir / "ic_splash_logo.png", optimize=True)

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
                build_legacy_splash(fg_1536, w, h).save(sp_path, optimize=True)

    # 4. Web / PWA favicon
    args.public_dir.mkdir(parents=True, exist_ok=True)
    legacy_sq.save(args.public_dir / "app-icon.png", optimize=True)

    print("Successfully rendered true two-layer morph-safe Android & Web icons.")


if __name__ == "__main__":
    main()
