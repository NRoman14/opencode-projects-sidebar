import test from "node:test";
import assert from "node:assert/strict";
import { abbreviatePath, displayPath } from "../src/path.ts";

test("conserva las rutas cortas, espacios y separadores originales", () => {
  for (const path of ["C:\\Users\\alice", "/home/alice", "\\\\server\\share", "C:\\Mi  carpeta\\"]) {
    assert.equal(abbreviatePath(path, 100), path);
  }
});
test("abrevia componentes centrales manteniendo inicio y carpeta final", () => {
  const path = "C:\\Users\\alice\\Examples\\Workspace\\Playground\\DemoCode";
  const short = abbreviatePath(path, 40);
  assert.equal(short, "C:\\Users\\alice\\…\\Playground\\DemoCode");
  assert.equal(path, "C:\\Users\\alice\\Examples\\Workspace\\Playground\\DemoCode");
});
test("funciona con rutas Linux y UNC sin convertir sus separadores", () => {
  const linux = abbreviatePath("/home/alice/examples/workspace/playground/DemoCode", 32);
  assert.ok(linux.startsWith("/")); assert.ok(linux.endsWith("/DemoCode")); assert.ok(linux.includes("…"));
  const unc = abbreviatePath("\\\\server\\share\\workspace\\playground\\DemoCode", 32);
  assert.ok(unc.startsWith("\\\\")); assert.ok(unc.endsWith("\\DemoCode")); assert.ok(unc.includes("…"));
});
test("una carpeta individual muy larga conserva ambos extremos", () => {
  const short = abbreviatePath("C:\\una_carpeta_con_un_nombre_mucho_mas_largo_que_el_panel", 24);
  assert.ok(short.startsWith("C:\\")); assert.ok(short.endsWith("el_panel")); assert.ok(short.includes("…"));
});
test("respeta espacios de terminal y grafemas Unicode sin partir emojis", () => {
  const segmenter = new Intl.Segmenter(undefined, { granularity: "grapheme" });
  const cells = (text: string) => Array.from(segmenter.segment(text), ({ segment }) =>
    /[\p{Script=Han}\p{Extended_Pictographic}]/u.test(segment) ? 2 : 1).reduce((a, b) => a + b, 0);
  const path = "/home/👩‍💻/documentos/项目/e\u0301/OpenCode";
  for (let width = 0; width <= 50; width++) {
    const short = abbreviatePath(path, width, cells);
    assert.ok(cells(short) <= width);
    assert.ok(!short.includes("\uFFFD"));
    if (short.includes("👩")) assert.ok(short.includes("👩‍💻"));
  }
});
test("se ajusta a cada ancho sin ampliar el panel y maneja presupuestos pequeños", () => {
  const paths = ["", "C:\\Users\\alice\\Examples\\Workspace\\Playground\\DemoCode", "/a/verylongsinglefoldername", "\\\\server\\share\\folder\\trailing\\"];
  for (const path of paths) for (let width = 0; width <= 80; width++) assert.ok([...abbreviatePath(path, width)].length <= width);
  assert.equal(abbreviatePath("long", 0), ""); assert.equal(abbreviatePath("long", 1), "…");
});
test("limpia controles solo para visualización, sin normalizar espacios significativos", () => {
  const original = "C:\\Mi  carpeta\\nombre\u001b[31m";
  assert.equal(displayPath(original), "C:\\Mi  carpeta\\nombre [31m");
  assert.ok(original.includes("\u001b"));
});
