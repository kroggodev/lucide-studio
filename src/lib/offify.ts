import { format } from "@/lib/format";
import { getNodes, getPaths } from "@/lib/get-paths";
import { nodesToSvg } from "@/lib/nodes-to-svg";
import { clipElement, pathNode, stripRegion } from "@/lib/vector-geometry";

export async function offify(svg: string) {
  const height = parseInt(svg.match(/height="(\d+)"/)?.[1] ?? "24");
  const width = parseInt(svg.match(/width="(\d+)"/)?.[1] ?? "24");
  const paths = getPaths(svg);
  if (!paths.length) return svg;
  if (width <= 4 || height <= 4) throw new Error("Offify needs an icon larger than 4 × 4.");
  // The established slash leaves four units of clearance on one side.
  const dx = width - 4, dy = height - 4, length = Math.hypot(dx, dy);
  const region = stripRegion({ x: 2, y: 2 }, { x: dy / length, y: -dx / length }, 4);
  const nodes = getNodes(svg).flatMap((node, index) => {
    const group = paths.filter(p => p.c.id === index);
    const result = clipElement(group, region);
    return result.changed ? result.nodes : [node];
  });
  nodes.push(pathNode(`M2 2L${width - 2} ${height - 2}`));
  return format(nodesToSvg(nodes, height, width));
}
