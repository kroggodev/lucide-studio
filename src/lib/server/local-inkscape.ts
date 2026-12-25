import { execFile } from "node:child_process";
import { access, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { promisify } from "node:util";
import { parseSync, stringify, type INode } from "svgson";
import { SVGPathData } from "svg-pathdata";

const exec = promisify(execFile);
export const MAX_SVG_BYTES = 64 * 1024;
const MAX_OUTPUT_BYTES = 512 * 1024;
const ALLOWED_ACTIONS = new Set([
  "select-all,path-cut",
  "select-by-selector:.mask,object-stroke-to-path,path-combine,select-all,path-cut",
]);
let activeJobs = 0;

export class ConversionError extends Error {
  constructor(message: string, public status = 400) {
    super(message);
  }
}

export function validateActions(actions: string | null): string[] {
  if (!actions || !ALLOWED_ACTIONS.has(actions)) {
    throw new ConversionError("Unsupported SVG operation.");
  }
  return actions.split(",");
}

// The endpoint accepts only the flat, path-only documents produced by the editor.
// Rebuild the document instead of forwarding arbitrary XML to a native process.
export function validateSvg(input: string): string {
  if (!input || Buffer.byteLength(input) > MAX_SVG_BYTES) {
    throw new ConversionError("SVG exceeds the 64 KB limit.", 413);
  }
  if (/<!|<\?|&/.test(input)) throw new ConversionError("Unsupported SVG markup.");
  let root: INode;
  try {
    root = parseSync(input);
  } catch {
    throw new ConversionError("Invalid SVG.");
  }
  if (root.name !== "svg" || root.children.length < 1 || root.children.length > 512) {
    throw new ConversionError("Expected an SVG with 1–512 paths.");
  }
  const width = Number(root.attributes.width);
  const height = Number(root.attributes.height);
  if (![width, height].every((n) => Number.isInteger(n) && n >= 1 && n <= 1024)) {
    throw new ConversionError("SVG dimensions must be integers from 1 to 1024.");
  }
  const children = root.children.map((node): INode => {
    const { d, id, class: className, "stroke-width": strokeWidth } = node.attributes;
    if (node.name !== "path" || node.children.length || !d ||
      !/^[MmLlHhVvCcSsQqTtAaZzEe0-9.,+\-\s]+$/.test(d)) {
      throw new ConversionError("Only SVG path geometry is supported.");
    }
    try {
      const commands = new SVGPathData(d).commands;
      if (commands.length === 0 || commands.length > 4096 ||
        commands.some((command) => Object.values(command).some((value) =>
          typeof value === "number" && (!Number.isFinite(value) || Math.abs(value) > 100000)))) {
        throw new Error();
      }
    } catch {
      throw new ConversionError("Invalid or excessively complex SVG path.");
    }
    if (strokeWidth !== undefined && !["0.01", "8", "2"].includes(strokeWidth)) {
      throw new ConversionError("Unsupported cutter width.");
    }
    return {
      name: "path", type: "element", value: "", children: [],
      attributes: { d, ...(id === "mask" ? { id } : {}),
        ...(className === "mask" ? { class: className } : {}),
        ...(strokeWidth !== undefined ? { "stroke-width": strokeWidth } : {}) },
    };
  });
  return stringify({
    name: "svg", type: "element", value: "", children,
    attributes: {
      xmlns: "http://www.w3.org/2000/svg", width: String(width), height: String(height),
      viewBox: `0 0 ${width} ${height}`, fill: "none", stroke: "#000",
      "stroke-width": "2", "stroke-linecap": "round", "stroke-linejoin": "round",
    },
  });
}

async function inkscapeExecutable(): Promise<string> {
  if (process.env.INKSCAPE_PATH) return process.env.INKSCAPE_PATH;
  if (process.platform === "win32" && process.env.ProgramFiles) {
    for (const binary of ["inkscape.com", "inkscape.exe"]) {
      const candidate = join(process.env.ProgramFiles, "Inkscape", "bin", binary);
      try { await access(candidate); return candidate; } catch { /* try next */ }
    }
  }
  if (process.platform === "darwin") {
    const candidate = "/Applications/Inkscape.app/Contents/MacOS/inkscape";
    try { await access(candidate); return candidate; } catch { /* use PATH */ }
  }
  return "inkscape";
}

export async function convertWithInkscape(svg: string, actions: string | null): Promise<string> {
  const sequence = validateActions(actions);
  const input = validateSvg(svg);
  if (activeJobs >= 2) throw new ConversionError("SVG engine is busy. Try again.", 429);
  activeJobs++;
  let directory: string | undefined;
  try {
    directory = await mkdtemp(join(tmpdir(), "studio-svg-"));
    const inputFile = join(directory, "input.svg");
    const outputFile = join(directory, "output.svg");
    await writeFile(inputFile, input, "utf8");
    // The generated temporary filename is controlled by this service. Reject the
    // action delimiter if a custom temporary directory happens to contain it.
    if (outputFile.includes(";")) throw new ConversionError("Unsupported temporary directory.", 500);
    await exec(await inkscapeExecutable(), [
      "--batch-process",
      `--actions=${[...sequence, `export-filename:${outputFile}`, "export-do"].join(";")}`,
      inputFile,
    ], { timeout: 15000, maxBuffer: MAX_OUTPUT_BYTES, windowsHide: true });
    const output = await readFile(outputFile, "utf8");
    if (Buffer.byteLength(output) > MAX_OUTPUT_BYTES || !output.includes("<svg")) {
      throw new ConversionError("Inkscape returned an invalid SVG.", 502);
    }
    return output;
  } catch (error) {
    if (error instanceof ConversionError) throw error;
    if ((error as NodeJS.ErrnoException).code === "ENOENT") {
      throw new ConversionError("Inkscape is unavailable. Install it or configure INKSCAPE_PATH.", 503);
    }
    if ((error as { killed?: boolean }).killed) {
      throw new ConversionError("Inkscape processing timed out.", 504);
    }
    console.error("Local SVG conversion failed:", (error as Error).message);
    throw new ConversionError("Inkscape could not process this SVG.", 502);
  } finally {
    try {
      if (directory) await rm(directory, { recursive: true, force: true });
    } finally {
      activeJobs--;
    }
  }
}
