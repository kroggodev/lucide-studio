import { NextResponse } from "next/server";
import { ConversionError, convertWithInkscape, MAX_SVG_BYTES } from "@/lib/server/local-inkscape";

export const runtime = "nodejs";
const loopback = /^(localhost|127\.0\.0\.1|\[::1\])(?::\d+)?$/i;

async function readSvg(request: Request): Promise<string> {
  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > MAX_SVG_BYTES) throw new ConversionError("SVG exceeds the 64 KB limit.", 413);
  const reader = request.body?.getReader();
  if (!reader) throw new ConversionError("Missing SVG.");
  const chunks: Uint8Array[] = [];
  let bytes = 0;
  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      bytes += value.byteLength;
      if (bytes > MAX_SVG_BYTES) {
        await reader.cancel();
        throw new ConversionError("SVG exceeds the 64 KB limit.", 413);
      }
      chunks.push(value);
    }
  } finally {
    reader.releaseLock();
  }
  return Buffer.concat(chunks).toString("utf8");
}

export async function POST(request: Request) {
  try {
    const host = request.headers.get("host") ?? "";
    const origin = request.headers.get("origin");
    if (!loopback.test(host) ||
      (origin !== null && origin !== `http://${host}` && origin !== `https://${host}`) ||
      ["cross-site", "same-site"].includes(request.headers.get("sec-fetch-site") ?? "")) {
      throw new ConversionError("The SVG engine is available only from this local Studio.", 403);
    }
    const svg = await readSvg(request);
    const output = await convertWithInkscape(svg, new URL(request.url).searchParams.get("actions"));
    return new NextResponse(output, {
      headers: { "Content-Type": "image/svg+xml; charset=utf-8", "Cache-Control": "no-store",
        "X-Content-Type-Options": "nosniff", "Content-Security-Policy": "default-src 'none'; sandbox" },
    });
  } catch (err) {
    const error = err instanceof ConversionError ? err : new ConversionError("SVG conversion failed.", 500);
    return NextResponse.json({ message: error.message }, { status: error.status });
  }
}
