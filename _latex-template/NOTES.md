# PDF template notes (book class + tagging, December 2026)

Working notes from moving the PDF build off KOMA-Script `scrbook` onto the
standard `book` class with tagging on, and restyling it against the original
Word-built manual (`https://snap.berkeley.edu/snap/help/SnapManual.pdf`,
version 8.0, 168 pages). Written as a handoff, mainly for whoever picks up
image sizing.

## State of the build

- `template.tex` uses `\DocumentMetadata{tagging=on, pdfstandard=ua-2, ...}`
  followed by `\documentclass[11pt,oneside,letterpaper]{book}`.
- A full `myst build --pdf` produces three PDFs, all `Tagged: yes`, PDF 2.0.
  The main manual is 192 pages with 0 LaTeX errors.
- Verified locally with TinyTeX 2026 plus a few packages copied from TeX
  Live 2023 (including Source Serif). It has not been run on CI's full
  TeX Live 2026.

## What was matched to the reference PDF

| Aspect | Reference | Template now |
| --- | --- | --- |
| Margins | 0.5in top and sides, text ends ~0.7in from bottom, no running head | same (`geometry`: `top=0.5in`, `bottom=50pt`, `footskip=26pt`) |
| Body text | 11pt on a ~15.8pt line | `\linespread{1.16}` (was 1.07, ~14.5pt) |
| Paragraphs | 0.1in indent, ~10pt between most paragraphs | `\parindent=0.1in`, `\parskip=9pt plus 2pt minus 1pt` |
| Footnotes | ~9pt, mark at the margin, text flush left | class `\footnotesize`, custom `\@makefntext` |
| Inline block images | ~18pt tall, centred on the line | `image-inline` = 1.15 x `\baselineskip`, 25% below the baseline |
| Heading sizes | chapter and section ~14pt bold, subsection 11pt bold | chapter `\Large`, section `\large`, subsection `\normalsize` |

Deliberately left different: the thin rule under headings, "1.1" numbering
(the reference uses "I." / "A."), chapters starting on a new page, justified
text (the reference is ragged-right), the two-column contents, and fonts.

## Image sizing: how it works now

All sizing goes through `_support/plugins/latex-shims.mjs` (which sets
`node.width`) and the `\includegraphics` override in `template.tex`.

- **Block images outside a grid.** An inch width in the Markdown
  (`width="2.25in"`) is converted to a share of the 7.5in text width. No
  width means the 30% default (`BLOCK_DEFAULT_WIDTH`).
- **Images inside `:::{grid}`.** These used to be forced to 100% of the
  cell. They now keep the Markdown width, converted against the cell width
  (`inches / (7.5 * colWidth)`) and capped at 100%. Grid images with no
  width still fill the cell.
- **Inline images.** Sized by class, not by width, as a multiple of
  `\baselineskip` (~15.8pt):

  | Class | Multiplier | Height |
  | --- | --- | --- |
  | `image-inline` | 1.15 | ~18pt |
  | `image-1-5x` | 1.3 | ~20.5pt |
  | `image-2x` | 1.55 | ~24.5pt |
  | `image-inline-tall` | 1.85 | ~29pt |
  | `image-3x` | 1.9 | ~30pt |
  | `image-4x` | 2.3 | ~36pt |

  The multipliers were scaled down by about 0.77 when the line spacing went
  up, so absolute heights dropped from ~22pt to ~18pt for the default class.
  Inside footnotes `\baselineskip` is smaller, so inline images shrink with
  it (the reference keeps them at body size there).

## Image sizing: known problems

- **Some Markdown widths are wrong.** Of the 474 inch widths in the chapter
  files, 126 are wider than 3.75in (half the text width). I did not count
  how many of those are inside grids, but any that are hit the 100% cap
  and render at the full cell width (266pt in a two-column grid). Example: `image12.png` and `image13.png` in
  `01-blocks-scripts-and-sprites.md` are each `width="5.70in"`; the
  reference shows them at about 195pt and 158pt. The 5.70in looks like the
  width of the whole side-by-side group in Word, not of one image.
- **No pixel-density rule fixes this.** The reference places images at
  anything from 72 to 370 ppi (e.g. `image7.png`, 162px wide, is 162pt;
  a 398px image is 195pt), so natural size at a fixed ppi does not
  reproduce it. The widths need correcting per image.
- **Some widths are far too small.** For example the image under 4.3
  "Functional and Imperative List Programming" renders tiny.
- **How to get target sizes from the reference:**
  `pdfimages -list SnapManual.pdf` gives pixel size and placed ppi per
  image; placed width in points is `pixels / ppi * 72`. The same command on
  our PDF gives the size we render at, so the two lists can be compared
  image by image.
- **Alt text.** 662 images in the main manual have no alt text; tagpdf
  warns on each one and the PDF will not pass a strict PDF/UA check until
  they do. The sentinel-width `\includegraphics` override is where an `alt`
  key would have to be passed through.

## Other things worth knowing

- **Headings** are styled with `\EditInstance{heading}{...}`. `titlesec` is
  not usable: under tagging its `\titleformat` / `\titlespacing` are
  ignored. The first paragraph after a heading adds `\parskip`, which is
  why the `after-vspace` values are small or negative.
- **Grid cells** are a `snapgriditem` environment, not a macro, so cells
  can hold verbatim content such as inline code. The old macro form raised
  LaTeX errors and unbalanced the tagging.
- **Contents.** `\l@chapter` and `\l@section` are wrapped (not replaced) to
  get bold sans chapter lines without the duplicate number, and to stop a
  chapter line being stranded at the bottom of a column.
- **Bookmarks.** Chapter bookmarks are un-numbered through an
  `addcontentsline` hook, because chapter titles already start with "1.".
- **Blocks-reference PDFs** log `There's no line here to end` on every
  block page: the generated TeX has a `\newline` after a blank line. They
  still build and are tagged.
- **Missing glyph.** "C‑shaped" is written with a non-breaking hyphen
  (U+2011) that Source Serif lacks, so it prints a missing-glyph box.
- **Math** renders with slightly different glyphs because MathML tagging
  is on.

## Rebuilding quickly

`myst build --pdf` takes about ten minutes for all three PDFs. To iterate on
preamble changes alone, run MyST once, edit the preamble of the generated
`output/snap-manual_pdf_tex/snap-manual.tex` directly, and re-run
`latexmk -lualatex` there; then copy what worked back into `template.tex`.
Changes to `latex-shims.mjs` need MyST to regenerate the TeX.
