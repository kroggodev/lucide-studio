import type { Path, Point } from "@/lib/get-paths";
import type { INode } from "svgson";

type Interval = [number, number];
type Cubic = [Point, Point, Point, Point];
type Chord = { from: number; to: number; a: Point; b: Point };
type Region = {
  // Exact interval(s) of a line segment which lie inside the region.
  intervals: (a: Point, b: Point) => Interval[];
  signed: (point: Point) => number;
  tolerance: number;
};
export type Fragment = { start: number; end: number; a: Point; b: Point; command: string; d: string };

const EPS = 1e-9;
const curveTolerance = 0.0005;
const MAX_CHORDS = 8192;
const clamp = (x: number, low = 0, high = 1) => Math.max(low, Math.min(high, x));
const lerp = (a: Point, b: Point, t: number): Point => ({ x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t });
const dist = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
const near = (a: Point, b: Point) => dist(a, b) < 0.00001;
const number = (x: number) => {
  if (!Number.isFinite(x)) throw new Error("The icon contains invalid coordinates.");
  return String(Math.round(x * 1e6) / 1e6);
};
const coords = (p: Point) => `${number(p.x)} ${number(p.y)}`;

export function pathNode(d: string): INode {
  return { name: "path", type: "element", value: "", children: [], attributes: { d } };
}

function splitCubic(c: Cubic, t: number): [Cubic, Cubic] {
  const a = lerp(c[0], c[1], t), b = lerp(c[1], c[2], t), d = lerp(c[2], c[3], t);
  const e = lerp(a, b, t), f = lerp(b, d, t), g = lerp(e, f, t);
  return [[c[0], a, e, g], [g, f, d, c[3]]];
}
function subCubic(c: Cubic, from: number, to: number): Cubic {
  const left = to === 1 ? c : splitCubic(c, to)[0];
  return from === 0 ? left : splitCubic(left, from / to)[1];
}
function cubicChords(c: Cubic, tolerance: number): Chord[] {
  const result: Chord[] = [];
  function visit(points: Cubic, from: number, to: number, depth: number) {
    // Compare the control points to a *parameterized* straight line,
    // not only perpendicular flatness. This bounds positional error
    // even for collinear Béziers with nonuniform parameterization.
    const error = Math.max(dist(points[1], lerp(points[0], points[3], 1/3)),
      dist(points[2], lerp(points[0], points[3], 2/3)));
    if (error <= tolerance) {
      result.push({ from, to, a: points[0], b: points[3] });
      if (result.length > MAX_CHORDS) throw new Error("Curve exceeds the geometry complexity limit.");
      return;
    }
    if (depth >= 20) throw new Error("Curve exceeds the geometry complexity limit.");
    const [left, right] = splitCubic(points, 0.5), mid = (from + to) / 2;
    visit(left, from, mid, depth + 1);
    visit(right, mid, to, depth + 1);
  }
  visit(c, 0, 1, 0);
  return result;
}

type Parametric = {
  point: (t: number) => Point;
  segment: (from: number, to: number) => string;
  chords: (tolerance: number) => Chord[];
};

function line(path: Path): Parametric {
  return {
    point: t => lerp(path.prev, path.next, t),
    segment: (_from, to) => `L${coords(lerp(path.prev, path.next, to))}`,
    chords: () => [{ from: 0, to: 1, a: path.prev, b: path.next }],
  };
}

// SVG endpoint-to-center conversion: correct undersized radii exactly as
// specified by SVG, then preserve the ellipse, rotation and sweep in slices.
function arc(path: Extract<Path, { type: "arc" }>): Parametric {
  const { prev: a, next: b, c } = path;
  let rx = Math.abs(c.rX), ry = Math.abs(c.rY);
  if (rx < EPS || ry < EPS || dist(a, b) < EPS) return line(path);
  const phi = c.xRot * Math.PI / 180, cos = Math.cos(phi), sin = Math.sin(phi);
  const dx = (a.x - b.x) / 2, dy = (a.y - b.y) / 2;
  const xp = cos * dx + sin * dy, yp = -sin * dx + cos * dy;
  const scale = Math.sqrt(xp*xp/(rx*rx) + yp*yp/(ry*ry));
  if (scale > 1) { rx *= scale; ry *= scale; }
  const denominator = rx*rx*yp*yp + ry*ry*xp*xp;
  const coefficient = (c.lArcFlag === c.sweepFlag ? -1 : 1) *
    Math.sqrt(Math.max(0, (rx*rx*ry*ry - denominator) / denominator));
  const cxp = coefficient * rx * yp / ry, cyp = -coefficient * ry * xp / rx;
  const center = { x: (a.x + b.x)/2 + cos*cxp - sin*cyp, y: (a.y + b.y)/2 + sin*cxp + cos*cyp };
  const start = Math.atan2((yp - cyp)/ry, (xp - cxp)/rx);
  const end = Math.atan2((-yp - cyp)/ry, (-xp - cxp)/rx);
  let sweep = end - start;
  if (c.sweepFlag && sweep < 0) sweep += 2*Math.PI;
  if (!c.sweepFlag && sweep > 0) sweep -= 2*Math.PI;
  const point = (t: number): Point => {
    if (t === 0) return a;
    if (t === 1) return b;
    const theta = start + sweep*t, x = rx*Math.cos(theta), y = ry*Math.sin(theta);
    return { x: center.x + cos*x - sin*y, y: center.y + sin*x + cos*y };
  };
  return {
    point,
    segment: (from, to) => `A${number(rx)} ${number(ry)} ${number(c.xRot)} ${Math.abs(sweep*(to-from)) > Math.PI ? 1 : 0} ${sweep >= 0 ? 1 : 0} ${coords(point(to))}`,
    chords: tolerance => {
      // Maximum interpolation error for a twice-differentiable arc.
      const steps = Math.max(1, Math.ceil(Math.abs(sweep) * Math.sqrt(Math.max(rx,ry)/(8*tolerance))));
      if (steps > MAX_CHORDS) throw new Error("Arc exceeds the geometry complexity limit.");
      return Array.from({ length: steps }, (_, i) => ({
        from: i/steps, to: (i+1)/steps, a: point(i/steps), b: point((i+1)/steps),
      }));
    },
  };
}
function parameterize(path: Path): Parametric {
  if (path.type === "line") return line(path);
  if (path.type === "arc") return arc(path);
  const controls: Cubic = [path.prev, path.cp1, path.cp2, path.next];
  return {
    point: t => t === 0 ? path.prev : t === 1 ? path.next : splitCubic(controls, t)[0][3],
    segment: (from, to) => {
      const c = subCubic(controls, from, to);
      return `C${coords(c[1])} ${coords(c[2])} ${coords(c[3])}`;
    },
    chords: tolerance => cubicChords(controls, tolerance),
  };
}

function union(intervals: Interval[]): Interval[] {
  const sorted = intervals.filter(([a,b]) => b-a > EPS)
    .map(([a,b]): Interval => [clamp(a), clamp(b)]).sort((a,b) => a[0]-b[0]);
  const merged: Interval[] = [];
  for (const [a,b] of sorted) {
    if (b-a <= EPS) continue;
    const last = merged.at(-1);
    if (last && a <= last[1] + EPS) last[1] = Math.max(last[1], b);
    else merged.push([a,b]);
  }
  return merged;
}
function complement(intervals: Interval[]): Interval[] {
  let start = 0;
  const result: Interval[] = [];
  for (const [a,b] of intervals) {
    if (a > start + EPS) result.push([start,a]);
    start = b;
  }
  if (start < 1-EPS) result.push([start,1]);
  return result;
}

// Intersect a linearly varying scalar with an open range.
function linearRange(a: number, b: number, low: number, high: number): Interval[] {
  const d = b-a;
  if (Math.abs(d) < EPS) return a > low + EPS && a < high - EPS ? [[0,1]] : [];
  const u = (low-a)/d, v = (high-a)/d, start = Math.max(0,Math.min(u,v)), end = Math.min(1,Math.max(u,v));
  return end-start > EPS ? [[start,end]] : [];
}
function intersect(a: Interval[], b: Interval[]): Interval[] {
  return a.flatMap(x => b.flatMap(y => {
    const start = Math.max(x[0], y[0]), end = Math.min(x[1], y[1]);
    return end-start > EPS ? [[start,end] as Interval] : [];
  }));
}
function circleIntervals(a: Point, b: Point, center: Point, radius: number): Interval[] {
  const dx=b.x-a.x,dy=b.y-a.y,x=a.x-center.x,y=a.y-center.y;
  const A=dx*dx+dy*dy,C=x*x+y*y-radius*radius;
  if (A<EPS*EPS) return C < -EPS ? [[0,1]] : [];
  const B=2*(x*dx+y*dy), discriminant=B*B-4*A*C;
  if (discriminant <= 0) return [];
  const root=Math.sqrt(discriminant), lo=Math.max(0,(-B-root)/(2*A)), hi=Math.min(1,(-B+root)/(2*A));
  return hi-lo>EPS ? [[lo,hi]] : [];
}
export function circleRegion(center: Point, radius: number): Region {
  return { intervals: (a,b) => circleIntervals(a,b,center,radius),
    signed: p => dist(p,center)-radius, tolerance: curveTolerance };
}
export function stripRegion(origin: Point, normal: Point, width: number): Region {
  const project = (p: Point) => (p.x-origin.x)*normal.x + (p.y-origin.y)*normal.y;
  return {
    intervals: (a,b) => linearRange(project(a),project(b),0,width),
    signed: p => { const d=project(p); return Math.max(-d,d-width); },
    tolerance: curveTolerance,
  };
}
type Edge = { a: Point; b: Point; minX:number; minY:number; maxX:number; maxY:number };
function pointSegmentDistance(p: Point,a:Point,b:Point) {
  const dx=b.x-a.x,dy=b.y-a.y,l=dx*dx+dy*dy;
  return l<EPS*EPS ? dist(p,a) : dist(p,lerp(a,b,clamp(((p.x-a.x)*dx+(p.y-a.y)*dy)/l)));
}
function capsuleIntervals(a:Point,b:Point,p:Point,q:Point,r:number): Interval[] {
  const dx=q.x-p.x,dy=q.y-p.y,len=Math.hypot(dx,dy);
  if (len<EPS) return circleIntervals(a,b,p,r);
  const along=(v:Point)=>((v.x-p.x)*dx+(v.y-p.y)*dy)/len;
  const across=(v:Point)=>((v.y-p.y)*dx-(v.x-p.x)*dy)/len;
  // End disks and a rectangle around the centerline form a round-capped stroke.
  return union([
    ...circleIntervals(a,b,p,r), ...circleIntervals(a,b,q,r),
    ...intersect(linearRange(along(a),along(b),-EPS,len+EPS),linearRange(across(a),across(b),-r,r)),
  ]);
}
export function corridorRegion(cutters: Path[], radius: number): Region {
  const tolerance = radius < 0.1 ? 0.0001 : curveTolerance;
  const edges: Edge[] = cutters.flatMap(path => parameterize(path).chords(tolerance).map(({a,b})=>({
    a,b,minX:Math.min(a.x,b.x)-radius,minY:Math.min(a.y,b.y)-radius,
    maxX:Math.max(a.x,b.x)+radius,maxY:Math.max(a.y,b.y)+radius,
  })));
  if (edges.length>32768) throw new Error("Selection exceeds the geometry complexity limit.");
  return {
    tolerance,
    intervals: (a,b) => {
      const minX=Math.min(a.x,b.x),maxX=Math.max(a.x,b.x),minY=Math.min(a.y,b.y),maxY=Math.max(a.y,b.y);
      return union(edges.flatMap(e => e.minX>maxX || e.maxX<minX || e.minY>maxY || e.maxY<minY
        ? [] : capsuleIntervals(a,b,e.a,e.b,radius)));
    },
    signed: p => {
      let best = Infinity;
      for (const e of edges) {
        // A bounding box gives a cheap lower bound before projecting.
        const dx=Math.max(e.minX+radius-p.x,0,p.x-(e.maxX-radius));
        const dy=Math.max(e.minY+radius-p.y,0,p.y-(e.maxY-radius));
        if (dx*dx+dy*dy >= best*best) continue;
        best=Math.min(best,pointSegmentDistance(p,e.a,e.b));
        if (best===0) break;
      }
      return best-radius;
    },
  };
}

function refine(curve: Parametric, region: Region, outside: number, inside: number): number {
  if (region.signed(curve.point(outside)) < 0 || region.signed(curve.point(inside)) >= 0)
    return (outside+inside)/2;
  let a=outside,b=inside;
  for(let i=0;i<24;i++){
    const t=(a+b)/2;
    if(region.signed(curve.point(t)) < 0) b=t;
    else a=t;
  }
  return (a+b)/2;
}

function removedIntervals(path: Path, curve: Parametric, region: Region): Interval[] {
  // Lines use analytic intersections, so there is no discretization error.
  if (path.type === "line") return union(region.intervals(path.prev,path.next));
  const result: Interval[]=[];
  for(const chord of curve.chords(region.tolerance)){
    const span=chord.to-chord.from;
    const at=(u:number)=>chord.from+span*u;
    for(const [lo,hi] of region.intervals(chord.a,chord.b)){
      let start=at(lo),end=at(hi);
      const candidates=[start+(end-start)*0.25,(start+end)/2,start+(end-start)*0.75];
      let inside=candidates[0], depth=region.signed(curve.point(inside));
      for(const t of candidates.slice(1)){
        const value=region.signed(curve.point(t));
        if(value<depth){inside=t;depth=value;}
      }
      // Tangency or a curve lying on the boundary must not erase the path.
      if(depth>=-region.tolerance/2) continue;
      if(lo>EPS && region.signed(curve.point(chord.from))>=0) start=refine(curve,region,chord.from,inside);
      if(hi<1-EPS && region.signed(curve.point(chord.to))>=0) end=refine(curve,region,chord.to,inside);
      result.push([start,end]);
    }
  }
  return union(result);
}

export function slicePath(path: Path, region: Region, mode: "remove" | "split" = "remove"): Fragment[] {
  const curve=parameterize(path);
  const removed=removedIntervals(path,curve,region);
  const intervals = mode === "remove" ? complement(removed) : (() => {
    const borders=[0,...removed.flat(),1].sort((a,b)=>a-b);
    return borders.slice(1).map((end,i):Interval=>[borders[i],end]).filter(([a,b])=>b-a>EPS);
  })();
  return intervals.map(([start,end])=>{
    const a=curve.point(start),b=curve.point(end),command=curve.segment(start,end);
    return {start,end,a,b,command,d:`M${coords(a)}${command}`};
  });
}
export function unchanged(fragments: Fragment[]) {
  return fragments.length===1 && fragments[0].start<=EPS && fragments[0].end>=1-EPS;
}

// Join consecutive, surviving pieces of the same SVG element. The exact
// original line/arc/Bézier geometry is retained in each fragment.
export function clipElement(paths: Path[], region: Region): { changed: boolean; nodes: INode[] } {
  const fragments=paths.map(path=>slicePath(path,region));
  if(fragments.every(unchanged)) return {changed:false,nodes:[]};
  const runs: { a:Point; b:Point; commands:string; first:number; last:number; start:number; end:number }[]=[];
  for(const [index,pieces] of fragments.entries()) {
    for(const f of pieces){
      const current=runs.at(-1);
      const joins=current && index===current.last+1 && current.end>=1-EPS &&
        f.start<=EPS && near(current.b,f.a) && !paths[index].isStart;
      if(joins){current.commands+=f.command;current.b=f.b;current.last=index;current.end=f.end;}
      else runs.push({a:f.a,b:f.b,commands:f.command,first:index,last:index,start:f.start,end:f.end});
    }
  }
  // A closed outline is continuous across the arbitrary SVG start point.
  if(runs.length>1 && paths.length>1 && paths[0].isStart &&
    paths.slice(1).every(p=>!p.isStart) && near(paths[0].prev,paths.at(-1)!.next)){
    const first=runs[0],last=runs.at(-1)!;
    if(first.first===0 && first.start<=EPS && last.last===paths.length-1 && last.end>=1-EPS && near(last.b,first.a)){
      runs[0]={...last,b:first.b,commands:last.commands+first.commands,last:first.last,end:first.end};
      runs.pop();
    }
  }
  return {changed:true,nodes:runs.map(run=>pathNode(`M${coords(run.a)}${run.commands}`))};
}
