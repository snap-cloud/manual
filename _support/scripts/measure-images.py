#!/usr/bin/env python3
"""Measure the block-label text size of every image in the manual.

Snap! draws block labels in a 10px font at 100% zoom, but the images in
this repo were captured at wildly different zoom levels (1x docx
exports, 1.5x and 2x screenshots, 3x script pics, ...). Showing them all
at their natural pixel size -- or at one fixed width -- makes the text
inside the blocks jump between unreadably small and comically large.

This script estimates, for every raster image, the *zoom* it was
captured at (label font size in image pixels / 10) and writes the result
to ``_support/image-sizes.json``. The ``image-sizing`` MyST plugin
(``_support/plugins/image-sizing.mjs``) reads that file at build time and
gives each image a default width so its block text renders at ~12px on
the HTML site and ~10px in the PDFs.

Usage::

    pip install pillow numpy scipy
    python3 _support/scripts/measure-images.py            # refresh the manifest
    python3 _support/scripts/measure-images.py --report   # ...and list images to review
    python3 _support/scripts/measure-images.py --issues   # ...and rewrite docs/image-issues.md
    python3 _support/scripts/measure-images.py --check    # exit 1 if the manifest is stale

Re-run it whenever images are added or replaced. Existing entries are
only rewritten when the image file itself changed (each entry records a
short content hash) or ``--force`` is
given, so the committed manifest stays stable across machines.

How the estimate works
----------------------
Block labels are white glyphs on a saturated block colour. We

1. find connected white components that are surrounded by block colour,
2. measure each one's anti-aliasing-aware ("soft") height, and
3. look for the pair of height clusters that every line of label text
   produces: the x-height (a, e, n, o, ...) and the ascender/cap height
   (l, d, k, T, ...), which sit at a fixed ratio to each other.

At 100% zoom those two heights are 5.88px and 7.5px. Images where no
such pair is found (photos, icons, menus, very short labels) get no
``zoom`` and keep their natural / explicitly authored size; fix those up
by hand in ``_support/image-zoom-overrides.yml`` or with a ``width`` in
the markdown. See ``docs/images.md``.
"""

from __future__ import annotations

import argparse
import fnmatch
import hashlib
import json
import re
import sys
from pathlib import Path

REPO = Path(__file__).resolve().parents[2]
MANIFEST = REPO / "_support" / "image-sizes.json"
OVERRIDES = REPO / "_support" / "image-zoom-overrides.yml"
ISSUES = REPO / "docs" / "image-issues.md"
IMAGE_DIRS = ("images", "blocks", "appendix")
RASTER_EXTS = {".png", ".jpg", ".jpeg", ".gif"}

# Soft heights (px) of label glyphs at 100% zoom (10px label font),
# calibrated against 1x script pics from the original manual.
XHEIGHT_AT_1X = 5.88
ASCENDER_AT_1X = 7.5
# Ascender-height / x-height ratios accepted as "the same line of text".
PAIR_RATIO = (1.19, 1.42)

# Estimates outside this range are discarded.
MIN_ZOOM, MAX_ZOOM = 0.9, 8.0

# Keep in sync with _support/plugins/image-sizing.mjs.
TARGET_TEXT_PX = 12   # web
PRINT_TEXT_PX = 10    # PDF
MIN_TEXT_PX = 10
LABEL_FONT_PX = 10
WEB_COLUMN_PX = 665   # width of the article column in the book theme
PDF_COLUMN_PX = 720   # 7.5in text block at 96 CSS px per inch


def _load(path: Path):
    import numpy as np
    from PIL import Image

    with Image.open(path) as im:
        im.seek(0)
        rgba = np.asarray(im.convert("RGBA")).astype(np.float32)
    return rgba[..., :3], rgba[..., 3] / 255.0


def _glyphs(rgb, alpha, allow_gray: bool):
    """Soft heights and aspect ratios of white glyphs sitting on block colour."""
    import numpy as np
    from scipy import ndimage as ndi

    height, width = alpha.shape
    lo = rgb.min(axis=2)
    hi = rgb.max(axis=2)
    opaque = alpha > 0.5
    white = (lo >= 175) & opaque
    if allow_gray:
        # "Other"-category blocks are neutral gray: accept any opaque,
        # non-white, non-black surround (black would let the counters
        # of dark menu text through).
        body = opaque & (lo < 165) & (hi > 70)
    else:
        body = opaque & ((hi - lo) > 60) & (lo < 175)
    labels, count = ndi.label(white, structure=np.ones((3, 3)))
    if count == 0:
        return []
    whiteness = np.clip((lo - 90) / 165.0, 0, 1) * opaque
    found = []
    for index, (ys, xs) in enumerate(ndi.find_objects(labels), 1):
        h = ys.stop - ys.start
        w = xs.stop - xs.start
        if h < 3 or h > 240 or w > 3.2 * h + 4:
            continue
        component = labels[ys, xs] == index
        area = int(component.sum())
        if area < 3:
            continue
        # Solid rectangles that aren't thin strokes are empty input
        # slots, not letters.
        if area > 0.9 * h * w and w > 0.35 * h:
            continue
        y0, y1 = max(ys.start - 2, 0), min(ys.stop + 2, height)
        x0, x1 = max(xs.start - 2, 0), min(xs.stop + 2, width)
        ring = np.ones((y1 - y0, x1 - x0), bool)
        ring[ys.start - y0:ys.stop - y0, xs.start - x0:xs.stop - x0] = False
        if not ring.any() or body[y0:y1, x0:x1][ring].mean() < 0.75:
            continue
        # Soft height: per-row peak whiteness, so a half-covered
        # anti-aliased edge row counts as half a pixel.
        r0, r1 = max(ys.start - 1, 0), min(ys.stop + 1, height)
        rows = whiteness[r0:r1, xs][:, component.any(axis=0)]
        found.append((float(rows.max(axis=1).sum()), w / h, ys.start, ys.stop))
    return found


def _estimate_from(glyphs):
    """Return (zoom, confidence, support) or None."""
    import numpy as np

    if len(glyphs) < 3:
        return None
    heights = np.array([g[0] for g in glyphs])
    aspects = np.array([g[1] for g in glyphs])

    def near(value):
        tol = max(0.08 * value, 0.6)
        return np.abs(heights - value) <= tol

    best = None
    for candidate in np.unique(np.round(heights, 1)):
        x_mask = near(candidate)
        a_mask = (heights >= PAIR_RATIO[0] * candidate) & (heights <= PAIR_RATIO[1] * candidate) & ~x_mask
        if not x_mask.any() or not a_mask.any():
            continue
        score = int(x_mask.sum() + a_mask.sum())
        if score < 3:
            continue
        if best is None or score > best[0]:
            best = (score, x_mask, a_mask)
    if best is not None:
        score, x_mask, a_mask = best
        x_height = float(np.median(heights[x_mask]))
        a_sel = heights[a_mask]
        # Tighten the ascender cluster around its own median.
        a_height = float(np.median(a_sel))
        font_x = x_height / XHEIGHT_AT_1X
        font_a = a_height / ASCENDER_AT_1X
        zoom = (font_x * x_mask.sum() + font_a * a_mask.sum()) / score
        agree = abs(font_x - font_a) / zoom < 0.12
        confident = agree and score >= 6 and score >= 0.4 * len(glyphs)
        return zoom, ("ok" if confident else "low"), score
    # No x-height/ascender pair: a single cluster of same-height glyphs
    # ("run", "if", "move"). Narrow glyphs are probably ascenders.
    candidate = float(np.median(heights))
    mask = near(candidate)
    if mask.sum() < 3:
        return None
    tall = float(np.median(aspects[mask])) < 0.6
    base = ASCENDER_AT_1X if tall else XHEIGHT_AT_1X
    return float(np.median(heights[mask])) / base, "low", int(mask.sum())


def _baseline(glyphs, zoom: float, height: int):
    """Pixels from the bottom edge up to the label baseline, or None.

    Only for images with a single line of label text: an inline block can
    then sit on the baseline of the sentence around it. Letters with
    descenders are the minority, so the commonest glyph bottom is the
    baseline.
    """
    from collections import Counter

    label = LABEL_FONT_PX * zoom
    glyphs = [g for g in glyphs if 0.4 * label <= g[0] <= 1.1 * label]
    if len(glyphs) < 3:
        return None
    if max(g[3] for g in glyphs) - min(g[2] for g in glyphs) > 1.5 * label:
        return None  # more than one line of text
    bottom, votes = Counter(g[3] for g in glyphs).most_common(1)[0]
    if votes < 2:
        return None
    return height - bottom


def measure(path: Path) -> dict:
    rgb, alpha = _load(path)
    entry = {"width": int(alpha.shape[1]), "height": int(alpha.shape[0])}
    glyphs = _glyphs(rgb, alpha, allow_gray=False)
    result = _estimate_from(glyphs)
    if result is None or result[1] != "ok":
        gray_glyphs = _glyphs(rgb, alpha, allow_gray=True)
        gray = _estimate_from(gray_glyphs)
        if gray is not None and (result is None or gray[2] > 2 * result[2]):
            result = (gray[0], "low", gray[2])
            glyphs = gray_glyphs
    # Nothing in the manual was captured below 100% zoom, and estimates
    # down there come from blurry or non-block artwork: don't trust them.
    if result is not None and not (MIN_ZOOM <= result[0] <= MAX_ZOOM):
        result = None
    # Pictures made by snap-pics.mjs say what zoom they were made at.
    declared = re.search(rb"tEXtSnapZoom\x00([0-9.]+)", path.read_bytes())
    if declared:
        result = (float(declared.group(1)), "ok", result[2] if result is not None else 0)
    if result is not None:
        zoom, confidence, support = result
        entry.update(zoom=round(zoom, 2), confidence=confidence, glyphs=support)
        baseline = _baseline(glyphs, zoom, entry["height"])
        if baseline is not None:
            entry["baseline"] = int(baseline)
    return entry


def image_files() -> list[Path]:
    files = []
    for directory in IMAGE_DIRS:
        for path in (REPO / directory).rglob("*"):
            if path.suffix.lower() in RASTER_EXTS and path.is_file():
                files.append(path)
    return sorted(files)


def _dimensions(path: Path) -> tuple[int, int]:
    from PIL import Image

    with Image.open(path) as im:
        return im.size


def load_overrides() -> dict:
    if not OVERRIDES.exists():
        return {}
    overrides = {}
    for line in OVERRIDES.read_text(encoding="utf-8").splitlines():
        line = line.split("#", 1)[0].strip()
        if not line or ":" not in line:
            continue
        key, value = line.rsplit(":", 1)
        key, value = key.strip().strip("'\""), value.strip()
        try:
            overrides[key] = max(float(value), 0.0)
        except ValueError:
            # `none` (like 0): the image has no meaningful zoom and must
            # not be auto-sized. Same rule as image-sizing.mjs.
            overrides[key] = 0.0
    return overrides


def effective_zoom(overrides: dict, manifest: dict, key: str) -> tuple[float | None, bool]:
    """(zoom the site will use, whether an override decided it)."""
    if key in overrides:
        return overrides[key] or None, True
    for pattern, value in overrides.items():
        if "*" in pattern and fnmatch.fnmatch(key, pattern):
            return value or None, True
    return manifest[key].get("zoom"), False


def build(force: bool) -> tuple[dict, list[str]]:
    old = json.loads(MANIFEST.read_text(encoding="utf-8")) if MANIFEST.exists() else {}
    new, changed = {}, []
    for path in image_files():
        key = path.relative_to(REPO).as_posix()
        previous = old.get(key)
        digest = hashlib.sha1(path.read_bytes()).hexdigest()[:12]
        if previous and not force:
            # Same bytes: keep the entry. Entries written before hashes
            # were recorded are adopted if the pixel size still matches.
            known = previous.get("hash")
            if known == digest or (known is None and (previous["width"], previous["height"]) == _dimensions(path)):
                new[key] = {**previous, "hash": digest}
                if known is None:
                    changed.append(key)
                continue
        new[key] = {**measure(path), "hash": digest}
        if new[key] != previous:
            changed.append(key)
    changed += [key for key in old if key not in new]
    return new, changed


def report(manifest: dict) -> None:
    overrides = load_overrides()
    unmeasured, low, tight = [], [], []
    for key, entry in manifest.items():
        zoom, overridden = effective_zoom(overrides, manifest, key)
        if overridden:
            pass
        elif zoom is None:
            unmeasured.append(key)
            continue
        elif entry.get("confidence") != "ok":
            low.append(f"{key} (zoom {zoom})")
        if not zoom:
            continue
        ideal = entry["width"] * TARGET_TEXT_PX / (LABEL_FONT_PX * zoom)
        text_web = TARGET_TEXT_PX * min(1, WEB_COLUMN_PX / ideal)
        ideal_pdf = ideal * PRINT_TEXT_PX / TARGET_TEXT_PX
        text_pdf = PRINT_TEXT_PX * min(1, PDF_COLUMN_PX / ideal_pdf)
        if text_web < MIN_TEXT_PX or text_pdf < PRINT_TEXT_PX - 0.05:
            tight.append(f"{key}: text {text_web:.1f}px web / {text_pdf:.1f}px PDF at full column width")
    sections = (
        (f"Too wide to keep text >= {MIN_TEXT_PX}px (crop, re-capture, or split)", tight),
        ("Low-confidence zoom estimates (check, then pin in image-zoom-overrides.yml)", low),
        ("No block text found (natural size / authored width is used)", unmeasured),
    )
    for title, rows in sections:
        print(f"\n## {title}: {len(rows)}")
        for row in rows:
            print(f"  {row}")


# Options may hold quoted values with backticks or braces in them
# (alt="the `length of` reporter").
ROLE_REF = re.compile(r"\{(img|inline)((?:[^}\"]|\"[^\"]*\")*)\}`([^`]+)`")
COMMENT = re.compile(r"<!--.*?-->")  # commented-out roles are not rendered
SKIP_DIRS = {"node_modules", "_build", "output", "_support", "docs", "_latex-template", ".git"}


def references(manifest: dict):
    """Yield (image key, markdown file, line number, scale) for {img}/{inline} roles."""
    for md in sorted(REPO.rglob("*.md")):
        rel = md.relative_to(REPO)
        if SKIP_DIRS & set(rel.parts):
            continue
        for number, line in enumerate(md.read_text(encoding="utf-8").splitlines(), 1):
            for match in ROLE_REF.finditer(COMMENT.sub("", line)):
                options, url = match.group(2), match.group(3).strip()
                if re.search(r'width="', options):
                    continue  # authored width: not sized from the zoom
                base = REPO if url.startswith("/") else md.parent
                target = (base / url.lstrip("/")).resolve()
                try:
                    key = target.relative_to(REPO).as_posix()
                except ValueError:
                    continue
                key = next((k for k in (key, *(key + e for e in RASTER_EXTS)) if k in manifest), None)
                if key is None:
                    continue
                scale = re.search(r'scale="([0-9.]+)"', options)
                yield key, rel.as_posix(), number, float(scale.group(1)) if scale else 1.0


def missing_references(manifest: dict) -> list[str]:
    """{img}/{inline} roles pointing at a raster file that is not there."""
    missing = []
    for md in sorted(REPO.rglob("*.md")):
        rel = md.relative_to(REPO)
        if SKIP_DIRS & set(rel.parts):
            continue
        for number, line in enumerate(md.read_text(encoding="utf-8").splitlines(), 1):
            for match in ROLE_REF.finditer(COMMENT.sub("", line)):
                url = match.group(3).strip()
                if re.match(r"[a-z][a-z0-9+.-]*:", url):
                    continue
                target = ((REPO if url.startswith("/") else md.parent) / url.lstrip("/")).resolve()
                if target.exists() or any(target.with_name(target.name + ext).exists() for ext in (*RASTER_EXTS, ".svg")):
                    continue
                missing.append(f"{rel.as_posix()}:{number}: {url}")
    return missing


def write_issues(manifest: dict) -> None:
    """Regenerate docs/image-issues.md: the images worth re-capturing."""
    overrides = load_overrides()

    soft, wide, small, low = {}, {}, {}, {}
    for key, md, line, scale in references(manifest):
        entry = manifest[key]
        zoom, overridden = effective_zoom(overrides, manifest, key)
        if not zoom:
            continue
        where = f"`{md}:{line}`"
        enlarge = TARGET_TEXT_PX * scale / (LABEL_FONT_PX * zoom)
        ideal = entry["width"] * enlarge
        if enlarge > 1.05:
            soft.setdefault(md, []).append(
                f"| `{key}` | {entry['width']}×{entry['height']} | {zoom:g}x | {enlarge * 100:.0f}% | {where} |")
        if TARGET_TEXT_PX * scale * min(1, WEB_COLUMN_PX / ideal) < MIN_TEXT_PX - 0.05 and ideal > WEB_COLUMN_PX:
            wide.setdefault(md, []).append(
                f"| `{key}` | {entry['width']}×{entry['height']} | {zoom:g}x | {ideal:.0f}px | "
                f"{TARGET_TEXT_PX * scale * WEB_COLUMN_PX / ideal:.1f}px | {where} |")
        if scale < 1:
            small.setdefault(md, []).append(
                f"| `{key}` | {scale:g} | {TARGET_TEXT_PX * scale:.1f}px | {PRINT_TEXT_PX * scale:.1f}px | {where} |")
        if entry.get("confidence") != "ok" and not overridden:
            low.setdefault(md, []).append(f"| `{key}` | {zoom:g}x | {entry.get('glyphs', 0)} | {where} |")

    def section(title, intro, header, groups):
        total = sum(len(rows) for rows in groups.values())
        out = [f"## {title} ({total})", "", intro, ""]
        for md in sorted(groups):
            out += [f"### {md}", "", header, "|" + " --- |" * header.count("|", 1)] + groups[md] + [""]
        return out

    lines = [
        "# Images to review or re-capture",
        "",
        "<!-- Generated by `python3 _support/scripts/measure-images.py --issues`. Do not edit;",
        "     fix the image, the override, or the markdown, then regenerate. -->",
        "",
        "One row per place an image is used. How the sizes are worked out is in",
        "[images.md](images.md).",
        "",
    ]
    lines += section(
        "Soft on the web",
        f"Shown larger than their own pixels to reach {TARGET_TEXT_PX}px block text, so they are "
        "slightly blurry. Re-capture at 2x or more (script pic at 200% zoom or on a Retina display).",
        "| Image | Pixels | Zoom | Shown at | Used in |", soft)
    lines += section(
        "Too wide for the web column",
        f"At {TARGET_TEXT_PX}px text these are wider than the {WEB_COLUMN_PX}px column, so they shrink "
        f"and the text falls below {MIN_TEXT_PX}px. Crop, split, or re-capture with shorter lines.",
        "| Image | Pixels | Zoom | Wants | Text on the web | Used in |", wide)
    lines += section(
        "Deliberately smaller than normal",
        f"`scale` below 1, mostly carried over from the original manual. These print under "
        f"{PRINT_TEXT_PX}px in the PDFs. Remove the `scale` where the smaller size is not wanted.",
        "| Image | Scale | Text on the web | Text in the PDF | Used in |", small)
    lines += section(
        "Zoom is a guess",
        "Too little label text to measure reliably. Check the page; if the size is wrong, pin the "
        "zoom in `_support/image-zoom-overrides.yml`.",
        "| Image | Estimated zoom | Glyphs | Used in |", low)
    ISSUES.write_text("\n".join(lines).rstrip() + "\n", encoding="utf-8")
    print(f"Wrote {ISSUES.relative_to(REPO)}: {sum(map(len, soft.values()))} soft, "
          f"{sum(map(len, wide.values()))} too wide, {sum(map(len, small.values()))} scaled down, "
          f"{sum(map(len, low.values()))} low-confidence.", file=sys.stderr)


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__.split("\n\n")[0])
    parser.add_argument("--force", action="store_true", help="re-measure every image")
    parser.add_argument("--check", action="store_true", help="fail if the manifest is out of date")
    parser.add_argument("--report", action="store_true", help="list images that need a manual look")
    parser.add_argument("--issues", action="store_true", help="regenerate docs/image-issues.md")
    args = parser.parse_args()

    manifest, changed = build(args.force)
    if args.check:
        if changed:
            sys.exit("image-sizes.json is stale; run _support/scripts/measure-images.py\n  " + "\n  ".join(changed))
        missing = missing_references(manifest)
        if missing:
            sys.exit("Markdown references images that do not exist:\n  " + "\n  ".join(missing))
        print("image-sizes.json is up to date.")
    else:
        body = ",\n".join(
            f"  {json.dumps(key)}: {json.dumps(value, separators=(', ', ': '))}"
            for key, value in sorted(manifest.items())
        )
        MANIFEST.write_text("{\n" + body + "\n}\n", encoding="utf-8")
        print(f"Wrote {MANIFEST.relative_to(REPO)}: {len(manifest)} images, {len(changed)} changed.", file=sys.stderr)
    if args.report:
        report(manifest)
    if args.issues:
        write_issues(manifest)


if __name__ == "__main__":
    main()
