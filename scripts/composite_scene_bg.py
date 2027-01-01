#!/usr/bin/env python3
# Luna Avatar Studio (c) 2026 Luna-a11y603 | PolyForm Noncommercial 1.0.0 | https://github.com/Luna-a11y603/Luna_avatar_studio
"""Align an edited background to scene_raw.png and composite strictly inside the character silhouette.

  .venv/bin/python scripts/composite_scene_bg.py work/models/<source> <edited_bg.png> [--preview]

Keeps the original background outside the character untouched (no wide outward feather seam) while
filling the area revealed by parallax motion (±25–36 px).
"""
from __future__ import annotations

import argparse
from pathlib import Path
import cv2 as cv
import numpy as np
from PIL import Image, ImageFilter


def align_background(edited: Image.Image, scene_raw: Image.Image, alpha: np.ndarray, max_shift: int = 5) -> tuple[Image.Image, int, int, float]:
    """Shift edited background by integer (dx, dy) to minimize MAD on untouched outer pixels."""
    w, h = scene_raw.size
    if edited.size != (w, h):
        edited = edited.resize((w, h), Image.Resampling.LANCZOS)
    orig_arr = np.asarray(scene_raw.convert("RGB"), dtype=np.float32)
    up_arr = np.asarray(edited.convert("RGB"), dtype=np.float32)

    outer = alpha == 0
    margin = max(max_shift + 2, min(20, min(w, h) // 16))
    eval_mask = outer.copy()
    eval_mask[:margin, :] = False
    eval_mask[-margin:, :] = False
    eval_mask[:, :margin] = False
    eval_mask[:, -margin:] = False
    if not eval_mask.any():
        return edited.convert("RGB"), 0, 0, 0.0

    # Downsample for fast coarse search on large images while evaluating exact integer offsets.
    step = max(1, min(w, h) // 600)
    o_sub = orig_arr[::step, ::step]
    u_sub = up_arr[::step, ::step]
    m_sub = eval_mask[::step, ::step]

    best_mad, best_dx, best_dy = float("inf"), 0, 0
    for dy in range(-max_shift, max_shift + 1):
        for dx in range(-max_shift, max_shift + 1):
            shifted = np.roll(np.roll(up_arr, dy, axis=0), dx, axis=1)
            mad = float(np.abs(shifted[::step, ::step][m_sub] - o_sub[m_sub]).mean())
            if mad < best_mad:
                best_mad, best_dx, best_dy = mad, dx, dy

    if best_dx == 0 and best_dy == 0:
        return edited.convert("RGB"), 0, 0, best_mad

    aligned = edited.convert("RGB").transform(
        (w, h), Image.Transform.AFFINE, (1, 0, -best_dx, 0, 1, -best_dy), Image.Resampling.BICUBIC
    )
    arr = np.asarray(aligned).copy()
    if best_dx > 0:
        arr[:, :best_dx] = arr[:, best_dx : best_dx + 1]
    elif best_dx < 0:
        arr[:, w + best_dx :] = arr[:, w + best_dx - 1 : w + best_dx]
    if best_dy > 0:
        arr[:best_dy, :] = arr[best_dy : best_dy + 1, :]
    elif best_dy < 0:
        arr[h + best_dy :, :] = arr[h + best_dy - 1 : h + best_dy, :]
    return Image.fromarray(arr, mode="RGB"), best_dx, best_dy, best_mad


def composite_inner(
    scene_raw: Image.Image,
    char_rgba: Image.Image,
    edited_bg: Image.Image,
    *,
    dilate: int = 3,
    close: int = 3,
    blur: float = 1.5,
    max_shift: int = 5,
) -> tuple[Image.Image, dict]:
    """Composite edited_bg strictly inside the character alpha mask onto scene_raw."""
    scene_rgb = scene_raw.convert("RGB")
    char = char_rgba.convert("RGBA")
    if char.size != scene_rgb.size:
        raise ValueError(f"original.png {char.size} does not match scene_raw.png {scene_rgb.size}")

    alpha = np.asarray(char)[:, :, 3]
    aligned, dx, dy, mad = align_background(edited_bg, scene_rgb, alpha, max_shift=max_shift)

    mask = (alpha > 16).astype(np.uint8) * 255
    if dilate > 0:
        k = cv.getStructuringElement(cv.MORPH_ELLIPSE, (dilate * 2 + 1, dilate * 2 + 1))
        mask = cv.dilate(mask, k, iterations=1)
    if close > 0:
        k = cv.getStructuringElement(cv.MORPH_ELLIPSE, (close * 2 + 1, close * 2 + 1))
        mask = cv.morphologyEx(mask, cv.MORPH_CLOSE, k)

    mask_im = Image.fromarray(mask, mode="L")
    if blur > 0:
        mask_im = mask_im.filter(ImageFilter.GaussianBlur(blur))

    comp = Image.composite(aligned, scene_rgb, mask_im)
    outer = alpha == 0
    orig_arr = np.asarray(scene_rgb, dtype=np.float32)
    comp_arr = np.asarray(comp, dtype=np.float32)
    unchanged_pct = 100.0
    if outer.any():
        diff = np.abs(comp_arr[outer] - orig_arr[outer]).max(axis=1)
        unchanged_pct = float(100.0 - (diff > 1).mean() * 100.0)
    return comp, {"dx": dx, "dy": dy, "mad": round(mad, 2), "outer_unchanged_pct": round(unchanged_pct, 2)}


def parallax_preview(bg: Image.Image, char_rgba: Image.Image, shift: int = 25) -> Image.Image:
    """Create a 3-panel (-shift, 0, +shift) horizontal parallax preview for visual seam inspection."""
    w, h = bg.size
    scale = min(1.0, 960 / max(w, h))
    pw, ph = max(1, round(w * scale)), max(1, round(h * scale))
    strip = Image.new("RGB", (pw * 3, ph))
    bg_rgba = bg.convert("RGBA")
    fg = char_rgba.convert("RGBA")
    for idx, sx in enumerate((-shift, 0, shift)):
        canvas = Image.new("RGBA", (w, h), (0, 0, 0, 255))
        canvas.paste(bg_rgba, (sx, 0))
        canvas.alpha_composite(fg)
        strip.paste(canvas.convert("RGB").resize((pw, ph), Image.Resampling.LANCZOS), (idx * pw, 0))
    return strip


def main() -> None:
    parser = argparse.ArgumentParser(description="Inner-only scene background compositor for Luna Avatar Studio.")
    parser.add_argument("folder", type=Path, help="Model source folder containing scene_raw.png and original.png")
    parser.add_argument("edited_bg", type=Path, help="Character-removed background image")
    parser.add_argument("--out", type=Path, default=None, help="Output path (default: <folder>/bg.png)")
    parser.add_argument("--dilate", type=int, default=3, help="Mask dilation in px inside silhouette edge (default: 3)")
    parser.add_argument("--close", type=int, default=3, help="Morphological close radius for thin crevices (default: 3)")
    parser.add_argument("--blur", type=float, default=1.5, help="Gaussian blur radius on mask edge (default: 1.5)")
    parser.add_argument("--max-shift", type=int, default=5, help="Max alignment search offset in px (default: 5)")
    parser.add_argument("--preview", action="store_true", help="Also write <folder>/bg_parallax_preview.png")
    parser.add_argument("--shift", type=int, default=25, help="Parallax preview shift in px (default: 25)")
    args = parser.parse_args()

    scene_path = args.folder / "scene_raw.png"
    char_path = args.folder / "original.png"
    out_path = args.out or (args.folder / "bg.png")

    with Image.open(scene_path) as scene_raw, Image.open(char_path) as char_rgba, Image.open(args.edited_bg) as edited:
        comp, stats = composite_inner(
            scene_raw, char_rgba, edited,
            dilate=args.dilate, close=args.close, blur=args.blur, max_shift=args.max_shift,
        )
        comp.save(out_path)
        print(
            f"Saved {out_path} (align dx={stats['dx']}px dy={stats['dy']}px, "
            f"outer MAD={stats['mad']}, outer unchanged={stats['outer_unchanged_pct']}%)"
        )
        if args.preview:
            preview_path = args.folder / "bg_parallax_preview.png"
            parallax_preview(comp, char_rgba, shift=args.shift).save(preview_path)
            print(f"Saved {preview_path}")


if __name__ == "__main__":
    main()
