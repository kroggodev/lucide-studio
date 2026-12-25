import { convertSvg } from "@/lib/convert-svg";
import { format } from "@/lib/format";
import { INode } from "svgson";
import { getPaths } from "@/lib/get-paths";
import { nodesToSvg } from "@/lib/nodes-to-svg";
import { optimize } from "@/lib/optimize";
import { pathToPathNode } from "@/lib/path-to-path-node";
import { pathToPoints } from "@/lib/path-to-points";

const emptyState = format("");

async function _offify(svg: string) {
  const height = parseInt(svg.match(/height="(\d+)"/)?.[1] ?? "24");
  const width = parseInt(svg.match(/width="(\d+)"/)?.[1] ?? "24");

  const paths = getPaths(svg);
  if (!paths.length) return svg;
  if (width <= 4 || height <= 4) throw new Error("Offify needs an icon larger than 4 × 4.");
  // The established slash leaves a four-unit clearance on one side. Extend
  // the cutter beyond the canvas so this also works for rectangular icons.
  const dx = width - 4;
  const dy = height - 4;
  const length = Math.hypot(dx, dy);
  const ux = dx / length;
  const uy = dy / length;
  const extent = Math.max(width, height) * 2;
  const a = { x: 2 - extent * ux, y: 2 - extent * uy };
  const b = { x: width - 2 + extent * ux, y: height - 2 + extent * uy };
  const offset = { x: uy * 4, y: -ux * 4 };
  const mask = `M${a.x} ${a.y}L${b.x} ${b.y}L${b.x + offset.x} ${b.y + offset.y}L${a.x + offset.x} ${a.y + offset.y}Z`;
  const insideCut = ({ x, y }: { x: number; y: number }) => {
    const distance = (x - 2) * uy - (y - 2) * ux;
    return distance > 0.02 && distance < 3.98;
  };

  const inkscapeOutput = await convertSvg(
    `
      <svg
        xmlns="http://www.w3.org/2000/svg"
        width="${width}"
        height="${height}"
        viewBox="0 0 ${width} ${height}"
        fill="none"
        stroke="currentColor"
        stroke-width="2"
        stroke-linecap="round"
        stroke-linejoin="round"
      >
        <path d="${paths
          .map(({ d }) => d)
          .join("")}" />
        <path d="${mask}" id="mask"/>
      </svg>
    `,
    ["select-all", "path-cut"],
  );

  if (format(inkscapeOutput) === emptyState) {
    throw new Error("Inkscape returned no geometry.");
  }

  return optimize(
    nodesToSvg(
      [
        ...getPaths(format(inkscapeOutput))
          .filter((val) => {
            const points = [...pathToPoints(val, 0.2)];
            // Endpoints can lie on the cutter; sample short fragments too.
            if (points.length === 2) points.splice(1, 0, {
              x: (val.prev.x + val.next.x) / 2,
              y: (val.prev.y + val.next.y) / 2,
            });
            return !points.some(insideCut);
          })
          .map(pathToPathNode),
        {
          name: "path",
          value: "",
          children: [],
          type: "element",
          attributes: { d: `M2 2 L ${width - 2} ${height - 2}` },
        } as INode,
      ],
      height,
      width,
    ),
  );
}

export const offify = _offify;
