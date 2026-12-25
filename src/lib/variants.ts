import { parseSync, type INode } from "svgson";
import { SVGPathData } from "svg-pathdata";
import Commander from "svg-path-commander";
import { convertSvg } from "@/lib/convert-svg";
import { format } from "@/lib/format";
import { getCommands, getNodes, getPaths, type Path, type Point } from "@/lib/get-paths";
import { getPathBounds } from "@/lib/get-path-bounds";
import { nodesToSvg } from "@/lib/nodes-to-svg";
import { offify } from "@/lib/offify";
import { VARIANT_MODIFIERS, type Modifier, type ModifierCategory } from "@/lib/variant-modifiers";

export const CORNER_PLACEMENTS = ["bottom-right", "bottom-left", "top-right", "top-left"] as const;
export type CornerPlacement = typeof CORNER_PLACEMENTS[number];
export type Placement = CornerPlacement | "center";
export const PLACEMENT_LABELS: Record<Placement, string> = {
  "bottom-right": "Bottom right", "bottom-left": "Bottom left",
  "top-right": "Top right", "top-left": "Top left", center: "Center",
};

// Clearance is measured between centerlines; it leaves room for the 2px
// standard stroke and also prevents common thick-preview collisions.
export const CORNER_CLEARANCE = 7.5;
const EDGE_TOLERANCE = 0.05;

type Geometry = { node: INode; index: number; paths: Path[]; points: Point[]; d: string };
export type VariantBase = { placement: Placement; anchor: Point; width: number; height: number; nodes: INode[] };
export type IconVariant = {
  id: string;
  modifier: string;
  label: string;
  category: ModifierCategory;
  placement: Placement | "off";
  svg: string;
};

function pathNode(d: string, attributes: Record<string, string> = {}): INode {
  return { name: "path", type: "element", value: "", children: [], attributes: { d, ...attributes } };
}

const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);
function samples(path: Path): Point[] {
  // Cap cost for oversized paths; always sample both endpoints and midpoint.
  const command = new Commander(path.d);
  const length = command.getTotalLength();
  if (!Number.isFinite(length)) throw new Error("The icon contains invalid geometry.");
  const steps = Math.max(2, Math.min(1024, Math.ceil(length / 0.2)));
  return Array.from({ length: steps + 1 }, (_, i) =>
    i === 0 ? path.prev : i === steps ? path.next : command.getPointAtLength(length * i / steps));
}
function getGeometry(svg: string): Geometry[] {
  const nodes = getNodes(svg);
  const paths = getPaths(svg);
  const commands = getCommands(svg);
  return nodes.map((node, index) => {
    const elements = paths.filter(path => path.c.id === index);
    return {
      node, index, paths: elements, points: elements.flatMap(samples),
      d: SVGPathData.encode(commands.filter(command => command.id === index)),
    };
  }).filter(group => group.paths.length > 0);
}
function readSource(value: string) {
  let svg = format(value);
  const source = parseSync(svg);
  const width = Number(source.attributes.width), height = Number(source.attributes.height);
  if (![width, height].every(n => Number.isInteger(n) && n >= 16 && n <= 256)) {
    throw new Error("Variants support icon canvases from 16 × 16 to 256 × 256.");
  }
  // The editor's existing polygon conversion drops the closing segment.
  // Normalize polygons to explicit closed paths before calculating clearances.
  if (source.children.some(node => node.name === "polygon")) {
    svg = format(nodesToSvg(source.children.map(node => node.name === "polygon"
      ? pathNode("M" + node.attributes.points + "Z") : node), height, width));
  }
  const paths = getPaths(svg);
  if (paths.length === 0) throw new Error("Draw an icon before generating variants.");
  if (paths.length > 512) throw new Error("This icon has too many segments for automatic variants.");
  return { svg, width, height, geometry: getGeometry(svg) };
}
type Source = ReturnType<typeof readSource>;

function contains(polygon: Point[], point: Point): boolean {
  // Ray casting over sampled closed outlines.
  let inside = false;
  for (let i = 0, j = polygon.length - 1; i < polygon.length; j = i++) {
    const a = polygon[i], b = polygon[j];
    if ((a.y > point.y) !== (b.y > point.y) &&
      point.x < (b.x - a.x) * (point.y - a.y) / (b.y - a.y) + a.x) inside = !inside;
  }
  return inside;
}
function polygonArea(points: Point[]): number {
  return Math.abs(points.reduce((sum, a, i) => {
    const b = points[(i + 1) % points.length];
    return sum + a.x * b.y - b.x * a.y;
  }, 0)) / 2;
}

function prepareCenter(source: Source): VariantBase | null {
  const anchor = { x: source.width / 2, y: source.height / 2 };
  // Find a real enclosing outline, not merely a wide bounding box. Preserve
  // the largest frame and remove artwork fully inside it.
  const frame = source.geometry.filter(group =>
    group.points.length >= 4 &&
    distance(group.paths[0].prev, group.paths.at(-1)!.next) < 0.05 &&
    group.points.every(p => distance(p, anchor) >= CORNER_CLEARANCE - EDGE_TOLERANCE) &&
    contains(group.points, anchor))
    .sort((a, b) => polygonArea(b.points) - polygonArea(a.points))[0];
  if (!frame) return null;
  const nodes: INode[] = [];
  for (const group of source.geometry) {
    if (group.index === frame.index) {
      nodes.push(group.node);
    } else if (group.points.every(p => contains(frame.points, p))) {
      // Original interior artwork is replaced by the chosen modifier.
      continue;
    } else {
      // Don't offer a centered variant when an exterior path crosses the
      // modifier's clearance area; it would produce an ambiguous result.
      if (group.points.some(p => distance(p, anchor) < CORNER_CLEARANCE)) return null;
      nodes.push(group.node);
    }
  }
  return { placement: "center", anchor, width: source.width, height: source.height, nodes };
}
function cornerAnchor(source: Source, placement: CornerPlacement): Point {
  return {
    x: placement.endsWith("right") ? source.width - 6 : 6,
    y: placement.startsWith("bottom") ? source.height - 6 : 6,
  };
}
function boundsDistance(d: string, anchor: Point) {
  const b = getPathBounds(d);
  const dx = Math.max(b.x - anchor.x, 0, anchor.x - b.x - b.width);
  const dy = Math.max(b.y - anchor.y, 0, anchor.y - b.y - b.height);
  const maxX = Math.max(Math.abs(b.x - anchor.x), Math.abs(b.x + b.width - anchor.x));
  const maxY = Math.max(Math.abs(b.y - anchor.y), Math.abs(b.y + b.height - anchor.y));
  return { min: Math.hypot(dx, dy), max: Math.hypot(maxX, maxY) };
}
function outside(path: Path, anchor: Point): boolean {
  return samples(path).every(point => distance(point, anchor) >= CORNER_CLEARANCE - EDGE_TOLERANCE);
}

async function prepareCorner(source: Source, placement: CornerPlacement): Promise<VariantBase | null> {
  const anchor = cornerAnchor(source, placement);
  const kept: INode[] = [];
  const cut: string[] = [];
  for (const group of source.geometry) {
    const bounds = boundsDistance(group.d, anchor);
    if (bounds.min >= CORNER_CLEARANCE) kept.push(group.node);
    else if (bounds.max >= CORNER_CLEARANCE) cut.push(group.d);
    // A shape entirely within the reserved area is removed.
  }
  if (cut.length) {
    const { x, y } = anchor, r = CORNER_CLEARANCE;
    const cutter = pathNode(`M${x - r} ${y}A${r} ${r} 0 1 1 ${x + r} ${y}A${r} ${r} 0 1 1 ${x - r} ${y}Z`, { id: "mask" });
    const input = nodesToSvg([pathNode(cut.join(" ")), cutter], source.height, source.width);
    const output = format(await convertSvg(input, ["select-all", "path-cut"]));
    for (const group of getGeometry(output)) {
      // Inkscape splits the curves at the cutter boundary. Keep complete
      // outer fragments (including their Bézier curves), never a mask.
      if (group.paths.every(path => outside(path, anchor))) {
        kept.push(pathNode(new SVGPathData(group.d).toAbs().round(1000).encode()));
      }
      else {
        // A compound path can contain independent cut fragments.
        kept.push(...group.paths.filter(path => outside(path, anchor)).map(path =>
          pathNode(new SVGPathData(path.d).toAbs().round(1000).encode())));
      }
    }
  }
  if (!kept.length || !getPaths(nodesToSvg(kept, source.height, source.width)).length) return null;
  return { placement, anchor, width: source.width, height: source.height, nodes: kept };
}

export function composeModifier(base: VariantBase, modifier: Modifier): IconVariant {
  const translated = modifier.paths.map(d => pathNode(
    new SVGPathData(d).toAbs().translate(base.anchor.x, base.anchor.y).encode()));
  // Keep the original geometry primitives where possible; no transform,
  // clipPath, or mask remains in the result, and all strokes are editable.
  return {
    id: `${base.placement}:${modifier.id}`, modifier: modifier.id,
    label: modifier.label, category: modifier.category, placement: base.placement,
    svg: format(nodesToSvg([...base.nodes, ...translated], base.height, base.width)),
  };
}
export function composeVariants(base: VariantBase | null): IconVariant[] {
  return base ? VARIANT_MODIFIERS.map(modifier => composeModifier(base, modifier)) : [];
}

// One session per source SVG. Every corner uses a single shared cut and
// results are cached; serialization avoids exceeding the local API's limit.
export function createVariantSession(value: string) {
  const source = readSource(value);
  const center = prepareCenter(source);
  const cornerCache = new Map<CornerPlacement, Promise<IconVariant[]>>();
  let queue: Promise<unknown> = Promise.resolve();
  let offResult: Promise<IconVariant> | undefined;

  return {
    source: source.svg,
    center: composeVariants(center),
    corner(placement: CornerPlacement): Promise<IconVariant[]> {
      const cached = cornerCache.get(placement);
      if (cached) return cached;
      const job = queue.then(() => prepareCorner(source, placement)).then(composeVariants);
      queue = job.catch(() => undefined);
      cornerCache.set(placement, job);
      job.catch(() => { if (cornerCache.get(placement) === job) cornerCache.delete(placement); });
      return job;
    },
    off(): Promise<IconVariant> {
      if (!offResult) {
        const job = offify(source.svg).then(svg => ({
          id: "off", modifier: "off", label: "Off", category: "States" as const, placement: "off" as const, svg,
        }));
        offResult = job;
        job.catch(() => { if (offResult === job) offResult = undefined; });
      }
      return offResult;
    },
  };
}
