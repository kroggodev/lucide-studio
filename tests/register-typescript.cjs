// Minimal test-only TypeScript adapter using the project's existing compiler.
// Enables Node's test runner to exercise the *actual* editor geometry helpers.
const { resolve } = require("node:path");
const Module = require("node:module");
const fs = require("node:fs");
const ts = require("typescript");
const originalResolve = Module._resolveFilename;
Module._resolveFilename = function (name, ...args) {
  if (name.startsWith("@/")) name = resolve(__dirname, "../src", name.slice(2));
  return originalResolve.call(this, name, ...args);
};
const transpile = function (module, filename) {
  const output = ts.transpileModule(fs.readFileSync(filename, "utf8"), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, esModuleInterop: true, jsx: ts.JsxEmit.ReactJSX },
    fileName: filename,
  });
  module._compile(output.outputText, filename);
};

Module._extensions[".ts"] = transpile;
Module._extensions[".tsx"] = transpile;
