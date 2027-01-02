# Snap! Manual LaTeX Template

This directory is a locally vendored copy of MyST's [`plain_latex_book`][upstream]
template (the "common book" template), with adaptations for the Snap! Reference
Manual.

The template is referenced from the project's [`myst.yml`](../myst.yml) via the
`tex+pdf` export:

```yaml
exports:
  - format: tex+pdf
    template: ./_latex-template/
    output: output/snap-manual.pdf
```

The full PDF build process is documented in [`../docs/latex.md`](../docs/latex.md).

## Why a local copy?

Keeping a local copy lets us iterate on the LaTeX output (page geometry,
indexing, fonts, brand colors, etc.) without having to fork or pin a remote
template. It also means the `myst build --pdf` workflow runs from a known set
of files rather than fetching a template from `api.mystmd.org` at build time.

## Snap!-specific adaptations

The following changes have been made on top of the upstream `plain_latex_book`
template:

- The standard `book` class at 11pt, oneside, with `\DocumentMetadata`
  ahead of it so the PDF is tagged (PDF 2.0, PDF/UA-2) for screen
  readers. The manual used to use KOMA-Script's `scrbook`, which no
  longer loads together with `\DocumentMetadata`; the bits of its look
  the manual relied on (bold sans-serif chapter lines in the contents,
  the cover counting as page i) are recreated in `template.tex`.
- Page layout and text spacing follow the original Word-built manual
  (`SnapManual.pdf`): 0.5in margins with no running head, 11pt text on
  a ~15.8pt line, a 0.1in paragraph indent with ~9pt between
  paragraphs, 9pt footnotes, and inline block images about 18pt tall.
- Images inside a `:::{grid}` keep the `width` given in the markdown
  (inch widths are measured against the grid cell and capped at the
  cell width); grid images with no width fill their cell.
- US Letter paper geometry with tighter Snap-style margins.
- `imakeidx` is loaded with `noautomatic`, which disables its shell-escape
  `makeindex` run and lets `latexmk` invoke `makeindex` instead. We pass
  `-s index-style.ist` via the bundled `latexmkrc`, so the rendered index
  uses our custom style (bold letter-group headings, small items,
  right-aligned page numbers). The index is also rendered in two columns
  via `imakeidx`'s `columns=2` option. `\printindex` itself is rendered
  by the [`manual-index.md`](../manual-index.md) chapter.
- Snap! brand colors (`snapblue`, `snaporange`) are defined for use in custom
  LaTeX content.
- A custom cover page (`\snapcoverpage`) replaces the default
  `\maketitle`: white left panel + blue right panel separated by a
  vertical dotted line, the Snap! logo + "Build Your Own Blocks"
  subtitle in the upper left, the version on the blue panel, an orange
  "Snap! Reference Manual" banner across the middle, the cover image of
  Snap! code below it, and the authors stacked in the lower right
  (sourced from `myst.yml`'s `authors:` list). The lower left corner
  carries a build stamp, "Rendered on Jan 02, 2027 at 3:07 pm", taken
  from the time LaTeX ran in the build machine's local time zone (CI
  sets `TZ=America/Los_Angeles`).
- Headings (`\chapter` ... `\subsection`) are restyled with
  `\EditInstance{heading}{...}`: smaller fonts than the class defaults
  and a thin horizontal rule beneath the heading text. With tagging on,
  the kernel typesets headings from these templates; `titlesec`'s
  `\titleformat` / `\titlespacing` are ignored there, so it is no
  longer used.
- `\includegraphics` is redefined so that image widths — computed by
  the `image-sizing` plugin and passed on by
  [`latex-shims`](../_support/plugins/latex-shims.mjs) as a fraction of
  the 7.5in text block — are resolved against the page's text width
  (not the local `\linewidth`), then limited to the space available
  (grid columns, lists) and the page height. The limits are handed to
  `\includegraphics` itself (`keepaspectratio`); the image is never put
  in a save box, which would hide it from the tagging code. Images
  inside `\snapinlineopen` / `\snapinlineclose` are set in the line with
  a quarter of their height below the baseline; other images are
  centred on a line of their own. Inline images with no computed width
  (icons, legacy `image-Nx` classes) still use the sentinel widths,
  which route them through `\snapinlineimgsize` at a height
  proportional to `\baselineskip`. See
  [docs/images.md](../docs/images.md).
- `\kbd` macro renders a framed monospace key for `<kbd>` / `keyboard`
  nodes (also wired up by the latex-shims plugin).
- `snapgrid` + `snapgriditem` environments render `:::{grid} N`
  directives as side-by-side minipages. (`snapgriditem` is an
  environment rather than a macro so grid cells can hold verbatim
  content such as inline code.)

## Files

- `template.tex` &mdash; the jtex template. Special markers `[- IMPORTS -]`
  and `[- CONTENT -]` are filled in by MyST.
- `template.yml` &mdash; jtex template metadata (declared packages, doc
  fields, files to bundle).
- `index-style.ist` &mdash; `makeindex` style file applied by `latexmk`
  (see `latexmkrc`).
- `latexmkrc` &mdash; configures `latexmk`'s `$makeindex` so the style file
  above is actually used.
- `cover-image.png`, `snap-logo.png` &mdash; symlinks back to
  `../images/` so the cover-page `\includegraphics` calls resolve when
  `latexmk` runs from the temp build directory. The actual files live in
  `images/`; the symlinks here just make them visible to MyST's template
  bundler (see `template.yml`'s `files:` list).

## Updating from upstream

The upstream template is small. To pick up upstream changes, diff against:

```
https://github.com/myst-templates/plain_latex_book
```

and re-apply the Snap!-specific adaptations listed above.

[upstream]: https://github.com/myst-templates/plain_latex_book
