import { convertSvg } from "@/lib/convert-svg";
import { format } from "@/lib/format";
import { Path } from "@/lib/get-paths";
import { getPaths } from "@/lib/get-paths";
import { nodesToSvg } from "@/lib/nodes-to-svg";
import { pathToPathNode } from "@/lib/path-to-path-node";

const emptyState = format("");

async function _cut(svg: string, selected: Path[]) {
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
                `<path d="${d}" class="mask" stroke-width="0.01" stroke-linecap="round" stroke-linejoin="round"/>`,
            )
            .join("\n")}
        </svg>
      `,
    ["select-by-selector:.mask", "object-stroke-to-path", "path-combine", "select-all", "path-cut"],
  );

  if (format(inkscapeOutput) === emptyState) {
    throw new Error("Inkscape returned no geometry.");
  }

  return format(
    nodesToSvg(
      [...getPaths(format(inkscapeOutput)), ...selected].map(pathToPathNode),
      height,
      width,
    ),
  );
}

export const cut = _cut;
