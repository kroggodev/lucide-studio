import { format } from "@/lib/format";
import { getNodes, getPaths, type Path } from "@/lib/get-paths";
import { nodesToSvg } from "@/lib/nodes-to-svg";
import { clipElement, corridorRegion, pathNode, slicePath, unchanged } from "@/lib/vector-geometry";

export function cutSelection(svg: string, selected: Path[], mode: "split" | "remove") {
  const width = parseInt(svg.match(/width="(\d+)"/)?.[1] ?? "24");
  const height = parseInt(svg.match(/height="(\d+)"/)?.[1] ?? "24");
  const paths = getPaths(svg);
  const keys = new Set(selected.map(p => `${p.c.id}:${p.c.idx}`));
  const isSelected = (p: Path) => keys.has(`${p.c.id}:${p.c.idx}`);
  const cutters = paths.filter(isSelected);
  if (!cutters.length || cutters.length === paths.length) return svg;
  const region = corridorRegion(cutters, mode === "split" ? 0.005 : 4);
  const nodes = getNodes(svg).flatMap((node, index) => {
    const group = paths.filter(p => p.c.id === index);
    if (group.every(isSelected)) return [node];
    if (mode === "remove" && group.every(p => !isSelected(p))) {
      const result = clipElement(group, region);
      return result.changed ? result.nodes : [node];
    }
    const fragments = group.map(p => isSelected(p) ? null : slicePath(p, region, mode));
    if (fragments.every(f => f === null || unchanged(f))) return [node];
    // A cut separates the pieces so their new endpoints are independently
    // editable. The user-selected cutter is retained exactly once.
    return group.flatMap((p, i) => {
      const f = fragments[i];
      return f === null || unchanged(f) ? [pathNode(p.d)] : f.map(piece => pathNode(piece.d));
    });
  });
  return format(nodesToSvg(nodes, height, width));
}
