import { convertSvg } from "@/lib/convert-svg";
import { format } from "@/lib/format";
import { Path, getPaths } from "@/lib/get-paths";
import { isDistanceSmaller } from "@/lib/is-distance-smaller";
import { nodesToSvg } from "@/lib/nodes-to-svg";
import { optimize } from "@/lib/optimize";
import { pathToPathNode } from "@/lib/path-to-path-node";
import { pathToPoints } from "@/lib/path-to-points";

const emptyState = format("");

async function _cutOut(svg: string, selected: Path[]) {
  const height = parseInt(svg.match(/height="(\d+)"/)?.[1] ?? "24");
  const width = parseInt(svg.match(/width="(\d+)"/)?.[1] ?? "24");

  const base = getPaths(svg).filter(({ c }) =>
    selected.every((s) => !(s.c.id === c.id && s.c.idx === c.idx)));
  if (!selected.length || !base.length) return svg;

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
          <path d="${base
            .map(({ d }) => d)
            .join(" ")}" />
          ${selected
            .map(
              ({ d }) =>
                `<path d="${d}" class="mask" stroke-width="8" stroke-linecap="round" stroke-linejoin="round"/>`,
            )
            .join("\n")}
        </svg>
      `,
    ["select-by-selector:.mask", "object-stroke-to-path", "path-combine", "select-all", "path-cut"],
  );

  if (format(inkscapeOutput) === emptyState) {
    throw new Error("Inkscape returned no geometry.");
  }

  const selectionPoints = selected.flatMap((p) => pathToPoints(p, 0.15));

  return optimize(
    nodesToSvg(
      [
        ...getPaths(format(inkscapeOutput)).filter(
          (path) =>
            !pathToPoints(path, 0.15).some((point) =>
              selectionPoints.some((selectionPoint) =>
                isDistanceSmaller(point, selectionPoint, 3.95),
              ),
            ),
        ),
        ...selected,
      ].map(pathToPathNode),
      height,
      width,
    ),
  );
}

export const cutOut = _cutOut;
