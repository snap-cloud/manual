# Building the Snap! Manual PDFs

The Snap! Reference Manual is authored in MyST Markdown and rendered to:

1. The HTML site, served at [docs.snap.berkeley.edu][website].
2. Three PDF variants, all served alongside the HTML site:
   * [`snap-manual.pdf`][pdf] &mdash; the full manual.
   * [`snap-manual-no-blocks-ref.pdf`][no_blocks_pdf] &mdash; the manual
     with the per-block reference section removed.
   * [`snap-blocks-ref.pdf`][blocks_pdf] &mdash; only the per-block
     reference.

All three PDFs share the same LaTeX template, fonts, and indexing setup;
the only difference is the article list each one is built from.

[website]: https://docs.snap.berkeley.edu/
[pdf]: https://docs.snap.berkeley.edu/snap-manual.pdf
[no_blocks_pdf]: https://docs.snap.berkeley.edu/snap-manual-no-blocks-ref.pdf
[blocks_pdf]: https://docs.snap.berkeley.edu/snap-blocks-ref.pdf

## Pipeline overview

```
MyST Markdown  ──myst build --pdf──▶  LaTeX (.tex)  ──latexmk──▶  snap-manual.pdf
```

`myst build --pdf` does both halves of the pipeline:

1. It renders the project's Markdown into one LaTeX document per export,
   using the [jtex][jtex] template at [`_latex-template/`](../_latex-template/)
   (see below).
2. It invokes [`latexmk`][latexmk] in a temporary build directory to compile
   each `.tex` into a PDF, runs `makeindex` so the index resolves, and
   re-runs LaTeX as needed.

The PDF exports are configured in [`myst.yml`](../myst.yml). The full manual
uses the project toc directly:

```yaml
exports:
  - format: tex+pdf
    title: Snap\textit{!} Reference Manual
    template: ./_latex-template/
    output: output/snap-manual.pdf
```

The two filtered variants (`snap-manual-no-blocks-ref.pdf` and
`snap-blocks-ref.pdf`) live in the same `exports:` list but each carries an
explicit `articles:` block listing the files (and section/part titles) that
go into them. Those `articles:` blocks are generated from `toc.yml` by
[`_support/scripts/generate-pdf-exports.py`](../_support/scripts/generate-pdf-exports.py)
and live between the `# === BEGIN/END GENERATED PDF VARIANTS ===` sentinel
comments in `myst.yml`. Re-run the generator after editing `toc.yml`:

```shell
python3 _support/scripts/generate-pdf-exports.py
```

After a successful build, the PDFs are at:

* `output/snap-manual.pdf`
* `output/snap-manual-no-blocks-ref.pdf`
* `output/snap-blocks-ref.pdf`

[jtex]: https://mystmd.org/jtex
[latexmk]: https://ctan.org/pkg/latexmk

## Local LaTeX template

The PDF uses a local copy of MyST's `plain_latex_book` ("common book")
template, vendored at [`_latex-template/`](../_latex-template/). The directory
contains:

- `template.tex` &mdash; the jtex template (with `[- IMPORTS -]` and
  `[- CONTENT -]` placeholders that MyST fills in).
- `template.yml` &mdash; jtex template metadata (declared LaTeX packages,
  bundled files, declared doc fields).
- `index-style.ist` &mdash; `makeindex` style file (bold letter-group
  headings, small entries, page numbers right-aligned via `\hfill`).
- `latexmkrc` &mdash; tells `latexmk` to invoke `makeindex` with
  `-s index-style.ist` so the style file is applied.
- `README.md` &mdash; describes the vendored copy and the Snap!-specific
  adaptations.

Snap!-specific adaptations on top of upstream `plain_latex_book`:

- The standard `book` document class at 11pt, oneside, with page layout,
  line spacing and paragraph spacing modeled on the original Word-built
  `SnapManual.pdf`. (KOMA-Script's `scrbook`, used previously, can't be
  combined with `\DocumentMetadata` any more.)
- US Letter page geometry (8.5&times;11in) with tighter Snap-style margins.
- Compiled under **LuaLaTeX** (set via `template.yml`'s `build.engine`),
  which is what `\DocumentMetadata`'s tagged-PDF hooks need. The
  template guards `fontenc`/`inputenc` with `\ifPDFTeX` so a pdflatex
  fallback still works for local debugging.
- `\DocumentMetadata{...}` declares the document language and turns on
  the LaTeX team's PDF/UA tagging phases for accessible PDFs (TeX Live
  2026+).
- `imakeidx` is loaded with the `noautomatic` option (which disables its
  shell-escape `makeindex` run) and we issue `\makeindex[options=-s
  index-style.ist]` ourselves. That delegates the actual `makeindex`
  invocation to `latexmk`, which we configure via `latexmkrc` to apply
  our [`index-style.ist`][ist] style file. `\printindex` is then emitted
  by the template itself (just before `\end{document}`); the legacy
  [`manual-index.md`][mi] remains in the HTML toc but is excluded from
  PDF builds so the index doesn't render twice.

[ist]: ../_latex-template/index-style.ist
[mi]: ../manual-index.md
- Snap! brand colors (`snapblue`, `snaporange`) defined for use in custom
  LaTeX content.
- `\snaplightning` macro (driven by `fontawesome5`'s `\faBolt`) used by
  the `latex-shims` MyST plugin to swap in a renderable lightning bolt
  for the `⚡` emoji, which has no glyph in the body font.

These adaptations were carried over from the legacy Quarto preamble at
`_support/tex/latex-preamble.tex` and the PDF section of
`_support/quarto/_quarto.yml` (both retained on the `quarto` branch for
reference).

## Building the PDF locally

You need **TeX Live 2026 or newer**. The template's
`\DocumentMetadata{tagging=on, ...}` is not understood by older releases,
which stop with `LaTeX Error: The key 'document/metadata/tagging' is
unknown`. The TeX Live in distro package managers is usually too old
(Ubuntu 24.04's `texlive-*` packages are TeX Live 2023), so don't use
`apt-get install texlive-...` for this.

Instead, run:

```shell
_support/scripts/install-texlive.sh
```

It installs the packages listed in
[`_latex-template/texlive-packages.txt`](../_latex-template/texlive-packages.txt),
the same list CI installs, so a local build and a CI build use the same
LaTeX. If you already have a TeX Live you can write to (MacTeX, TinyTeX),
the packages are added to it. Otherwise the script installs a minimal TeX
Live into `~/texlive` (about 400 MB; set `TEXLIVE_DIR` to put it elsewhere)
and prints the `PATH` line to add to your shell profile.

On macOS, [MacTeX][mactex] 2026 already contains everything. With the
smaller [BasicTeX][basictex], run the script above to add what's missing.

Check what you have with `lualatex --version`; it should say
`TeX Live 2026` or later. If an older MacTeX is installed, update it
first (TeX Live can't be upgraded across years with `tlmgr`).

Then, from the project root:

```shell
npx myst build --pdf
```

The first run can take several minutes per PDF (LaTeX compiles all chapters
and runs `makeindex`); MyST builds the three exports sequentially.
Subsequent runs in the same checkout are faster because MyST caches
intermediate files under `_build/`.

Outputs are placed at:

* `output/snap-manual.pdf`
* `output/snap-manual-no-blocks-ref.pdf`
* `output/snap-blocks-ref.pdf`

[mactex]: https://www.tug.org/mactex/
[basictex]: https://www.tug.org/mactex/morepackages.html

### Useful flags

- `myst build --tex` &mdash; render the LaTeX document only, without invoking
  `latexmk`. Useful when iterating on the template or debugging
  `[- IMPORTS -]` output.
- `myst build --pdf --force` &mdash; rebuild from scratch, ignoring caches.
- `myst clean --all` &mdash; remove `_build/` and other cache directories.

### Troubleshooting

- **Missing LaTeX packages.** The packages listed in
  [`_latex-template/template.yml`](../_latex-template/template.yml) under
  `packages:` are the ones MyST will warn about if missing. Re-run
  `_support/scripts/install-texlive.sh`, and if a package is new, add it to
  [`_latex-template/texlive-packages.txt`](../_latex-template/texlive-packages.txt)
  so CI gets it too. The tagged-PDF setup
  (`\DocumentMetadata{tagging=on, ...}` and the heading templates) needs a
  current TeX Live; CI builds with TeX Live 2026.
- **Index entries not appearing.** The index is generated by `latexmk`
  invoking `makeindex -s index-style.ist`, configured via the bundled
  `latexmkrc`. If `\printindex` shows up empty in the PDF, confirm
  `latexmkrc` is in the temp build directory and that `imakeidx` is
  loaded with the `noautomatic` option (otherwise its shell-escape
  `makeindex` runs and races with latexmk's).
- **Engine override.** The template selects LuaLaTeX via
  `template.yml`'s `build.engine: -lualatex`, which MyST forwards to
  `latexmk`. Edit that field if you need to drop back to xelatex /
  pdflatex while debugging.

## CI

The [`myst.yml`](../.github/workflows/myst.yml) GitHub Actions workflow runs
on push to `main`, on pull requests, and via `workflow_dispatch`. Each run:

1. Installs Node.js, MyST (with `npm ci`, so the versions come from
   `package-lock.json`), and TeX Live (packages from
   `_latex-template/texlive-packages.txt`).
2. Runs `myst build --html` to build the site (HTML keeps original-resolution images).
3. Runs [`_support/scripts/shrink-images.sh`](../_support/scripts/shrink-images.sh)
   on `images/` and `blocks/images/`, halving each PNG/JPG via ImageMagick's
   `mogrify -resize 50%`. The HTML output in `_build/html/` is already
   self-contained so it isn't affected; only the PDF picks up the smaller
   copies. Set `SHRINK_IMAGES_PERCENT=N` to use a different scale.
4. Runs `myst build --pdf` to build all three PDFs into `output/`.
5. Copies each PDF into `_build/html/` so they're published alongside the
   site.

The remaining steps depend on the trigger:

- **Push to `main` / `workflow_dispatch`**: pushes `_build/html/` to the
  `gh-pages` branch via [`peaceiris/actions-gh-pages`][gh-pages-action]. The
  result is served at <https://docs.snap.berkeley.edu/>, with the three
  PDFs at `/snap-manual.pdf`, `/snap-manual-no-blocks-ref.pdf`, and
  `/snap-blocks-ref.pdf`.
- **Pull request**: uploads all three PDFs as a single workflow artifact
  named `snap-manual-pdfs` (retention 10 days) and stops there &mdash;
  nothing is published to `gh-pages` from a PR. Reviewers can download the
  artifact from the run's **Artifacts** section, or via
  `gh run download --name snap-manual-pdfs --repo snap-cloud/manual`.

[gh-pages-action]: https://github.com/peaceiris/actions-gh-pages
