import type { Path } from "@/lib/get-paths";
import { cutSelection } from "@/lib/selection-cut";

export async function cut(svg: string, selected: Path[]) {
  return cutSelection(svg, selected, "split");
}
