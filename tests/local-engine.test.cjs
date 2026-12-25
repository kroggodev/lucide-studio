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
  for (const label of ["Thin", "Medium", "Thick", "Pixels", "More"]) assert.ok(html.includes(label));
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

const { createVariantSession, CORNER_PLACEMENTS, CORNER_CLEARANCE } = require("../src/lib/variants.ts");
const { VARIANT_MODIFIERS } = require("../src/lib/variant-modifiers.ts");
const { getNodes } = require("../src/lib/get-paths.ts");
const { pathToPoints } = require("../src/lib/path-to-points.ts");
const rectFixture = svg('<rect x="3" y="3" width="18" height="18" rx="3"/><path d="M7 10h10"/><path d="M7 14h6"/>');
const framed = svg('<rect x="3" y="3" width="18" height="18" rx="3"/>');
const byModifier = (variants, modifier) => variants.find(variant => variant.modifier === modifier);
const distance = (p, center) => Math.hypot(p.x-center.x,p.y-center.y);

test("50 independent modifier templates are valid, unique and compact", () => {
  assert.equal(VARIANT_MODIFIERS.length, 50);
  assert.equal(new Set(VARIANT_MODIFIERS.map(m => m.id)).size, VARIANT_MODIFIERS.length);
  for (const m of VARIANT_MODIFIERS) {
    const paths = getPaths(svg(m.paths.map(d => `<path d="${d}"/>`).join("")));
    assert.ok(paths.length > 0, m.id);
    for (const path of paths) {
      for (const point of pathToPoints(path, 0.1)) {
        assert.ok(distance(point, {x:0,y:0}) <= 4.5, `${m.id} exceeds modifier footprint: ${JSON.stringify(point)}`);
      }
    }
  }
});
test("More recognizes a real enclosing frame and replaces interior artwork", () => {
  const session = createVariantSession(rectFixture);
  assert.equal(session.center.length, 50);
  const plus = byModifier(session.center, "plus");
  const nodes = getNodes(plus.svg);
  assert.equal(nodes.filter(n => n.name === "rect").length, 1);
  assert.equal(nodes.filter(n => n.name === "path").length, 2);
  assert.ok(nodes.some(n => n.attributes.d === "M9 12H15"));
  assert.ok(nodes.some(n => n.attributes.d === "M12 9V15"));
  assert.equal(session.source, rectFixture);
});
test("More only offers centered replacement when an enclosing outline exists", () => {
  assert.equal(createVariantSession(svg('<path d="M3 12H21"/><path d="M12 3V21"/>')).center.length, 0);
  assert.equal(createVariantSession(svg('<path d="M3 3H21V21H3"/>')).center.length, 0);
  assert.equal(createVariantSession(svg('<circle cx="12" cy="12" r="9"/><path d="M10 10h4"/>')).center.length, 50);
  assert.equal(createVariantSession(svg('<polygon points="3 3 21 3 21 21 3 21"/><path d="M10 10h4"/>')).center.length,50);
  assert.equal(createVariantSession(svg('<circle cx="12" cy="12" r="5"/>')).center.length,0);
});
test("corner variants use true path cuts, preserve distant geometry, and reuse one native request", async () => {
  const session = createVariantSession(rectFixture);
  let requests = 0;
  const previousFetch = global.fetch;
  global.fetch = (url, init) => { requests++; return previousFetch(url,init); };
  try {
    const promise = session.corner("bottom-right");
    assert.equal(session.corner("bottom-right"), promise);
    const variants = await promise;
    assert.equal(variants.length, 50);
    assert.equal(requests, 1);
    const dot = byModifier(variants, "dot");
    const paths = getPaths(dot.svg);
    assert.ok(paths.some(p => near(p.prev.y,10) && near(p.next.y,10) && near(p.prev.x,7) && near(p.next.x,17)), "untouched interior should remain exact");
    const anchor = {x:18,y:18};
    const basePaths = paths.filter(p => !(distance(p.prev,anchor)<0.1 && distance(p.next,anchor)<0.1));
    assert.ok(basePaths.length >= 4);
    assert.ok(basePaths.some(p => p.type === "curve" || p.type === "arc"));
    for (const p of basePaths)
      for (const point of pathToPoints(p,0.1))
        assert.ok(distance(point,anchor) >= CORNER_CLEARANCE - 0.08, JSON.stringify(point));
    for (const variant of variants) {
      assert.ok(variant.svg.includes('stroke-width="2"'));
      assert.ok(!/<(?:mask|clipPath|image|use)\b|transform=/.test(variant.svg));
      assert.ok(getPaths(variant.svg).length > basePaths.length);
    }
    await session.corner("bottom-right");
    assert.equal(requests, 1, "reopening same position must not run Inkscape again");
  } finally { global.fetch = previousFetch; }
});
test("four corner positions plus a center generate 250 unique variants around one framed icon", async () => {
  const session = createVariantSession(framed);
  const groups = await Promise.all(CORNER_PLACEMENTS.map(p => session.corner(p)));
  const all = [...groups.flat(), ...session.center];
  assert.equal(all.length, 250);
  assert.equal(new Set(all.map(v => v.id)).size, 250);
  assert.equal(new Set(all.map(v => v.svg)).size, 250);
  const expected = {
    "bottom-right": [18,18], "bottom-left": [6,18], "top-right": [18,6], "top-left": [6,6],
  };
  for (const [i, variants] of groups.entries()) {
    const [x,y] = expected[CORNER_PLACEMENTS[i]];
    const plus = byModifier(variants,"plus");
    const paths = getPaths(plus.svg);
    assert.ok(paths.some(p => near(p.prev.x,x-3) && near(p.next.x,x+3) && near(p.prev.y,y) && near(p.next.y,y)));
    assert.ok(paths.some(p => near(p.prev.x,x) && near(p.next.x,x) && near(p.prev.y,y-3) && near(p.next.y,y+3)));
  }
});
test("More also includes the real Offify result and does not change the source", async () => {
  const session = createVariantSession(rectFixture);
  const variant = await session.off();
  assert.equal(variant.placement,"off");
  assert.notEqual(variant.svg,session.source);
  assert.ok(getPaths(variant.svg).some(p => near(p.prev.x,2) && near(p.prev.y,2) && near(p.next.x,22) && near(p.next.y,22)));
  assert.equal(session.source,rectFixture);
});
test("More avoids a corner modifier that would entirely replace the original", async () => {
  const session = createVariantSession(svg('<circle cx="18" cy="18" r="2"/>'));
  assert.equal((await session.corner("bottom-right")).length,0);
  assert.equal((await session.corner("top-left")).length,50);
});
test("More handles circular and Bézier geometry without permanent masks", async () => {
  const input = svg('<circle cx="12" cy="12" r="9"/><path d="M4 5C6 24 20 2 21 21"/>');
  const variants = await createVariantSession(input).corner("bottom-right");
  assert.equal(variants.length,50);
  const dot = byModifier(variants,"dot");
  const paths = getPaths(dot.svg);
  assert.ok(paths.some(p => p.type === "curve" || p.type === "arc"));
  for (const p of paths) {
    if (distance(p.prev,{x:18,y:18})<0.1 && distance(p.next,{x:18,y:18})<0.1) continue;
    for (const point of pathToPoints(p,0.1))
      assert.ok(distance(point,{x:18,y:18})>=CORNER_CLEARANCE-0.08, JSON.stringify(point));
  }
});
test("More supports rectangular canvases and rejects invalid or empty sources", async () => {
  const source = svg('<rect x="3" y="3" width="26" height="18" rx="3"/>',32,24);
  const session = createVariantSession(source);
  const plus = byModifier(await session.corner("bottom-right"),"plus");
  assert.ok(plus.svg.includes('viewBox="0 0 32 24"'));
  assert.ok(getPaths(plus.svg).some(p=>near(p.prev.x,23)&&near(p.next.x,29)&&near(p.prev.y,18)&&near(p.next.y,18)));
  assert.throws(()=>createVariantSession(svg("")),/Draw an icon/);
  assert.throws(()=>createVariantSession(svg('<path d="M2 2H6"/>',8,8)),/16/);
});
test("variant preview renders the generated paths and keeps display stroke separate", () => {
  const React = require("react");
  const { renderToStaticMarkup } = require("react-dom/server");
  const { VariantPreview, MoreVariants } = require("../src/components/MoreVariants.tsx");
  const variant = byModifier(createVariantSession(rectFixture).center,"plus");
  for (const weight of [1,2,3]) {
    const html=renderToStaticMarkup(React.createElement(VariantPreview,{svg:variant.svg,weight}));
    assert.ok(html.includes(`stroke-width="${weight}"`));
    assert.ok(html.includes('d="M9 12H15"'));
    assert.ok(html.includes('rx="3"'));
  }
  assert.ok(variant.svg.includes('stroke-width="2"'));
  const trigger=renderToStaticMarkup(React.createElement(MoreVariants,{value:rectFixture,onApply:()=>{}}));
  assert.ok(trigger.includes("More"));
  assert.ok(trigger.includes('aria-haspopup="dialog"'));
});
test("More does not invoke Inkscape for a corner with no intersecting geometry", async () => {
  const session=createVariantSession(svg('<path d="M2 3H8"/>'));
  const previousFetch=global.fetch;
  global.fetch=()=>{ throw new Error("Unexpected native conversion"); };
  try {
    assert.equal((await session.corner("bottom-right")).length,50);
  } finally { global.fetch=previousFetch; }
});
test("More reports a native error without changing the original and allows retry", async () => {
  const session=createVariantSession(rectFixture);
  const previousFetch=global.fetch;
  global.fetch=async()=>new Response(JSON.stringify({message:"Engine temporarily unavailable"}),{status:503,headers:{"content-type":"application/json"}});
  try {
    await assert.rejects(session.corner("bottom-right"),/Engine temporarily unavailable/);
    assert.equal(session.source,rectFixture);
  } finally { global.fetch=previousFetch; }
  assert.equal((await session.corner("bottom-right")).length,50);
});
