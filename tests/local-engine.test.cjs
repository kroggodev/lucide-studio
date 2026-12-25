require("./register-typescript.cjs");
const { test, before, after } = require("node:test");
const assert = require("node:assert/strict");
const { spawn } = require("node:child_process");
const { once } = require("node:events");
const { createServer } = require("node:net");
const { format } = require("../src/lib/format.ts");
const { getPaths } = require("../src/lib/get-paths.ts");
const { offify } = require("../src/lib/offify.ts");
const { cut } = require("../src/lib/cut.ts");
const { cutOut } = require("../src/lib/cut-out.ts");

let processServer, origin;
const nativeFetch = global.fetch;
const CUT = "select-all,path-cut";
const MASK = "select-by-selector:.mask,object-stroke-to-path,path-combine,select-all,path-cut";
const svg = (body, w = 24, h = 24) => format(`<svg width="${w}" height="${h}">${body}</svg>`);
const near = (a, b, tolerance = 0.035) => Math.abs(a-b) < tolerance;
const horizontal = (paths) => paths.filter(p => near(p.prev.y, 12) && near(p.next.y, 12));
const endpoints = (paths) => paths.flatMap(p => [p.prev.x, p.next.x]);
const api = (actions, body, options = {}) => nativeFetch(
  origin + "/api/convert-svg?actions=" + encodeURIComponent(actions),
  { method: "POST", body, ...options });

before(async () => {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  origin = "http://127.0.0.1:" + port;
  processServer = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1" }, stdio: ["ignore", "pipe", "pipe"],
  });
  let logs = "";
  processServer.stdout.on("data", chunk => logs += chunk);
  processServer.stderr.on("data", chunk => logs += chunk);
  for (let i = 0; i < 100; i++) {
    try {
      const res = await nativeFetch(origin);
      if (res.ok) break;
    } catch {}
    if (i === 99 || processServer.exitCode !== null) throw new Error("Next server unavailable: " + logs);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  // Browser helpers normally send to a same-origin relative URL.
  global.fetch = (url, init) => nativeFetch(new URL(url, origin), init);
});
after(async () => {
  global.fetch = nativeFetch;
  if (processServer && processServer.exitCode === null) {
    processServer.kill();
    await once(processServer, "exit");
  }
});
test("local editor is available without GitHub credentials", async () => {
  const html = await nativeFetch(origin).then(res => res.text());
  for (const label of ["Thin", "Medium", "Thick", "Pixels"]) assert.ok(html.includes(label));
  assert.ok(html.includes('stroke-width="2"'));
  assert.ok(html.includes('aria-pressed="true"'));
  assert.ok(!html.includes("analytics.lucide.dev"));
  assert.ok(!html.includes("fonts.googleapis.com"));
});
test("native Inkscape produces the three expected raw fragments", async () => {
  const input = svg('<path d="M3 12h18"/><path d="M5.656 0 24 18.344V24L0 0z" id="mask"/>');
  const res = await api(CUT, input);
  assert.equal(res.status, 200);
  const paths = horizontal(getPaths(format(await res.text())));
  assert.equal(paths.length, 3);
  assert.ok(endpoints(paths).some(x => near(x, 17.656)));
});
test("Offify removes the strip and adds the diagonal, leaving editable paths", async () => {
  const paths = getPaths(await offify(svg('<path d="M3 12h18"/>')));
  const lines = horizontal(paths);
  assert.equal(lines.length, 2);
  assert.ok(endpoints(lines).some(x => near(x, 12)));
  assert.ok(endpoints(lines).some(x => near(x, 17.657)));
  assert.ok(paths.some(p => near(p.prev.x,2) && near(p.prev.y,2) && near(p.next.x,22) && near(p.next.y,22)));
});
test("Offify processes round and curved icon geometry", async () => {
  const result = await offify(svg('<circle cx="12" cy="12" r="9"/><path d="M3 15C5 3 19 21 21 9"/>'));
  const paths = getPaths(result);
  assert.ok(paths.length >= 3);
  assert.ok(paths.some(p => p.type === "arc" || p.type === "curve"));
  assert.ok(!result.includes("<mask"));
  assert.ok(!result.includes("NaN"));
});
test("Offify handles rectangular canvases", async () => {
  const result = await offify(svg('<path d="M3 12h26"/>', 32, 24));
  assert.ok(result.includes('viewBox="0 0 32 24"'));
  assert.ok(getPaths(result).some(p => near(p.prev.x,2) && near(p.prev.y,2) && near(p.next.x,30) && near(p.next.y,22)));
});
test("Cut splits a crossing without deleting the original geometry", async () => {
  const input = svg('<path d="M3 12h18"/><path d="M12 3v18"/>');
  const selected = getPaths(input).filter(p => near(p.prev.x,12) && near(p.next.x,12));
  const result = await cut(input, selected);
  const paths = getPaths(result);
  const lines = horizontal(paths);
  assert.equal(lines.length, 3);
  assert.ok(endpoints(lines).some(x => near(x,12)));
  assert.ok(paths.some(p => near(p.prev.x,12) && near(p.next.x,12) && near(p.prev.y,3) && near(p.next.y,21)));
});
test("Cutout removes the 8-unit zone while retaining its cutter", async () => {
  const input = svg('<path d="M3 12h18"/><path d="M12 3v18"/>');
  const selected = getPaths(input).filter(p => near(p.prev.x,12) && near(p.next.x,12));
  const lines = horizontal(getPaths(await cutOut(input, selected)));
  assert.equal(lines.length, 2);
  assert.ok(endpoints(lines).some(x => near(x,8)));
  assert.ok(endpoints(lines).some(x => near(x,16)));
});
test("Cutout with multiple cutters preserves both, without duplicate selection", async () => {
  const input = svg('<path d="M2 12h20"/><path d="M7 3v18"/><path d="M17 3v18"/>');
  const selected = getPaths(input).filter(p => near(p.prev.x,p.next.x));
  const result = getPaths(await cutOut(input, selected));
  const vertical = result.filter(p => near(p.prev.x,p.next.x));
  assert.equal(vertical.length,2);
  assert.ok(vertical.some(p => near(p.prev.x,7)));
  assert.ok(vertical.some(p => near(p.prev.x,17)));
});
test("rejects arbitrary native actions", async () => {
  const result = await api("file-open:/etc/passwd", svg('<path d="M3 12h18"/>'));
  assert.equal(result.status,400);
});
test("rejects non-path markup and external resources", async () => {
  const result = await api(CUT, '<svg width="24" height="24"><image href="https://example.com/image.svg"/></svg>');
  assert.equal(result.status,400);
});
test("rejects cross-origin requests", async () => {
  const result = await api(CUT, svg('<path d="M3 12h18"/>'), { headers: { Origin: "https://example.com" } });
  assert.equal(result.status,403);
});
test("rejects oversized request bodies", async () => {
  assert.equal((await api(CUT, "x".repeat(65537))).status,413);
});
test("all vector preview widths keep the same geometry and colors", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { SvgPreview } = require("../src/components/SvgPreview.tsx");
  const source = svg('<path d="M3 12h18"/>');
  const paths = getPaths(source);
  for (const width of [1,2,3]) {
    const html = renderToStaticMarkup(React.createElement(SvgPreview, { src: paths, strokeWidth: width }));
    assert.ok(html.startsWith("<svg"));
    assert.ok(html.split(">")[0].includes(`stroke-width="${width}"`));
    assert.ok(html.includes('svg-preview-colored-path-group'));
    assert.ok(html.includes(paths[0].d));
  }
  assert.ok(source.includes('stroke-width="2"'));
});
