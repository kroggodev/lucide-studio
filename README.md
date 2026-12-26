# Lucide Studio — local development

This fork's editor, stroke previews and SVG operations run inside your browser. No external conversion hook or GitHub sign-in is needed for local editing.

## Requirements

- Node.js 22 or newer (tested on Node.js 24).
- pnpm 10 (the lockfile uses pnpm 10).
- **No Inkscape installation, local conversion API, or external SVG service required.**

## Run locally

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open http://127.0.0.1:3000. Initial Node dependencies require a download; once installed, the editor, previews and SVG operations run without internet.

Production build and local automated tests:

```bash
pnpm build
pnpm test:local
pnpm start
```

Tests start an isolated local Next.js server automatically. They check vector geometry, rectangular and curved icons, multi-selection, preview markup, and operation without network or Inkscape. For daily editing, use the production build (`pnpm start`) rather than leaving the development watcher running.

An optional reference test compares output against an installed Inkscape CLI; on Linux/macOS use `TEST_INKSCAPE=1 pnpm test:local`, or on PowerShell set `$env:TEST_INKSCAPE='1'` before running the tests. The reference test is skipped by default.

## Editor controls

- **Edit → Offify** creates an editable slashed variant from the current icon. Undo restores the original.
- Select one or more paths in the colored grid and right-click: **Cut** splits the intersecting geometry, **Cutout** removes the surrounding region while retaining the selection.
- The preview controls show **Thin** (1 px), **Medium** (2 px), **Thick** (3 px) and **Pixels** (a 1:1 raster enlarged without smoothing). These are display settings only; the exported SVG remains at its original 2 px stroke. Switch back to a vector mode to edit the colored paths.

## Architecture and safety

The geometry engine is implemented in TypeScript and bundled with the editor. Line/strip, line/circle and line/capsule intersections are calculated analytically. Curves are subdivided adaptively to locate intersections, then sliced using their original Bézier control points or elliptical arc parameters. Unaffected SVG primitives are preserved. For curved cuts, the sampling tolerance is 0.0005 SVG units (0.0001 for the thin cutter); tangencies closer than numerical tolerance may be treated as touching rather than cutting. Results are editable vector elements, not intersected raster images or permanent masks.

The former server-side conversion endpoint and child processes have been removed. No extra runtime dependencies were added. The editor still runs in Next.js on Node.js, with GPU rendering available through the browser as usual.

The built-in GitHub contribution and remote sharing integrations remain optional and require network access and appropriate configuration. The external analytics and build-time Google font request were removed. The previous `HOOK_URL` and `HOOK_SIGNATURE` settings are no longer needed.

## More — automatic variants

Open **More** beside the preview. The gallery has 50 compact modifiers grouped into states, navigation, media and symbols, plus the independently generated Off variant.

- **Automatic** presents bottom-right modifiers and centered alternatives when the source has a suitable closed enclosing outline.
- Choose any of the four corners or **Center** independently, search by modifier name, filter by category and compare 1, 2 or 3 px stroke previews.
- Select a result and press **Use variant** to put it in the editable source, or **Copy SVG** without changing the source. The original is available via Undo.
- The corner engine uses one circular exclusion cut per position (when needed), preserves geometry outside that zone and reuses the cut for all 50 templates. Centered variants preserve the surrounding outline and replace its interior artwork. Up to 250 combinations plus Off are available per icon. Smaller or open icons may have fewer applicable placements.
- The generated SVGs contain real, editable paths and shapes, never an overlay, clipping mask or raster image. The standard export stroke is 2 px regardless of preview mode. The engine currently supports 16–256 px canvases and up to 512 source segments; the clearance is intentionally conservative to prevent collisions.

No dependency on the online Lucide Studio variant generator is used. All SVG geometry operations execute in the browser; the Next.js server does not perform conversions.
