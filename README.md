# Lucide Studio — local development

This fork's editor, stroke previews and native SVG operations run on your own computer. No external conversion hook or GitHub sign-in is needed for local editing.

## Requirements

- Node.js 22 or newer (tested on Node.js 24).
- pnpm 10 (the lockfile uses pnpm 10).
- Inkscape 1.4 installed on the machine running Next.js. See [Inkscape downloads](https://inkscape.org/release/).

### Windows

Install Inkscape once using its official installer. The local engine looks for it in PATH and in the default Program Files installation. If it is installed elsewhere, create `.env.local` with an absolute binary path, e.g.:

```dotenv
INKSCAPE_PATH="C:/Program Files/Inkscape/bin/inkscape.com"
```

On macOS the application bundle's default executable is also detected. On Linux, ensure `inkscape --version` works or set `INKSCAPE_PATH`.

## Run locally

```bash
pnpm install --frozen-lockfile
pnpm dev
```

Open http://127.0.0.1:3000. Initial Node dependencies and Inkscape require a download; once installed, the editor, previews and SVG operations run without internet.

Production build and local automated tests:

```bash
pnpm build
pnpm test:local
pnpm start
```

Tests start an isolated local Next.js server automatically and require Inkscape. They check real vector outputs, rectangular and curved icons, multi-selection, request validation and preview markup.

## Editor controls

- **Edit → Offify** creates an editable slashed variant from the current icon. Undo restores the original.
- Select one or more paths in the colored grid and right-click: **Cut** splits the intersecting geometry, **Cutout** removes the surrounding region while retaining the selection.
- The preview controls show **Thin** (1 px), **Medium** (2 px), **Thick** (3 px) and **Pixels** (a 1:1 raster enlarged without smoothing). These are display settings only; the exported SVG remains at its original 2 px stroke. Switch back to a vector mode to edit the colored paths.

## Architecture and safety

The editor sends a flat SVG containing only geometry paths to the same-origin `/api/convert-svg` route. Next.js invokes the installed Inkscape CLI without a shell, using an allowlist of the three supported actions, bounded SVG input, isolated temporary files, a process timeout and controlled concurrency. The development and production commands listen on loopback only. This is a single-user local engine, not an authenticated public conversion API; do not publish or reverse-proxy it to the internet.

The built-in GitHub contribution and remote sharing integrations remain optional and require network access and appropriate configuration. The external analytics and build-time Google font request were removed. The previous `HOOK_URL` and `HOOK_SIGNATURE` settings are no longer needed.

The automatic **More** gallery is not yet implemented.
