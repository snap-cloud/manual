# Text that current Snap<em>!</em> contradicts

Found while remaking pictures in Snap<em>!</em> 12.4.6. Only statements
that are now *wrong* are listed, not things that are merely missing.
Each was checked against the running editor or its library list
(`https://snap.berkeley.edu/snap/libraries/LIBRARIES.json`). Add to
this list as pages are redone; remove an entry when the text is fixed.

## 01-blocks-scripts-and-sprites.md

| Lines (approx.) | What the text says | What is true now |
| --- | --- | --- |
| 1350 | "The library menu is divided into five broad categories." | The library list has seven groups. (The source already carries a TODO saying this section is out of date.) |
| 1347 (`image385.png`) | Screenshot of the Import library dialog. | Shows the old library names ("List utilities", "Variadic reporters", "Multi-branched conditional", "Colors and Crayons", ...). The current list is different: e.g. "Lists", separate "Colors" and "Crayons". |
| 1616–1640 | "The multi-branched conditional library has these blocks: ..." (`cases: if/then`, `else if`, `else`). | There is no such library any more. The primitive `if` block takes any number of `else if` branches (the arrowhead at its lower left, visible in the remade `if` pictures). |
| 1648–1661 | "The variadic library has these blocks: ... versions of the associative operators `and`, and `or` that take any number of inputs instead of exactly two inputs." | There is no variadic library any more; the primitive `and` and `or` are themselves variadic, like `+` and `×`. |
| 1669 | "The Color and Crayons Library" | The library list now has "Colors" and "Crayons" as two separate entries. Not checked further: the blocks described may have moved between them. |

Not wrong, but the pictures changed under the text (no edit needed
unless you want to mention it):

- `+`, `×`, `<`, `=`, `and`, `or`, `join` now always show their ◂▸
  arrowheads; the C-shaped loops show a loop arrow at the bottom right;
  `when I receive` shows a ▸ arrowhead. The text near line 1251 already
  describes the `when I receive` arrowhead correctly.

Everything in the chapter after the libraries heading (line ~1340) that
shows a library's palette has **not** been compared block by block with
the current libraries.
