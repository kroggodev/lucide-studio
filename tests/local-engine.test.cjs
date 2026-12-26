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
const svg = (body, w = 24, h = 24) => format(`<svg width="${w}" height="${h}">${body}</svg>`);
const near = (a, b, tolerance = 0.035) => Math.abs(a-b) < tolerance;
const horizontal = (paths) => paths.filter(p => near(p.prev.y, 12) && near(p.next.y, 12));
const endpoints = (paths) => paths.flatMap(p => [p.prev.x, p.next.x]);
before(async () => {
  const socket = createServer();
  socket.listen(0, "127.0.0.1");
  await once(socket, "listening");
  const port = socket.address().port;
  await new Promise(resolve => socket.close(resolve));
  origin = "http://127.0.0.1:" + port;
  processServer = spawn(process.execPath, [require.resolve("next/dist/bin/next"), "start", "--hostname", "127.0.0.1", "--port", String(port)], {
    env: { ...process.env, NEXT_TELEMETRY_DISABLED: "1", INKSCAPE_PATH: "/nonexistent/inkscape" }, stdio: ["ignore", "pipe", "pipe"],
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
test("the former conversion endpoint is not exposed", async () => {
  const response = await nativeFetch(origin + "/api/convert-svg", { method: "POST", body: svg('<path d="M3 12h18"/>') });
  assert.ok(!response.headers.get("content-type")?.includes("image/svg+xml"));
  assert.ok(!Object.hasOwn(require("../.next/server/app-paths-manifest.json"), "/api/convert-svg/route"));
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
test("corner variants use true path cuts, preserve distant geometry, and reuse one browser-local calculation", async () => {
  const session = createVariantSession(rectFixture);
  let requests = 0;
  const previousFetch = global.fetch;
  global.fetch = (url, init) => { requests++; return previousFetch(url,init); };
  try {
    const promise = session.corner("bottom-right");
    assert.equal(session.corner("bottom-right"), promise);
    const variants = await promise;
    assert.equal(variants.length, 50);
    assert.equal(requests, 0);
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
    assert.equal(requests, 0, "no conversion request should be needed");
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
test("all operations work without network or Inkscape", async () => {
  const previousFetch = global.fetch;
  global.fetch = () => { throw new Error("Network disabled"); };
  const previousPath = process.env.INKSCAPE_PATH;
  process.env.INKSCAPE_PATH = "/nonexistent/inkscape";
  try {
    const source = svg('<path d="M3 12h18"/><path d="M12 3v18"/>');
    const selected = getPaths(source).filter(p => p.prev.x === p.next.x);
    assert.equal(horizontal(getPaths(await cut(source, selected))).length,3);
    assert.equal(horizontal(getPaths(await cutOut(source, selected))).length,2);
    assert.notEqual(await offify(source),source);
    const session = createVariantSession(rectFixture);
    const results = await Promise.all(CORNER_PLACEMENTS.map(p => session.corner(p)));
    assert.equal(results.flat().length + session.center.length,250);
    assert.equal((await session.off()).placement,"off");
    assert.equal(session.source,rectFixture);
  } finally {
    global.fetch = previousFetch;
    if (previousPath === undefined) delete process.env.INKSCAPE_PATH;
    else process.env.INKSCAPE_PATH = previousPath;
  }
});
const { circleRegion, stripRegion, corridorRegion, slicePath, unchanged } = require("../src/lib/vector-geometry.ts");
const one = d => getPaths(svg(`<path d="${d}"/>`))[0];

test("analytic line cuts meet the circle boundary, tangent paths stay intact", () => {
  const region = circleRegion({x:12,y:12},4);
  const pieces = slicePath(one("M2 12H22"),region);
  assert.equal(pieces.length,2);
  assert.equal(pieces[0].b.x,8);
  assert.equal(pieces[1].a.x,16);
  assert.ok(unchanged(slicePath(one("M2 8H22"),region)));
  assert.deepEqual(slicePath(one("M10 12H14"),region),[]);
});
test("circle and strip intersections preserve the exact arc type", () => {
  const pieces = slicePath(one("M3 12A9 9 0 0 1 21 12"),stripRegion({x:10,y:0},{x:1,y:0},4));
  assert.equal(pieces.length,2);
  for (const p of pieces) assert.match(p.command,/^A9 9 0 0 1 /);
  assert.ok(near(pieces[0].b.x,10,0.001));
  assert.ok(near(pieces[1].a.x,14,0.001));
  assert.ok(unchanged(slicePath(one("M3 12A9 9 0 0 1 21 12"),circleRegion({x:12,y:12},9))));
});
test("rotated elliptical arcs maintain their radii and rotation", () => {
  const path = one("M3 12A11 8 30 0 1 21 12");
  const pieces = slicePath(path,stripRegion({x:10,y:0},{x:1,y:0},4));
  assert.equal(pieces.length,2);
  for (const p of pieces) assert.match(p.command,/^A11 8 30 0 1 /);
  assert.ok(near(pieces[0].b.x,10,0.001));
  assert.ok(near(pieces[1].a.x,14,0.001));
});
test("cut cubic fragments retain their parametric geometry and controls", () => {
  const curve=one("M2 12C8 0 16 24 22 12");
  const pieces=slicePath(curve,stripRegion({x:10,y:0},{x:1,y:0},4));
  assert.equal(pieces.length,2);
  assert.ok(pieces.every(p=>p.command.startsWith("C")));
  assert.ok(near(pieces[0].b.x,10,0.001));
  assert.ok(near(pieces[1].a.x,14,0.001));
  const check = (t) => ({
    x:(1-t)**3*2+3*(1-t)**2*t*8+3*(1-t)*t*t*16+t**3*22,
    y:(1-t)**3*12+3*(1-t)*t*t*24+t**3*12
  });
  for (const piece of pieces){
    for (const [t,p] of [[piece.start,piece.a],[piece.end,piece.b]]) {
      assert.ok(distance(check(t),p)<1e-7);
    }
  }
});
test("thin cuts split a curve precisely and keep all material", () => {
  const base = one("M2 12C8 2 16 22 22 12");
  const cutter = one("M12 2V22");
  const pieces = slicePath(base,corridorRegion([cutter],0.005),"split");
  assert.equal(pieces.length,3);
  assert.ok(near(pieces[0].b.x,11.995,0.0005));
  assert.ok(near(pieces[1].b.x,12.005,0.0005));
  assert.equal(pieces[0].start,0);
  assert.equal(pieces.at(-1).end,1);
  for(let i=1;i<pieces.length;i++) assert.ok(distance(pieces[i-1].b,pieces[i].a)<1e-8);
});
test("round corridor end caps cut the correct region for curved selections", () => {
  const base=one("M2 5H22");
  const cutter=one("M12 8V20");
  const pieces=slicePath(base,corridorRegion([cutter],4));
  assert.equal(pieces.length,2);
  assert.ok(near(pieces[0].b.x,12-Math.sqrt(7),1e-5));
  assert.ok(near(pieces[1].a.x,12+Math.sqrt(7),1e-5));
  const curved=one("M3 12Q12 0 21 12");
  const across=one("M12 2V22");
  const result=slicePath(across,corridorRegion([curved],4));
  assert.ok(result.length>=1);
  assert.ok(result.some(p=>near(p.a.y,10,0.002)));
});
test("unaffected primitives stay editable and polygon closure is represented", async () => {
  const source=svg('<circle cx="4" cy="20" r="2"/><polygon points="3 3 21 3 21 21"/><path d="M3 12h18"/>');
  assert.equal(getPaths(source).filter(p=>p.c.name==="polygon").length,3);
  const nodes=getNodes(await offify(source));
  assert.ok(nodes.some(n=>n.name==="circle"&&n.attributes.cx==="4"&&n.attributes.cy==="20"));
  assert.ok(nodes.some(n=>n.name==="path"));
});
test("smooth quadratic shorthand converts to the exact equivalent cubic", () => {
  const paths=getPaths(svg('<path d="M0 0Q3 6 6 0T12 0T18 0"/>'));
  assert.deepEqual(paths.map(p=>[p.cp1,p.cp2]),[
    [{x:2,y:4},{x:4,y:4}],
    [{x:8,y:-4},{x:10,y:-4}],
    [{x:14,y:4},{x:16,y:4}],
  ]);
});
test("a cut with selected and unselected segments in the same node keeps the selected geometry", async () => {
  const source=svg('<path d="M2 12H22V22H12V3"/>');
  const paths=getPaths(source);
  const selected=[paths.at(-1)];
  const result=getPaths(await cutOut(source,selected));
  assert.ok(result.some(p=>p.prev.x===12&&p.prev.y===22&&p.next.x===12&&p.next.y===3));
  assert.ok(result.some(p=>p.type==="line"&&near(p.next.x,8)&&near(p.next.y,12)));
});

test("optional Inkscape reference: Offify, Cutout and corner boundary coordinates agree", {skip: process.env.TEST_INKSCAPE !== "1"}, async (t) => {
  const reference=require("./native-reference.cjs");
  const base=svg('<path d="M3 12H21"/>');
  const ref=await reference(svg('<path d="M3 12H21"/><path d="M5.656854 0 24 18.343146V24L0 0Z"/>'));
  const expected=endpoints(horizontal(getPaths(format(ref))));
  const actual=endpoints(horizontal(getPaths(await offify(base))));
  assert.equal(horizontal(getPaths(format(ref))).length,3);
  assert.ok(actual.every(x=>expected.some(y=>near(x,y,0.02))));
  // The previous Cutout implementation used an 8-unit round-capped stroke.
  const crossing=svg('<path d="M3 12H21"/><path d="M12 3V21"/>');
  const selected=getPaths(crossing).filter(p=>p.prev.x===p.next.x);
  const ref2=await reference('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="black"><path d="M3 12H21"/><path d="M12 3V21" class="mask" stroke-width="8" stroke-linecap="round"/></svg>',
    "select-by-selector:.mask;object-stroke-to-path;path-combine;select-all;path-cut");
  const expected2=endpoints(horizontal(getPaths(format(ref2))));
  const actual2=endpoints(horizontal(getPaths(await cutOut(crossing,selected))));
  assert.ok(actual2.every(x=>expected2.some(y=>near(x,y,0.02))));
  // Circular exclusion against a line, a cubic and an elliptical arc.
  const region=circleRegion({x:18,y:18},7.5);
  const curves='<path d="M3 18H23 M3 9C9 26 16 7 23 22 M3 12A10 8 30 0 0 23 12"/>';
  const curveSvg=svg(curves);
  const ref3=await reference('<svg xmlns="http://www.w3.org/2000/svg" width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="black">'+curves+'<path d="M10.5 18A7.5 7.5 0 1 1 25.5 18A7.5 7.5 0 1 1 10.5 18Z"/></svg>');
  const nativePaths=getPaths(format(ref3));
  const targets=nativePaths.flatMap(p=>[p.prev,p.next]).filter(p=>near(distance(p,{x:18,y:18}),7.5,0.025));
  const slices=getPaths(curveSvg).flatMap(p=>slicePath(p,region));
  const boundaries=slices.flatMap(p=>[[p.start,p.a],[p.end,p.b]]).filter(([t])=>t>1e-7&&t<1-1e-7).map(([,p])=>p);
  assert.ok(boundaries.length>=3);
  for (const p of boundaries) assert.ok(targets.some(q=>distance(p,q)<0.05),JSON.stringify(p));
  t.diagnostic(`${boundaries.length} curved/linear corner boundaries agree with native reference within 0.05 SVG units`);
});
