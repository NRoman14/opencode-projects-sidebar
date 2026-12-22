// Optional check using extracted, official package tarballs. Does not install or run OpenCode.
import path from "node:path";
import { pathToFileURL } from "node:url";
import { fileURLToPath } from "node:url";
import { readFileSync } from "node:fs";

const sdkRoot = process.argv[2];
if (!sdkRoot) throw new Error("Uso: node scripts/check-sdk.mjs <carpeta-de-referencias>");
const root = path.resolve(fileURLToPath(new URL("..", import.meta.url)));
const sdk = (name, file) => path.resolve(sdkRoot, name, "package", file);
for (const [name, version] of Object.entries({
  typescript: "5.9.3", "opencode-plugin": "2.6.4", "opencode-client": "2.6.4",
  "opencode-theme": "2.6.4", "opentui-core": "0.9.18", "opentui-solid": "0.9.18", "solid-js": "1.9.17",
})) {
  const actual = JSON.parse(readFileSync(sdk(name, "package.json"), "utf8")).version;
  if (actual !== version) throw new Error(`${name}: se esperaba ${version}, se encontró ${actual}`);
}
const { default: ts } = await import(pathToFileURL(sdk("typescript", "lib/typescript.js")).href);
const config = ts.readConfigFile(path.join(root, "tsconfig.json"), ts.sys.readFile);
if (config.error) throw new Error(ts.flattenDiagnosticMessageText(config.error.messageText, "\n"));
const parsed = ts.parseJsonConfigFileContent(config.config, ts.sys, root, {
  paths: {
    "@opencode/plugin/tui": [sdk("opencode-plugin", "dist/tui/index.d.ts")],
    "@opencode/plugin/tui/context": [sdk("opencode-plugin", "dist/tui/context.d.ts")],
    "@opencode/client": [sdk("opencode-client", "dist/promise/index.d.ts")],
    "@opencode/theme/tui": [sdk("opencode-theme", "dist/tui/index.d.ts")],
    "@opentui/core": [sdk("opentui-core", "index.d.ts")],
    "@opentui/core/*": [sdk("opentui-core", "*")],
    "@opentui/solid": [sdk("opentui-solid", "index.d.ts")],
    "@opentui/solid/*": [sdk("opentui-solid", "*")],
    "solid-js": [sdk("solid-js", "types/index.d.ts")],
    "solid-js/store": [sdk("solid-js", "store/types/index.d.ts")],
    "solid-js/web": [sdk("solid-js", "web/types/index.d.ts")],
  },
});
const program = ts.createProgram(parsed.fileNames, parsed.options);
const diagnostics = [...parsed.errors, ...ts.getPreEmitDiagnostics(program)];
if (diagnostics.length) {
  console.error(ts.formatDiagnosticsWithColorAndContext(diagnostics, {
    getCurrentDirectory: () => root, getCanonicalFileName: f => f, getNewLine: () => "\n",
  }));
  process.exitCode = 1;
} else console.log(`SDK check: ${parsed.fileNames.length} archivos; sin errores de tipos.`);
