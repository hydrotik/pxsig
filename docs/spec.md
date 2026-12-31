# Specification

This document defines the formats pxsig reads and writes: the spec v1 signature record, the
metrics and the gate, the `.psig` baseline container, and the manifest. The Rust crate
`pxsig-core` implements it; `crates/pxsig-core/src/record.rs` holds the record's serde model, and
`psig.rs` reads and writes the container.

## 1. Signature record (spec v1)

A signature is a `grid x grid` RGB thumbnail of a render, plus hashes. Its record is a JSON object:

```jsonc
{
  "tool": "pxsig",
  "version": 1,
  "config": { "grid": 52, "channels": 3, "encoding": "base64-rgb-row-major", "alphaFlatten": "white" },
  "source": "button--primary.png",     // file name of the render it was built from
  "srcWidth": 412,                      // render size before downsampling
  "srcHeight": 96,
  "ahash": "f0f0e0c0c0e0f0f0",          // 64-bit average hash, 16 hex digits
  "dhash": "0c0c1c3c3c1c0c0c",          // 64-bit difference hash, 16 hex digits
  "sha256": "…",                        // sha256 of the raw signature bytes, hex
  "createdAt": "2026-10-18T12:00:00.000Z",
  "sig": "<base64>",                    // grid*grid*3 bytes, row-major RGB
  "detail": { … }                       // optional: the detail channel (section 3)
}
```

| Field                   | Type    | Meaning                                                                             |
| ----------------------- | ------- | ----------------------------------------------------------------------------------- |
| `tool`                  | string  | Always `"pxsig"`. A record with another value is rejected.                          |
| `version`               | integer | Spec version. Always `1`. A record with another value is rejected.                  |
| `config.grid`           | integer | Cells per side, between 8 and 256: the engine clamps to it, and rejects others.     |
| `config.channels`       | integer | Always `3` (RGB).                                                                   |
| `config.encoding`       | string  | Always `"base64-rgb-row-major"`.                                                    |
| `config.alphaFlatten`   | string  | Always `"white"`.                                                                   |
| `source`                | string  | The render's file name. Informational.                                              |
| `srcWidth`, `srcHeight` | integer | The render's size in pixels.                                                        |
| `ahash`, `dhash`        | string  | Perceptual hashes (section 2).                                                      |
| `sha256`                | string  | sha256 of the decoded signature bytes. Equal hashes mean identical signatures.      |
| `createdAt`             | string  | ISO 8601 time the record was written.                                               |
| `sig`                   | string  | base64 of `grid * grid * 3` bytes. Its decoded length must match `grid`.            |
| `detail`                | object  | Optional. Absent when the detail channel is off, so such a record is plain spec v1. |

A standalone record is stored as `<id>.pxsig.json`. pxsig still reads that form. New baselines are
written as `.psig` containers (section 5), which hold the same record and the same signature bytes.

## 2. Signature construction

1. Decode the render (PNG) to RGBA.
2. Split it into `grid x grid` cells. Cell `(gx, gy)` covers columns `gx*w/grid` to
   `(gx+1)*w/grid` and rows `gy*h/grid` to `(gy+1)*h/grid`, at least one pixel each.
3. Flatten every pixel onto white: `c * a + 255 * (1 - a)` per channel, with `a` in 0..1.
4. Average each channel over the cell and round to a byte. The result is `grid*grid*3` bytes,
   row-major RGB.
5. Grayscale for metrics and hashes: `0.299 R + 0.587 G + 0.114 B` per cell.
6. **aHash**: box-resize the grayscale grid to 8x8; a bit is 1 where the value is at least the mean.
   64 bits, written as 16 hex digits, most significant bit first.
7. **dHash**: box-resize to 9x9 and use the first 8 rows; a bit is 1 where a cell is brighter than
   its left neighbour.
8. **sha256** of the signature bytes, hex.

Before a signature is built, the full check crops each render to its content, on the right and
bottom only (`trim`, section 4 of [configuration.md](configuration.md)). The top-left origin is kept
so a layout shift still moves pixels relative to the frame.

**Adaptive grid.** `minCellPx` (8 by default) sets a baseline's grid to
`ceil(max(width, height) / minCellPx)`, kept between 16 (or `grid`, if smaller) and `grid`. Small
components then get cells of at least `minCellPx` pixels instead of pixel-sized cells, down to the
16-cell floor: under 128 px by default, cells are smaller. A story that sets its own `grid` skips
this. A comparison always uses the grid stored in the baseline.

## 3. Detail channel

A coarse grid averages away thin features: a 1 px border, an icon, a stroke. The detail channel is
a sparse, full-resolution addition to the record.

- The render is cut into 16 px tiles, counted from the top-left.
- Each tile keeps its **edge energy**: 4 × the mean of |Δx| + |Δy| of luminance per pixel, capped at
  255, one byte.
- Tiles whose energy is at least 10 also keep their luminance averaged into 4 px blocks.

`detail` in the record holds `tile`, `block`, `cols`, `rows`, and base64 strings `energy` (one byte
per tile), `sel` (little-endian u32 indices of the kept tiles) and `blocks` (block luminances). A
record whose `tile` is not between 1 and 256 or not a multiple of `block`, or whose lengths do not
match `cols`, `rows` and the kept tiles, is rejected.

When both the baseline and the gate have a detail channel, a comparison counts:

- **changed tiles**: kept tiles where any block moved by more than `blockDelta`, or that the render
  no longer covers;
- **new-edge tiles**: tiles whose energy rose by more than `energyDelta`.

The gate fails when `changedTiles + newEdgeTiles >= minTiles`.

## 4. Metrics and gate

A comparison decodes the current render, builds its signature at the baseline's grid, and
computes these metrics from the two signatures:

| Metric                         | Definition                                                                                                                   |
| ------------------------------ | ---------------------------------------------------------------------------------------------------------------------------- |
| `ssim`                         | Mean SSIM over 8x8 windows, stride 4, on the grayscale grids. `C1 = (0.01*255)^2`, `C2 = (0.03*255)^2`. Rounded to 4 places. |
| `matchScore`                   | `ssim * 100`, rounded to 3 places.                                                                                           |
| `colorDiffPct`                 | Mean per-cell RGB delta, as a percentage of 255.                                                                             |
| `edgeDiffPct`                  | Mean absolute difference of the two Sobel gradient-magnitude maps, as a percentage of `4 * 255`.                             |
| `maxCellDiff`                  | The largest per-cell mean RGB delta.                                                                                         |
| `changedCells`                 | Cells whose mean RGB delta is above `threshold`.                                                                             |
| `changedCellsPct`              | `changedCells` as a percentage of all cells.                                                                                 |
| `psnr`                         | Luminance PSNR in dB; `"inf"` when identical.                                                                                |
| `ahashHamming`, `dhashHamming` | Bit differences between the hashes.                                                                                          |
| `identical`                    | The current signature's sha256 equals the baseline's.                                                                        |
| `grid`, `threshold`            | The grid and cell threshold used.                                                                                            |

### Gate

An entry **fails** when any rule trips. Each tripped rule adds a line to `reasons`.

| Key                  | Rule                                         | pxsig default | Engine built-in |
| -------------------- | -------------------------------------------- | ------------- | --------------- |
| `minSsim`            | `ssim < minSsim`                             | 0.99          | 0.99            |
| `maxChangedPct`      | `changedCellsPct > maxChangedPct`            | 2             | 2               |
| `threshold`          | per-cell delta that counts a cell as changed | 24            | 12              |
| `minCells`           | `changedCells >= minCells` (0 turns it off)  | 3             | 0               |
| `maxEdgePct`         | `edgeDiffPct > maxEdgePct`                   | off           | off             |
| `detail.blockDelta`  | see section 3                                | 32            | 32              |
| `detail.energyDelta` | see section 3                                | 48            | 48              |
| `detail.minTiles`    | see section 3                                | 3             | 3               |
| `color.deltaE`       | see "The color rule" below                   | 3             | 3               |
| `color.minArea`      | see "The color rule" below                   | 64            | 64              |
| `color.cellDeltaE`   | see "The color rule" below                   | 5             | 5               |
| `color.minCells`     | see "The color rule" below                   | 3             | 3               |

"pxsig default" is the `gate` in the built-in project config, which every run sends to the engine.
"Engine built-in" applies only when the `pxsig` binary runs without a manifest gate.
`detail: false` turns the detail rule off; `detail: true` turns it on. A story's `true` keeps the
run's tuning; in a config file, `true` replaces a tuning set in a lower file (the workspace's
`defaults`), so the defaults apply. `color` works the same way.

### The color rule

SSIM, the edge map and the detail channel read luminance only, and the cell rule needs a cell's
mean RGB to move by more than `threshold`. A small area that changes hue at about the same
lightness (a badge's tint, a status color on text, a row highlight) passes all of them. The color
rule runs after them, only on an entry they passed, and fails it when either check trips:

- **Flat area.** A pixel is flat when the range of its 3×3 neighbourhood's luminance
  (`0.299R + 0.587G + 0.114B`, alpha flattened onto white) is under 8 in both the baseline image and
  the render. Flat pixels whose CIEDE2000 difference (sRGB → CIELAB, D65; kL = kC = kH = 1) is at
  least `deltaE` form 8-connected regions; the check trips when one has at least `minArea` pixels.
  Reason: `color ΔE00 7.8 over 532 px (flat area) >= 3` (the largest region's mean difference, its
  size, `deltaE`). Anti-aliased edges and sub-pixel text drift are never flat, so they do not count.
  It needs the baseline image (a `.psig` holds it); it is skipped when the baseline has none (a
  pre-0.2 `.pxsig.json`), and finds nothing when the render's file is the baseline image byte for
  byte. When the render's size is not the baseline's, it compares the region both cover, anchored
  at the top-left (where a trimmed render keeps its origin).
- **Cells.** The CIEDE2000 difference of each cell's mean color, on the signature's grid (the cell
  rule's cells). The check trips when at least `minCells` cells differ by `cellDeltaE` or more.
  Reason: `color cells 4 >= 3 (ΔE00 >= 5)`. It sees a color change to thin strokes, which are
  never flat. It is skipped when the render's size is not the baseline's (`cells` is then `null`):
  the signature's cells, laid over a different size, no longer cover the same pixels, so a trimmed
  component one pixel wider (a sub-pixel move) would read as many cells changing color.

`minArea: 0` turns the flat-area check off, `minCells: 0` the cell check, and `color: false`
both. Its limits are `deltaE` 10, `minArea` 1024, `cellDeltaE` 15 and `minCells` 16: the project
schema allows no more, and an entry checked with the rule off, with either check off or past a limit
(from any layer, a story's own gate included) is the `gate-color-off` setup warning in `pxsig
doctor` and the dashboard ([integrity.md](integrity.md#setup-problems)). The measurements are on
each row as `color: { flatArea, flatDeltaE, cells, maxCellDeltaE }` (`flatArea` is `null` when the
flat-area check did not run, `cells` when the cell check did not), or `null` when the rule did not
run (it is off, or another rule failed the entry first; the row's `gate.color` says which). Every
row an engine compared carries the key: pxsig refuses a compared row without it (an engine older
than 0.7.7, such as a stale `PXSIG_BIN`) instead of recording its verdict.

`gate-color-off` is a warning at least: `integrity.severity` can raise it to `error`, never lower
it.

### Gate resolution

For each entry the engine starts from its built-ins, then layers, last one winning:

1. the run's `gate` (the project config, see [configuration.md](configuration.md));
2. the gate environment variables (`PXSIG_THRESHOLD`, `PXSIG_MIN_SSIM`, `PXSIG_MAX_CHANGED_PCT`,
   `PXSIG_MAX_EDGE_PCT`, `PXSIG_MIN_CELLS`);
3. gate flags given to the `pxsig` binary (`--threshold`, `--min-ssim`, …, `--no-detail`);
   the color rule has no variable or flag: it is set in the project config or a story's gate;
4. the entry's own `gate` (from `parameters.pxsig.gate` on the story).

A story's gate is written next to the story it judges, so nothing run-wide overrides it: a
variable or a flag only changes the entries that do not set that value themselves. Unset or
unparsable variables are ignored.

The resolved gate is recorded on each result row, so a verdict can be explained later.

### Verdicts

| State                  | Meaning                                                                                                       |
| ---------------------- | ------------------------------------------------------------------------------------------------------------- |
| `pass`                 | The gate held and the render is the baseline image (SSIM 1 for a row without `differs`).                      |
| `drift`                | The gate held, and the render differs from the baseline image (`differs`; SSIM below 1 for a row without it). |
| `changed`              | The gate failed. Needs review.                                                                                |
| `flaky`                | Failed, then passed on a fresh render (`--retries`). Reported, does not fail the run.                         |
| `new`                  | No baseline yet. Needs a person to approve its first render. Counts as failed.                                |
| `error`                | The render failed (timeout, missing selector, Storybook error page).                                          |
| `approved`, `rejected` | A review decision on the current result. A new verdict clears it.                                             |
| `skipped`              | Not selected by this run; its previous row is carried forward.                                                |

### Exit codes

| Code | Meaning                                                                                                                                                                                                                                                                                                                                                                        |
| ---- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 0    | Pass                                                                                                                                                                                                                                                                                                                                                                           |
| 1    | At least one entry changed, is new, or failed to render; or, under an enforced a11y gate, has new axe violations. Also a refusal a command reports, such as a typed phrase that did not match (`--update`, a lock take-over), a `--kind environment` re-take that refused entries, or `approve undo` that refused one ([cli.md](cli.md#exit-codes) lists each command's exits) |
| 2    | Usage, setup, IO or validation error                                                                                                                                                                                                                                                                                                                                           |
| 3    | The `pxsig` CLI needs a person at a terminal (see [cli.md](cli.md))                                                                                                                                                                                                                                                                                                            |

The `pxsig` binary uses 0, 1 and 2. The `pxsig` CLI adds 3, and two codes outside this table:

- A run that would fail only in gates set to `warn` in the committed config or by `--warn` exits the
  project's `advisoryExit`: 0 by default, or a code from 10 to 125 the project chooses
  ([configuration.md](configuration.md#enforcement)). The a11y gate on its default `warn` exits 0.
- A check started while another process (the server) holds the store lock, stopped by SIGINT,
  SIGTERM or SIGHUP before it takes the lock, exits 128 plus the signal's number where it cannot
  end by the signal itself (on Windows, or when another handler listens).

## 5. The `.psig` container, version 1

One file per baseline: the record, the raw signature bytes and, optionally, the baseline image.

### Byte layout

| Offset | Size | Content                                                  |
| ------ | ---- | -------------------------------------------------------- |
| 0      | 4    | Magic `PSIG` (ASCII)                                     |
| 4      | 2    | Container version, u16 little-endian. Currently `1`.     |
| 6      | 4    | Header length `N` in bytes, u32 little-endian            |
| 10     | N    | Header: UTF-8 JSON (pretty-printed, ends with a newline) |
| 10 + N | …    | Sections, in the order of the header's `sections` array  |

### Header

```jsonc
{
  "format": "psig",
  "container": 1,
  "entry": { "id": "button--primary@dark", "story": "button--primary", "mode": "dark", "state": null },
  "env": { "v": 1, "id": "3f9c0a1b2c3d4e5f", "browser": { "name": "chromium", "version": "141.0.7390.37", … }, … },
  "record": { "tool": "pxsig", "version": 1, "config": { … }, … },   // the spec v1 record without "sig"
  "encryption": "none",
  "sections": [
    { "name": "sig", "length": 12288, "sha256": "…" },
    { "name": "image", "type": "image/png", "length": 20511, "sha256": "…", "width": 412, "height": 96 },
    { "name": "boxes", "type": "application/json", "encoding": "deflate", "length": 507, "sha256": "…", "runs": 3 }
  ]
}
```

| Field        | Meaning                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                          |
| ------------ | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `format`     | Always `"psig"`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                 |
| `container`  | Container version, the same number as bytes 4..6.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                |
| `entry`      | Optional. The manifest entry the baseline belongs to: `id`, `story`, `mode`, `state`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                            |
| `env`        | Optional (0.5 and later). The environment the baseline's render was made in, `v` 1: browser, OS, font probe, render settings, versions, and `id` over the major fields ([configuration.md](configuration.md#env)). Always the render's, never the approving machine's. A baseline without it compares as `unknown`.                                                                                                                                                                                                                                                                                                                                                                                              |
| `masks`      | 0.7.7 and later. The masks that applied to the baseline's render, `{ "v": 1, "masks": [{ "selector", "source", "reason"?, "area", "count", "px", "rects", "root"? }], "coverage" }`: `source` is `attribute`, `story`, `project` or `workspace`; `reason` the `data-volatile` value; `count` the elements matched; `rects` their boxes inside the image (`[x0, y0, x1, y1]`, every whole pixel a box touches), `px` the pixels they cover and `area` that share of the image, 0..1 to 4 decimals; `root` the capture found it on the story root; `coverage` every mask's share together. `{ "v": 1, "masks": [] }` when no mask applied; absent only in a baseline written before (0.7.6 and earlier). No paths. |
| `fonts`      | Optional, additive. The faces the baseline's render drew its text in (Chromium only), `{ "v": 1, "used": [{ "family"? \| "digest"?, "glyphs", "web" }], "elements" }`: `family` only for a family the page's own CSS lists or a web font (`web`, from `@font-face`); any other face (an operating-system fallback) is `digest`, the first 8 hex of a sha-256 of its names, never a name; `glyphs` the glyphs drawn in it; `elements` the elements with text of their own that were asked. Named faces by family, then digests. Absent in a baseline written before it was recorded, or from Firefox or WebKit: such a baseline compares as unknown. No paths.                                                    |
| `record`     | The spec v1 record, without `sig`.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `encryption` | `"none"`. Reserved: encryption is not implemented, and a reader refuses any other value.                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                         |
| `sections`   | One object per section: `name`, `length` in bytes, `sha256` hex of its bytes as stored. The image section adds `type`, and `width` / `height` read from the PNG header. Any other section may add `type`, `encoding` and keys of its own (`boxes`: `runs`).                                                                                                                                                                                                                                                                                                                                                                                                                                                      |

### Sections

| Name    | Content                                                 | Required |
| ------- | ------------------------------------------------------- | -------- |
| `sig`   | The raw signature: `grid * grid * 3` bytes, not base64  | Yes      |
| `image` | The baseline render, PNG bytes, unchanged               | No       |
| `boxes` | The text record: the render's text runs, JSON, deflated | No       |

Sections follow the header back to back, in table order. pxsig writes `sig` first, then `image`,
then any other section.

A section's `encoding` says how its bytes are stored: absent or `"identity"`, as is; `"deflate"`,
raw DEFLATE (RFC 1951) of its content. `length` and `sha256` are always of the stored bytes, so a
reader checks a section without inflating it. pxsig writes `boxes` deflated and refuses to inflate
past 32 MiB. A reader that does not know a section's encoding cannot read that section; the file is
still read.

`pxsig check` reads the `boxes` section as the baseline's side of a row's text labels (section 7,
[Text labels](#text-labels)). Nothing in it is read by the gate, a verdict or an exit code.

### Reading rules

A reader must:

1. check the magic and refuse any container version it does not know;
2. refuse any `encryption` other than `"none"`;
3. for each section in the table, check its length and sha256; a mismatch is an error;
4. skip sections whose name it does not know, so later versions can add sections (`boxes` to a
   reader older than 0.7.6), and ignore top-level header keys it does not know (`env` to a reader
   older than 0.5);
5. require a `sig` section, and check that it matches the record (`grid * grid * 3` bytes).

Putting the `sig` bytes back into the record as base64 gives the exact spec v1 record the
container was packed from. `pxsig pack` checks that by reading every file back after writing it
and comparing the record with its source file, key for key.

### Writing rules

- A `.psig` is written to a temporary file and renamed into place.
- `pxsig attach` adds an image to a container that has none. It refuses a container that already
  has one, and verifies that the record and signature bytes are unchanged before it writes. It keeps
  every top-level header key it does not write itself (`env`, and any key a later version adds),
  and every section other than `sig` and `image` as stored: its table entry and its bytes, never
  inflated and deflated again. It compares the stored record with the one it read, key for key.
  Decoding a file and writing back what was read gives the same bytes for a file pxsig wrote; a
  key this version does not know is kept as the next rule says.
- A key in the record, its `config` or its `detail` that this version does not know (a later
  version's) is kept when the record is written back: after the keys this version knows, in the
  order read. So a record whose unknown keys come after the known ones in each object is written
  back byte for byte for a file pxsig wrote, and one with an unknown key between known ones keeps
  every key and value but not that order.
- `pxsig baseline --env @file` writes each entry's render environment as `env`. The file is
  `{ "envs": { "<envId>": env }, "byId": { "<entryId>": "<envId>" } }`; an entry it does not name
  gets no `env`.
- A render's text record, `<id>.boxes.json` beside `<id>.png` (written by the capture when text
  capture is on, [configuration.md](configuration.md#text)), becomes the baseline's `boxes` section:
  `pxsig baseline` reads it from `--png-dir`, and the server's approval passes the approved
  render's. The record must be a JSON object with `v` 1 and a `runs` array, else that entry's
  baseline is not written. A render without one gets `sig` and `image` only, as before.
- A render's masks record, `<id>.masks.json` beside `<id>.png` (written by the capture when a mask
  applied, [configuration.md](configuration.md#masks)): `{ "v": 1, "masks": [{ "selector", "source",
  "reason"?, "count", "px", "rects", "root"? }], "problems"? }`, `count` the elements matched and
  `rects` their boxes (`[x0, y0, x1, y1]` in whole CSS pixels: every pixel a box touches on the
  captured image's grid, left and top edges floored, right and bottom ceiled, clipped to the
  capture; the paint covers the same pixels, [configuration.md](configuration.md#masks)), counted
  before the render is trimmed; `problems` (`[{ "kind", "element" }]`, `kind` `container`, `reason`,
  `unmeasured` or `overflow`) the masks the capture may not apply as asked. Every writer of a
  `.psig` (`pxsig baseline`, `pxsig capture` and the server's approval) writes the header's `masks`
  from it: each mask's boxes clipped to the trimmed image (trim keeps the top-left), the pixels they
  cover and that share of the image; a render without one gets `{ "v": 1, "masks": [] }`. A record
  that does not read (no `count` or `rects` among them) stops that entry's baseline. So do masks no
  approval may write (over 50% of the image together, on the story root, or with `problems`), and a
  `.pxsig.json` output from a render with masks, which cannot record them. `pxsig baseline` also
  refuses an entry whose masks differ from those of the baseline it replaces (as `check` weighs
  them, [Masks](#masks)) unless `--allow-masks` names it, and answers every such entry in
  `masksChanged` (`{ id, written, added, removed, grew, moved, count }`) beside `errors` and
  `failedIds`.

## 6. Manifest, version 2

Each project's store holds `manifest.json`, and one `manifest.<suite>.json` per suite. A manifest
records each entry's viewport, globals, colour scheme and browser when `pxsig manifest` writes it,
and a story's own `grid`, `gate` or `detail` when it sets one. The project's grid, gate, trim and
detail come from the resolved config at run time. Re-run `pxsig manifest` after changing modes or
`capture.viewport`.

```json
{
  "version": 2,
  "project": "ui",
  "stories": [
    {
      "id": "button--primary",
      "story": "button--primary",
      "mode": "light",
      "state": null,
      "sig": "packages/ui/.pxsig/baselines/Button/button--primary.psig",
      "importPath": "packages/ui/src/Button/Button.stories.tsx",
      "globals": "",
      "colorScheme": "light",
      "viewport": [900, 600],
      "browser": "chromium",
      "a11y": true
    }
  ],
  "skipped": [{ "id": "button--playground", "reason": "tag 'no-pxsig'" }]
}
```

### Entry id

```
<storyId>[__<state>][@<mode>]
```

- `storyId` is Storybook's story id, for example `button--primary`.
- `__<state>` is added for an interaction state from `parameters.pxsig.states`, for example
  `button--primary__hover`.
- `@<mode>` is added for every mode except the default mode, for example `button--primary@dark`.
  Entries in the default mode keep the bare id, so adding modes later does not rename baselines.
- In a width suite ([configuration.md](configuration.md#responsive)) the id is
  `<storyId>[__<state>]@<mode>-<width>`, the mode always named, the default mode too: for example
  `button--primary@dark-390` or `menu--default__open@dark-390`. The width rides in the mode
  segment, so the pattern below takes it.

The server and the MCP server accept ids that match
`^[a-z0-9-]+--[a-z0-9-]+(__[a-z0-9-]+)?(@[a-z0-9-]+)?$`. A state name, and the name of a mode in
an entry id, is lower-case letters, digits and hyphens, and a state's `action` is one pxsig
performs ([configuration.md](configuration.md#story-parameters)): `pxsig manifest` stops at any
other, naming each with its story, and writes nothing; a story registered on its own (a repair,
`pxsig check` given a new name, the server) is left out with why; and `pxsig doctor` reports a
manifest that holds one as the error `name-invalid` ([integrity.md](integrity.md#setup-problems)).

pxsig refuses a manifest, naming the entry, when an entry's `id` is not one file name (it is
empty, `.` or `..`, or holds a `/`, a `\`, a control character or a lone surrogate), or its `sig`
is not a `.psig` or `.pxsig.json` file inside the workspace, the store or `srcRoot`, both as
written and with symbolic links followed.

### Entry keys

| Key           | Meaning                                                                                           |
| ------------- | ------------------------------------------------------------------------------------------------- |
| `id`          | Entry id (above). Also the render's file name: `<id>.png`.                                        |
| `story`       | Storybook story id.                                                                               |
| `mode`        | Mode name (see `modes` in [configuration.md](configuration.md)).                                  |
| `state`       | Interaction state name, or `null`.                                                                |
| `sig`         | Baseline path, relative to the workspace root.                                                    |
| `importPath`  | The story file, relative to the workspace root.                                                   |
| `globals`     | Storybook globals for the mode, as in the `globals` URL parameter (`theme:dark;density:compact`). |
| `colorScheme` | `light` or `dark`, emulated by the browser.                                                       |
| `viewport`    | `[width, height]` in CSS pixels.                                                                  |
| `browser`     | `chromium`, `firefox` or `webkit`.                                                                |
| `grid`        | Story override of the signature grid.                                                             |
| `gate`        | Story gate override (section 4).                                                                  |
| `detail`      | `false` when the story turns the detail channel off.                                              |
| `ignore`      | CSS selectors masked before every capture.                                                        |
| `interaction` | The state's action: `{ name, action, target?, key?, waitFor?, fullPage? }`.                       |
| `delay`       | Extra settle time in ms.                                                                          |
| `target`      | The element to capture, when not the project's `capture.target`.                                  |
| `play`        | `true` when the story has a play function.                                                        |
| `a11y`        | `false` skips the axe pass for this entry.                                                        |
| `text`        | `false` when the story turns text capture off (no text record for this entry).                    |
| `width`       | Width suite entries only: the width captured, in CSS pixels (`viewport[0]`).                      |
| `group`       | Width suite entries only: the id without `-<width>`, the same for each width.                     |

A manifest may also name where its entries come from, at the top level: `"source":
"dashboard-screens"` marks the pxsig dashboard's own screens, written by the pxsig repository's
`scripts/screens-check.mjs` (each screen of `pxsig dashboard check` in each theme, id
`<section>--<feature>-<n>@<theme>`, `importPath` the file that defines the feature). Such a project
has no Storybook: nothing fetches one, its components are the sections, and `pxsig check` refuses it.
Without `source`, or with any other value, the entries are stories.

`skipped` lists stories left out by `parameters.pxsig.disable` or the `no-pxsig` tag, with the
reason. `pxsig manifest` rebuilds the file from Storybook's index.json (the stories; the running
Storybook, or the build in `storybook.staticDir`) and each story's `parameters.pxsig`, read from the
preview in a browser. Existing entries keep their `sig` path.

## 7. Run output

A full check writes, under `<store>/reports/`:

| File                                | Content                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |
| ----------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `check.json` (`check-<suite>.json`) | `{ generatedAt, fullCheckAt, project, suite, manifest, summary, affected, react?, envs, enforcement?, git?, rows }`, one row per entry. `fullCheckAt` is the time of the last run that checked every entry (`null` when none is known); `react` is the React block (alerts only), when there is one; `enforcement` (warn mode, [configuration.md](configuration.md#enforcement)) and `git: { head }` are there when warn mode has something to say. `envs` maps every render environment a row names (its render's `env`, its baseline's `baselineEnv`) by id; each row adds `envMatch` (`same`, `compatible`, `mismatch`, `unknown`) and, when not `same`, `envDiff` (the differing field names; `fonts.used` when the render drew other faces than its baseline's, with `envFontsUsed: { added, removed }`, each face as in the header's `fonts` without `glyphs`, and `textDiff.state` `env-differs`; a row whose copy change brought only system fallbacks keeps its `envMatch` and gets `envFontsUsed` with `newText: true`, information only); `summary.envMismatch` counts the mismatched rows; a passing row carries `differs` and `summary.drift` counts the passing rows that differ ([Drift](#drift)); a compared row carries `baselineSha256`, the sha256 of the baseline file the engine compared (0.7.8 and later; Mark reviewed needs it to equal the file's); a row whose entry rendered carries `renderSha256`, the sha256 of that render (`renders/latest/<id>.png` as checked; the server decides an entry another manifest also renders only on that render); a row whose entry has no baseline yet carries `code: "no-baseline"` (the engine's, from the release after 0.7.8), and a reader tells such a row by it, not by its `error` |
| `summary.md` (`summary-<suite>.md`) | Markdown summary, suitable for a pull request comment; a changed entry's reasons end with its text kind (`· text: copy, reflow`, [Text labels](#text-labels))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                               |
| `junit.xml` (`junit-<suite>.xml`)   | JUnit results, one test case per entry                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                      |
| `history.ndjson`                    | One line per run (full checks and server re-checks); a full check that analysed React or counted renders adds `react`: `{ alerts, newBailouts, renderAlerts }` (each present when known)                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                    |
| `integrity.json`                    | The integrity ledger (see [integrity.md](integrity.md))                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                                     |

Renders go to `<store>/renders/latest/<id>.png`; diff images for failures to
`<store>/diffs/latest/`. With text capture on ([configuration.md](configuration.md#text)), each
render's text record is beside it, `<store>/renders/latest/<id>.boxes.json` (version 1: `frame`,
`styles`, `runs`, `elements`, `skipped`, `truncated`); an approval stores it as the baseline's
`boxes` section (section 5), and the check labels each row's text from the two (below). A render that had masks has
its masks record beside it, `<id>.masks.json` (section 5, and [Masks](#masks) below). A Chromium render has the faces its text was drawn in beside it, `<id>.fonts.json` (the header's
`fonts`, section 5). With the React probe on, each render has its performance record beside it,
`<id>.perf.json` ([Performance record](#performance-record)).

### Masks

A rendered row whose render had masks ([configuration.md](configuration.md#masks)) carries `masks`
(the record as the header keeps it), `masksCoverage` (every mask's share of the capture together)
and, for each mask over 25% of the capture, an item in `masksLarge` (`{ selector, source, area }`).
Masks over 25% together are a warning in the check's output, summary.md and `check --sarif` (rule
`pxsig/large-mask`). When the render's masks differ from the baseline's header `masks`, the row has
`masksChanged` (`{ added, removed, grew, moved, count }`, selectors: a selector added or removed,
covering any pixel more, a box more than a pixel from where it was, or another number of
elements) and `masksBaseline` (the baseline's masks, as its header keeps them; `[]` when it has
none), `pass` is false and `reasons` gains `masks changed: <n> added, <n> removed, <n> grew, <n>
moved, <n> changed count` (the kinds that apply); SARIF `pxsig/masks-changed`, a warning. When the
masks cover over 50% of the capture together, or one covers the story root (the capture found it
there, and it covers 95% of the capture or more), or the record has `problems`, the row has
`masksBlocked` (`{ coverage?, root?, problems?, causes }`), `pass` is false and `reasons` gains `masks cover <n>% of the
capture, over 50%`, `a mask covers the story root: <selectors>`, `mask on a container: <element>`,
`mask needs a reason: <element>`, `mask not measured: <element>` or `mask content outside its box: <element>: <n> px outside, up to <d> px past its box` (a `data-volatile` element whose content paints outside its box, found on the pixels after the screenshot); SARIF `pxsig/mask-limit`, an
error. `causes` lists those reasons as `{ code, reason }`, in the order `reasons` has them (the
problems, then the share, then the story root), `code` the problem's `kind` (`container`, `reason`, `unmeasured`, `overflow`), `coverage` or `root`, so a
reader tells the causes apart without matching the words. That depends on the render alone: no
baseline is written from it, so no approval clears it. The single-entry `compare` (the command and
the `serve` method) answers the same fields and verdict. A selector is a mask's identity; its source
and reason are labels. A baseline without `masks` (0.7.6 and earlier) compares as having none,
except that a render's story mask (`ignore`, painted `#FF00FF` then as now) is left out where every
pixel inside its boxes, one in from each edge, is that colour in the baseline image.

### Drift

The engine adds `differs` to every row it compared: on an entry that passes (the color rule
included), `true` when any pixel of the render is not the baseline image's (a render of another
size counts as different), `false` when every pixel is the same (a render file byte for byte the
baseline image is not decoded); `null` when a pixel or colour rule failed the entry or the baseline
holds no image (a pre-0.2 `.pxsig.json`). A row cached before 0.7.7 is checked again (the content
cache's key changed). A passing row with `differs: true` has the verdict `drift`.

check.json's `summary.drift` is `{ count, of, share, otherEnv, warnAt, warn }`: the checked rows
that pass with `differs: true` (`count`, leaving out those rendered in a different environment
than their baseline, which are `otherEnv`), the passing rows in the same environments (`of`),
`count / of` to 3 decimals (`share`), the project's `drift.warnAt` and whether both of its values
are reached (`warn`). summary.md adds a line when `count` or `otherEnv` is above 0, and
`check --sarif` one `pxsig/drift` note for the run ([integrity.md](integrity.md#drift)). Neither
changes a verdict or an exit code.

### Pixel diff

A failing row whose baseline image is at hand (in the `.psig`, or `--base-png-dir`) carries
`pixels`, the full-resolution diff of the two: `{ width, height, changed, maxDelta, tolerance,
regions, regionCount }`, the same diff as `pxsig diff`. It covers the larger width by the larger
height, and a pixel only one image has counts as changed. `regions` (the first 20; `pxsig diff`
lists all) are boxes of 8 px tiles holding a changed pixel, joined 8-way, largest first. When that
area is more than 4 times the larger image's own (an n×1 render against a 1×n one), the diff makes
no mask: `changed` and `maxDelta` are counted, `regions` is empty and `sizeOnly` is `true`. The
verdict does not change. `pxsig diff --mask` and the server's `diff` then write no mask file, and a
row whose text labels differ gets a `textDiff` `error` saying the sizes are too far apart.

### Text labels

A rendered row whose render has a text record carries `textDiff`: labels only, beside the verdict.
`pass`, the reasons, every verdict and exit code, the SARIF log and the JUnit results are the same
with or without it.

```jsonc
"textDiff": {
  "v": 1,
  "state": "compared",               // compared | env-differs | no-baseline | error
  "kind": "copy-reflow",             // copy | copy-reflow | moved | restyled | pixel; null when no text differs
  "kinds": ["copy", "moved"],        // the change kinds present
  "counts": { "runs": 61, "copy": 3, "moved": 3, "rewrapped": 0, "restyled": 0, "added": 0, "removed": 0 },
  "outsidePx": 0, "insidePx": 812, "elementPx": 0,
  "changes": [                       // the first 20, largest first; "changeCount" has the total
    { "kind": "copy", "was": "1", "now": "1 ", "whitespace": true, "key": "tile-findings", "path": "0/2/1/#0", "box": [12, 40, 12.27, 18] },
    { "kind": "moved", "s": "new · of 1", "dx": 4.2, "dy": 0, "pushed": true, "pushedBy": 0, "same": 2, "path": "0/2/1/1/#0", "box": [28.2, 40, 61, 18] }
  ],
  "changeCount": 4
}
```

| State         | When                                                                                                                                                                       |
| ------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `compared`    | The render and its baseline were made in the same environment and both have a text record.                                                                                 |
| `env-differs` | The environments differ, or either is unknown: text boxes differ across operating systems and fonts, so text is compared only within one environment. Nothing else is set. |
| `no-baseline` | The baseline has no `boxes` section (approved before text capture, or with it off); its next approval records one.                                                         |
| `error`       | A record did not read; `error` says which and why.                                                                                                                         |

The kind is the first that applies: `pixel` (more than `text.noisePx` changed pixels outside every
change's boxes, widened by `text.edgePx`, after leaving out `elementPx`), `restyled` (a font fact
changed), `moved` (a run moved or rewrapped that no copy change pushed), `copy-reflow` (copy
changes, added or removed runs included, with a move they pushed or a painted box they moved,
`elementPx`), `copy` (copy changes, added or removed runs included, and nothing they pushed). A
change is `copy` (`was`, `now`; `whitespace` when equal after collapsing whitespace; `facts` when
its style changed too), `moved` or `rewrapped` (`s`, `dx`, `dy`; `pushed` and `pushedBy`, the index
in `changes` of the copy change that pushed it; `same`, how many more runs moved the same way),
`restyled` (`s`, `facts`: the `styles` keys that differ), `added` or `removed` (`s`). `box` is the
change's first line box in the render (the baseline's, for a removed run), `[x, y, width, height]`
in CSS px. `outsidePx` and `insidePx` count changed pixels outside and inside the changes' widened
boxes; `elementPx`, those of `outsidePx` that a painted box moved or resized by copy explains. A
passing row whose records do not differ gets no pixel diff, and these three are absent. `truncated`:
a record hit the capture's cap.

Every output says the labels in the same words (`lib/text/say.mjs`): `pxsig entry`'s Text block,
`pxsig list`'s Why column, MCP's `textSummary` and `textLines` ([mcp.md](mcp.md#text-labels)), and
summary.md, which adds the kind after a changed entry's reasons: `· text: copy, reflow` (none for
`pixel`), and the dashboard's inspector (a badge in its header and a Text section).

### Runtime signals

While pxsig renders an entry, it keeps what the story's page says: from the page load, or, on a
story switch, from the moment Storybook emits `storyChanged` for it (the last story is torn down by
then), until the next entry starts on that page (the interaction, the screenshot, the text record,
the a11y pass and the story's own teardown included). Some messages count for a neighbouring entry
instead:

- what a story says later, such as a timer it left that fires once the next story has rendered;
- what the next story's file logs while Storybook imports it on a switch, which happens before
  `storyChanged`, counts for the last story (on a page load it counts for that story);
- what a story logs while a width suite remounts it for the next width (`forceRemount` emits no
  `storyChanged`);
- a story's teardown, on a page that never emits `storyChanged` (a preview other than
  Storybook's).

When a switch never renders the next story (its file does not import, a loader throws), the last
story keeps only what it said before the switch began and, if Storybook emitted `storyChanged`, its
teardown. What the page said after counts for the next story, which is then loaded again: its row
holds that and what its page load says.

A checked row whose page said something has `runtime`; a page that said nothing gives its row no
key.

```jsonc
"runtime": {
  "errors": [                    // uncaught exceptions, unhandled rejections, console.error
    { "source": "exception", "message": "TypeError: x is undefined" },
    { "source": "console", "message": "Failed to load the price list" }
  ],
  "warnings": [                  // console.warn, React development warnings
    { "source": "console", "message": "deprecated prop" },
    { "source": "react", "message": "Each child in a list should have a unique \"key\" prop." }
  ],
  // "more": { "errors": 3, "warnings": 0 }: those not listed after the first 10; absent when none
  "longTasks": { "count": 2, "longestMs": 140 }, // main-thread tasks over 50 ms; absent when none
  "unread": true                 // the page's messages could not be read; absent when they were
}
```

`source` is `exception` (an uncaught error), `rejection` (an unhandled promise rejection),
`console`, or, among the warnings, `react` (a React development warning, below). Each message is
the first of its lines that is not empty once cleaned (below), with the console's `%s`
substitutions applied, at most 200 UTF-16 code units, never cut between the two halves of a
surrogate pair (a character above U+FFFF, such as most emoji): a line that only resets a colour or
clears the terminal's line (`ESC [ 0 m`, `ESC [ 2 K` before `\r`) is skipped. A line ends at `\n`, `\r`, NEL,
U+2028 or U+2029, and the message is cut into lines before anything is removed from them. From a
line, its ECMA-48 escape sequences are removed: a control sequence (CSI, `ESC [` or `0x9B`, up to
its final byte, such as a colour or a cursor move), a control string (OSC, such as a title or a
link, DCS, SOS, PM and APC, as `ESC` and `]`, `P`, `X`, `^` or `_`, or as their C1 characters) up
to its terminator (BEL or ST) or, without one, to the next `ESC` or the line's end, and any other
escape sequence (`ESC`, intermediate bytes `0x20`-`0x2F`, a final byte `0x30`-`0x7E`, such as
`ESC ( B`). A tab, vertical tab or form feed becomes a space, and the other control characters
(C0, DEL, C1) and Unicode's Bidi_Control characters (U+061C, U+200E, U+200F, U+202A-U+202E,
U+2066-U+2069) are removed, then the line is trimmed: a terminal acts on the controls, XML 1.0
forbids the C0 ones, the bidirectional ones reorder what a reader sees, and none holds text. This
user's home folder and the project's
workspace folder are replaced wherever they occur in it: as written, with either `/` or `\`
between their parts (or `%2F`, `%5C`, as `encodeURIComponent` writes them, `\/`, or two
backslashes inside the folder, as `JSON.stringify` writes an object), with any other
character percent-encoded (`%20`, `%27`), with a typographic apostrophe for a straight one, and in
any letter case on macOS and Windows. This can also shorten a longer sibling name: with the home
folder `/srv/jan`, `/srv/jane/x.js` becomes `~e/x.js` before the path is cut. Either folder alone
becomes `~` or `<workspace>`, and a path that goes on below one is cut to its last segment like any
other path, a word in parentheses after the folder included (`~ (old)/x.js` becomes `x.js`).

Then a URL becomes its last path segment without query or fragment, or `<url>` when it has no path;
a URL ends at whitespace, a quote, a parenthesis, an angle bracket or a backtick, so a URL with a
literal space keeps what follows the space. An absolute path (`/…`, `~/…`, `C:\…`, `\\…`) at
the start or after whitespace or one of ``( ' " = @ ` [ , : ; < > { | * !`` becomes its last segment
without query or fragment; a folder's name may hold single spaces, and two spaces or an apostrophe
end the path. `localhost`, an IPv4 address or `[::1]` with a port becomes `<host>`. A lone
surrogate (half of a pair without its other half, which is no character) becomes U+FFFD, so the
message is well-formed text the engine can read. Nothing else in a message is removed. The first
10 errors and 10 warnings are kept and the rest only counted (`more`).

Long tasks come from the page's `PerformanceObserver` (Chromium only), and count from the moment
Storybook emits `storyPrepared` for the story (just before it renders it) to the end of the
entry's window, so the page's boot (the bundle loading, the preview starting, the story file's
import) alerts on no story. On a page without that event every long task in the window counts.

When the page's messages cannot be read (the read fails, as when a story deleted or replaced
`window.__pxsigRuntime`, takes over 2 s, or is not the shape pxsig's page hook writes), once its
capture is done, before a reload, during a story switch or after a render that failed, the row has
`unread: true` and counts one warning, and the next entry starts on a fresh page. What the page
logged in that window is lost: an error in it is not counted, and the entry passes the runtime
gate with that one warning. A render that failed keeps what its page said before it failed beside
its `error`, or carries `unread: true` beside it when its page could not be read.

Errors fail the check through the `runtime` gate ([configuration.md](configuration.md#enforcement)),
even when the pixels pass; the row's `pass` stays the pixel verdict. Warnings, long tasks and
`unread` are alerts: they change no exit code.

React logs its development warnings with `console.error`, and only in development builds (a
production build of the same story logs none of them). The React development warnings listed here
are recorded as warnings, with source `react`, so they alert; any other `console.error` still fails.
pxsig recognizes one only by the start of the call's first argument, React's own format string (`%s`
or a value in its place), after React 18's `Warning: ` prefix: a missing or duplicate `key`,
`` `key` is not a prop ``, a props object with `key` spread into JSX; an update or a suspended
resource not wrapped in `act(...)`; an invalid or unknown DOM property, prop, ARIA attribute, event
handler or attribute value (`Received … for a … attribute`), an unsupported style property;
invalid DOM nesting (`validateDOMNesting`, `In HTML, … cannot be a child of`); an input switching
between controlled and uncontrolled, a `value` or `checked` without `onChange`, a `null` `value`;
`Cannot update a component … while rendering a different component`; the `UNSAFE_` lifecycles in
strict mode (the renamed ones React already logs with `console.warn`), `defaultProps` on function
and memo components (React 18.3), `element.ref` and refs on function components; React 18's failed
prop types. The list is `REACT_DEV_WARNINGS` in `packages/pxsig/src/lib/runtime.mjs`. Every other
`console.error`, a `Warning: ` from another library included, React's own messages not on that list
(`Maximum update depth exceeded` among them, on purpose), and every exception and unhandled
rejection stays an error.
`summary.runtimeErrors` counts the rows with an error and `summary.runtimeWarnings` the rows with
warnings only, and `summary.runtimeGate` is the gate's setting the latest check ran with, all
present when any checked row has `runtime`. A check handed to a running server records the gate
`pxsig check` resolved (its flags, environment and config); the server records a gate weaker than
its own only when a person sent it (the CLI's token, which `pxsig check` sends with a person's
`--warn`, or the dashboard link), and a re-check of its own (a watched file, the dashboard)
records the server's setting. The server reads `pxsig.config.json` when it
starts ([server.md](server.md)), so a runtime gate lowered in the config after it started is
recorded as the server's setting until it restarts, while the check exits by its own. The key
covers every row, so a partial re-check's gate stands for the rows an earlier check wrote too.
`check --update` writes no baseline from a render with an error unless the gate is `off` for that
run.

A retry re-renders only entries whose pixels failed, so a passing entry is rendered once and one
error fails it. A retried entry's `runtime` holds its first render's messages and every retry's,
so an error in any of them fails it, a flaky entry's included. A message logged on each render is
counted once per render (two renders: two errors), though the entry still counts once for the
gate.

`summary.md` lists the entries with errors below its table (the first 30, each with its first
error), and its head reads "runtime errors need a fix" when they are the only failures and the
runtime gate is not `off`; the entries with warnings only follow in a collapsed list. In
`junit.xml` an entry whose pixels pass and whose page had an error is a `<failure>`
(`runtime error: …`); the errors of an entry that failed on its pixels, or under the gate `off`,
and every entry's warnings, are its `<system-out>`. With the gate on `warn` the suite carries
`<property name="pxsig.enforcement.runtime" value="warn"/>`. Under warn mode the history line's
`wouldFail` is also true when an entry's first render had an error (it is written before the
retries).

### React analysis

A full check with `--since` / `--changed` that ran the React Compiler (`pxsig react`'s analysis)
adds `react` to `check.json`: `{ summary, alerts, base, backend }`, as in `reports/react.json`; or
`{ "skipped": "off" | "config" | "not-installed" | "failed" }` when it did not run. Without
`--since` / `--changed` the key is absent. Nothing reads it back to decide anything.

### Render counts

With `react.renders` on (the default, [configuration.md](configuration.md#react)), each rendered
row has `renders`, and `summary.renderAlerts` counts the rows React was still committing at capture.
Without counting the field is absent. `renders: null` means no React renderer loaded on the page (a
story with no React); it is written only when counting was asked for (`perf.probe` or
`react.renders` set to `true`, or Measure renders). When counting is only on by default, a page
with no React gives its row neither `renders` nor `perf`, so a project without React sees nothing
new.

```jsonc
"renders": {
  "v": 1,
  "build": "development",       // or "production": React's own build, as it told the hook
  "react": "19.3.1",            // the renderer's version, or null
  "mount": { "commits": 2, "rendered": 37, "mounted": 37 },
  "interaction": { "commits": 1, "rendered": 3 },   // only for an interaction state
  "top": [{ "name": "Button", "renders": 4, "compiled": false }],
  "ms": 12.4,                   // React's render time, development builds only
  "settled": true,              // React had stopped committing at capture
  "at": "2026-11-05T12:00:00.000Z",   // when the check that rendered it ran
  "prev": { "commits": 1, "rendered": 35, "at": "2026-11-04T09:30:00.000Z" }  // the row it replaced
}
```

`mount` counts from the start of the story (a story switch, the page load, or the remount that
can follow a page load, see `packages/pxsig/src/lib/capture/seeded-random.mjs`; when a remount was
due but did not happen, from just before it) to the capture, or to the interaction when there is
one; `interaction` from there to the capture. `rendered` counts the function, class, `forwardRef`
and `memo` components that rendered in those commits,
`mounted` the ones rendered for the first time; both are `null` when the story was too large to
walk (over 200,000 fibers) and only commits were counted. `top` lists at most five components by
renders over the whole capture, `compiled` when React kept a React Compiler memo cache for it.
Counts are deterministic for a deterministic story; `ms` varies with the machine and is never
compared. `settled` is true when React made no commit within 250 ms after its last commit
before the capture: a commit just before it (the answer to an interaction) followed by quiet is
settled; a component that keeps re-rendering (an effect that sets state, a timer) is not. The
check waits at most what is left of those 250 ms, after the capture, so the image is taken at the
same moment as without counting. `settled: false` is an alert, never a failure: it changes no exit
code, gate or JUnit result. `at` is when the check that rendered the entry ran; `prev` holds the
mount counts of the row this one replaced (absent on a first measurement), for "since the last
check in this store": information, never compared. A dashboard check with `renders: true`
(Measure renders, [server.md](server.md#writing)) counts renders also when `react.renders` is off.
`react.renders` is the older name of `perf.probe` ([configuration.md](configuration.md#perf)): an
explicit `false` in either turns both off. `renders` keeps this shape for the readers that know
only it.

### Performance record

With `perf.probe` on (the default, [configuration.md](configuration.md#perf); also with Measure
renders), the hook that counts renders also records, during the render pxsig
takes the screenshot from, each commit and every component that rendered in it. Each render writes
`<store>/renders/latest/<id>.perf.json` beside its PNG (version 1; any older one is removed first),
and its row has `perf`, the summary. Without the probe both are absent; `perf: null` means no React
renderer loaded on the page, written only when counting was asked for, as `renders: null` above.

```jsonc
"perf": {
  "v": 1,
  "counts": {
    "mount": { "commits": 2, "rendered": 37, "mounted": 37, "excess": 0 },  // excess: rendered − mounted
    "interaction": { "commits": 1, "rendered": 3 },   // only for an interaction state
    "unmounted": 1                // components unmounted before the capture
  },
  "settled": true,               // as in renders
  "ms": { "mount": 12.4, "interaction": 1.1 }   // React's render time, development builds only
}
```

The row's counts are taken at the same moments as `renders` (in the same page call as its reads):
`mount` up to the count before the interaction (or before the capture when there is none),
`interaction` from there to the count after it, so they equal `renders`' numbers; a commit between
the last count and the screenshot is in the record's commits and `totals`, not in the row.
`rendered`, `mounted` and `excess` are `null` when the story was too large to walk, and
`unmounted` is `null` when unmounts are unknown (`unmountsUnknown`, below). A probe that met a fiber it could not read stops, and the row is
`{ "v": 1, "counts": null, "settled": …, "broken": true }`. The record:

```jsonc
{
  "v": 1, "build": "development", "react": "19.3.1",
  "window": { "start": 0, "interaction": 410.2, "capture": 690.5, "settled": 412.3 },  // ms since the window's start
  "totals": { "mount": { "commits": 2, "rendered": 37, "mounted": 37, "unmounted": 0, "dur": 9.8 }, … },
  "reads": [{ "t": 400.1, "commits": 2, "rendered": 37, "mounted": 37, "unmounted": 0, "dur": 9.8 }],
  "commits": [{ "t": 412.3, "dur": 3.1, "phase": "mount", "rendered": 12, "mounted": 0, "unmounted": 1 }],
  "components": [{ "name": "NavItem", "ours": null, "instances": 13, "mounts": 13, "unmounts": 0,
    "renders": 26, "self": 1.9, "total": 4.4,
    "why": { "props": 12, "state": 1, "context": 0, "hooks": 1, "parent": 12 },
    "whyKeys": ["items", "active"], "compiled": false }],
  "folded": { "components": 40, "renders": 61, "mounts": 40, "unmounts": 0 },
  "spans": [{ "c": 0, "commit": 1, "start": 410.9, "self": 0.1, "total": 0.3 }],
  "env": { "build": "development", "react": "19.3.1", "samples": 0, "concurrency": 4 }
}
```

- **The window** starts at the story switch, or at the page load; times are ms since then.
  `interaction` is when the interaction started, `capture` when the screenshot was taken, and
  `settled`, when React had settled at capture, the time of its last commit before it.
- **Commits** (at most 500) each have their time, the root's `actualDuration` as `dur` (`null` in
  production builds), the phase (`mount`, `interaction`, or `after` the capture) and the components
  rendered, mounted and unmounted. `totals` sums every commit of each phase, past the cap too.
  `reads` holds the running totals at each count `renders` took: the row's counts.
- **Components**, by name: the 200 with the most self time (development builds) or renders
  (production builds) are listed, the rest summed in `folded`; a name is cut at 120 characters.
  `instances` counts the instances that rendered; `mounts` and `unmounts` their first renders and
  removals (from React's `deletions`, React 18 and later); `self` and `total` sum `selfBaseDuration` and `actualDuration` in ms (`null` in
  production builds). `ours` is `null`: pxsig does not yet tell the project's components from a
  library's.
- **Why** counts each render that was not a first render by its causes, against the component's
  last commit: `props` (a prop changed, shallowly), `state` (a state hook, or a class's state),
  `hooks` (another hook's value; effects are not counted), `context` (a context value it reads),
  else `parent` (its parent rendered it again with equal props). A render can have several causes.
  `whyKeys` lists at most eight changed prop names, each cut at 120 characters. Names only: no
  value is ever read into the record. A prop name is recorded as written: props spread from a data
  object (`<Row {...byId} />`) record that object's keys.
- **Spans** (at most 2,000) are one render each: `c` indexes `components`, `commit` counts the
  commits from the window's start, `start` is React's `actualStartTime` (the commit's time in
  production builds, where `self` and `total` are `null`). The spans of folded components are left
  out.
- **Unmounts unknown.** React 17's fibers have no `deletions`; and once the removed subtrees of one
  window (from the story switch or page load) pass 200,000 fibers in total, the rest are not
  walked: then `unmountsUnknown: true`, and every `unmounted` and
  `unmounts` is `null`, never 0. The other counts stay exact.
- **Limits.** A record is at most 256 KB: past it, spans and then commits are halved, and then the
  last components are folded, until it fits. `truncated: true` says commits or spans were left out
  (the 500 and 2,000 caps, or the size limit); `folded` says components were. `over: true` says the
  story was too large to walk; `broken: true` that the probe stopped.

Nothing reads the record back to decide anything: it changes no exit code, gate or baseline, and
the probe never changes the image.

## 8. Versioning

Each format carries its own version. `scripts/spec-versions.test.mjs` pins the record and container
versions to the Rust constants, the manifest version to its writers, and the exit codes and verdict
states to a list in the test and to the sections above, so none of them changes without that test
changing in the same commit.

| Format                     | Where its version is                                                     | Version                                                                                |
| -------------------------- | ------------------------------------------------------------------------ | -------------------------------------------------------------------------------------- |
| Signature record (spec v1) | `version` (section 1; `SPEC_VERSION`, `record.rs`)                       | 1                                                                                      |
| `.psig` container          | bytes 4..6 and `container` (section 5; `CONTAINER_VERSION`, `psig.rs`)   | 1                                                                                      |
| Manifest                   | `version` (section 6)                                                    | 2                                                                                      |
| Exit codes                 | the table in [Exit codes](#exit-codes) (`advisoryExit` is the project's) | 0, 1, 2, 3                                                                             |
| Verdict states             | the closed list in [Verdicts](#verdicts)                                 | `pass`, `drift`, `changed`, `flaky`, `new`, `error`, `approved`, `rejected`, `skipped` |

**Additive, at the same version.** A change a reader of that version handles by the rules it
already has:

- a new optional key in a JSON object (the record, a `.psig` header, a manifest entry, a run output
  row, a `v` 1 record such as `env`, `masks` or `textDiff`). Readers ignore keys they do not know,
  and a `.psig` writer keeps them (section 5, reading rule 4 and the writing rules);
- a new `.psig` section, which a reader skips by name (reading rule 4);
- a new gate key in what the CLI sends the engine, which an engine that does not know it ignores
  (the project config is not one of these formats: each release's CLI validates its own).

Each one is documented where it is defined, with the release that added it ("0.7.7 and later").

**A new version.** Anything a reader of the current version could misread: removing or renaming a
key or section, changing a value's type, unit or meaning, making an optional key required, or a
new value of a key a reader must understand (`encryption`, which the engine and pxsig's JS reader,
`lib/psig.mjs`, refuse unless `none`;
`config.channels`, `config.encoding` and `config.alphaFlatten`, which readers today do not check, so
a new value would be misread rather than refused). A reader refuses a version it does not know (the
record's `version`, reading rule 1).

**Exit codes and verdict states** have no version number of their own: callers branch on them,
so adding, removing or changing the meaning of one is a breaking change, listed under "Breaking
changes" in the changelog (changelog.d/README.md).

A change to what the gate decides (a new rule, or a changed default) changes no format: the record,
the container and the manifest are read the same way. It is a behaviour change, listed under
"Behaviour changes" with its "To update:" line, as the color rule was in 0.7.7.

**Not a public format: what the engine and the CLI exchange.** The rows the engine hands the CLI
(the `pxsig` binary's batch output and its serve protocol), and anything else the two pass each
other, are an internal protocol between components that ship together in one release: the CLI and
`@pxsig/cli-<platform>-<arch>` always carry the same version. A key can become required there
without a new version of any format above; what holds the two together is the version check, not
the rules of this section. An engine older than the CLI (a stale `PXSIG_BIN`, a platform package
left behind) is the `engine-old` setup problem ([integrity.md](integrity.md#setup-problems)), and
the CLI refuses a compared row an engine without the color rule wrote (no `color` key) instead of
recording its verdict ([The color rule](#the-color-rule)). What the CLI writes from those rows
(section 7) is the public format.
