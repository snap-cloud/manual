# Image sizing

The goal: the text inside a Snap<em>!</em> block should look the same size
everywhere in the manual — about **12px** on the web and **10px**
(7.5pt, the size the original printed manual used) in the PDFs — no
matter how the screenshot was captured. On the web it should not drop
below 10px.

Snap<em>!</em> draws block labels in a 10px font at 100% zoom, but our
images were captured at everything from 1x (the original Word manual) to
5x (script pics from a zoomed, Retina editor). So an image's pixel size
says nothing about how big it should be shown. Instead we record each
image's capture **zoom** and compute the display width from it:

```
web width (CSS px) = image width in pixels × 1.2 ÷ zoom
PDF width          = image width in pixels × 1.0 ÷ zoom    (96px = 1in)
```

The PDF text block is 7.5in = 720px wide; the web column is about 665px.

Not every picture is meant to be that size. The original manual set
some scripts larger (the opening illustrations, enlarged details) and
some smaller (long scripts, asides). Those carry a `scale` in the
markdown — see below — which was derived from the picture sizes in
`_support/conversion/SnapManual.docx`.

## The moving parts

| File | Role |
| ---- | ---- |
| `_support/scripts/measure-images.py` | Estimates the zoom of every image from the height of the white label text and writes the manifest. |
| `_support/image-sizes.json` | The manifest: pixel size, zoom, and confidence for every image. Generated; commit it, don't edit it. |
| `_support/image-zoom-overrides.yml` | Hand corrections to the zoom. Edit this one. |
| `_support/plugins/image-sizing.mjs` | MyST plugin that turns all of the above into a `width` on each image at build time. |
| `_support/plugins/latex-shims.mjs`, `_latex-template/template.tex` | Carry that width into the PDFs. |
| `_support/styles/snap-manual.scss` | `.image-sized` rules for the web. |

## Adding or replacing an image

1. Add the image and reference it with **no size**:

   ```md
   {img alt="A script that draws a square"}`images/01-blocks-scripts-and-sprites/square.png`
   Use the {inline alt="move 10 steps"}`images/01-blocks-scripts-and-sprites/move.png` block.
   ```

2. Refresh the manifest (needs `pip install pillow numpy scipy`):

   ```sh
   python3 _support/scripts/measure-images.py --report
   ```

3. Look at the page. If the block text is not ~12px, fix it with one of
   the tools below.

`--report` lists the images that most likely need a human: ones too wide
to keep their text at 10px, low-confidence estimates, and images with no
block text at all. `--check` exits non-zero when the manifest is stale.

## What wins

For each image, the first of these that applies:

1. **`width="..."` on the role** — `in`, `px`, `pt`, `cm`, `mm` (same
   physical size on the web and in print) or `%` of the column. Use it
   for things that aren't blocks: photos, diagrams, dialog screenshots.
2. **A legacy class** (`image-1-5x`, `image-2x`, `image-3x`,
   `image-4x`): the old percentage-of-column behaviour. Don't use these
   in new content.
3. **A zoom in `image-zoom-overrides.yml`.**
4. **The measured zoom** in `image-sizes.json`.
5. Otherwise: block images are shown at their natural pixel size;
   inline images are scaled to the height of the line they sit in
   (right for icons and toolbar buttons).

Whatever happens, an image never grows past the column (or grid cell)
it is in. Very wide images therefore end up with text below 12px — the
report tells you which; crop, re-capture, or split those.

## Adjusting an image

**The zoom is wrong** (the text renders too big or small everywhere the
image is used). Pin it in `_support/image-zoom-overrides.yml`:

```yaml
images/10-continuations/image884.png: 1.2    # captured at 120%
blocks/images/block_*.png: 3                 # globs work
images/05-typed-inputs/photo.png: none       # not a block picture; don't auto-size
```

To work out a zoom by hand: open the image at 100% and measure the
height of a lowercase letter such as `o` or `e` in a block label, then
divide by 5.9 (or a capital / `l` / `d`, divided by 7.5). A larger zoom
makes the image display smaller.

**The size is right in general but this spot wants something
different** (a deliberately small aside, an enlarged detail). Use
`scale` in the markdown; it multiplies the computed width (never an
authored `width`, which is always taken as written), on the web
and in the PDFs alike:

```md
{img alt="..." scale="0.8"}`images/.../image12.png`
```

`scale="0.85"` is the practical floor: it gives 10px text on the web.
The scales already in the chapters reproduce the relative sizes of the
original manual (anything within 10% of its normal size was left
alone; modest enlargements were dropped and large ones reduced to
1.15, because the web already shows blocks larger than print did). They are a starting point, not sacred — change or delete them
where the page reads better.

An explicit `width` is taken literally and is the same physical size on
the web and in the PDFs; only computed widths get the 12px / 10px split.

**It isn't a picture of blocks at all.** Give it an explicit `width`.

## What still needs attention

[image-issues.md](image-issues.md) lists every image that is soft on the
web (shown larger than its own pixels), too wide for the column,
deliberately scaled down, or sized from a shaky zoom estimate, with the
file and line where it is used. It is generated; after fixing or
re-capturing images, refresh it with

```sh
python3 _support/scripts/measure-images.py --issues
```

The lasting fix for soft pictures is to remake them from Snap<em>!</em>
at 3x with the script embedded: see [snap-pics.md](snap-pics.md).

## Inline blocks and the text baseline

For images with a single line of label text the measuring script also
records where that text's baseline is (`baseline`, in image pixels from
the bottom edge). On the web an inline block is then lowered by exactly
that much (an `image-drop-N` class, N in half pixels), so the words in
the block sit on the same baseline as the sentence around it. Inline
images without a measured baseline (icons, multi-line scripts) stay
centred on the line.

In the PDFs inline blocks follow the template's convention instead: a
quarter of the image hangs below the baseline (see
`_latex-template/template.tex`).

## Things to know

- `python3 _support/scripts/measure-images.py --check` fails when the
  manifest is stale (an image was added, removed, or replaced — entries
  carry a content hash, so a same-size replacement counts) or when a
  role points at an image file that does not exist. Run it before
  committing image changes.
- A percentage `width` is relative to the image's container (the grid
  cell inside a `{grid}`) and is left alone by the sizing plugin.
- Many images still carry a `width="N.NNin"` from the Word import. Those
  were kept only where no block text could be measured; where it could,
  the measured zoom replaced them.
- The estimate needs a few white-on-colour label glyphs. Images with
  one short word, gray "other" blocks, menus, and heavily anti-aliased
  screenshots come out low-confidence or unmeasured.
- Inside a `{grid}` an image is limited to its column. Three or four
  columns leave ~210px / ~155px each on the web, which is often not
  enough for 12px text; use fewer columns.
- 1x captures (most of the pictures from the Word manual) are enlarged
  by 20% on the web to reach 12px, so they are slightly soft there.
  Re-capturing at 2x or more is the only real cure.
- The reference-page block pictures (`blocks/images/block_*.png`) are
  all 3x exports and are pinned as a group.
- Widths come from the manifest, not from the file on disk, so
  downscaling the images for the PDF build
  (`_support/scripts/shrink-images.sh`) does not change how big they
  print. Do not re-run `measure-images.py` on shrunken copies.
