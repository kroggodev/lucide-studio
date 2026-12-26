// Optional, test-only Inkscape reference. No application code imports this.
// Inputs and action sequences are fixed by the test, never provided by a request.
const { execFile } = require("node:child_process");
const { mkdtemp, writeFile, readFile, rm } = require("node:fs/promises");
const { tmpdir } = require("node:os");
const { join } = require("node:path");
const { promisify } = require("node:util");

module.exports = async function reference(svg, actions = "select-all;path-cut") {
  const dir = await mkdtemp(join(tmpdir(), "studio-reference-"));
  try {
    const input = join(dir, "input.svg"), output = join(dir, "output.svg");
    await writeFile(input, svg);
    await promisify(execFile)(process.env.INKSCAPE_PATH || "inkscape", [
      "--batch-process", `--actions=${actions};export-filename:${output};export-do`, input,
    ], { timeout: 15000, windowsHide: true });
    return readFile(output, "utf8");
  } finally { await rm(dir, { recursive: true, force: true }); }
};
