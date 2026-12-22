import test from "node:test";
import assert from "node:assert/strict";
import type { Renderable } from "@opentui/core";
import { placeOnLeft } from "../src/placement.ts";

function fixture() {
  const frame = { parent: null, flexDirection: "row", getFlexDirection: () => 2, getChildren: () => children, isDestroyed: false };
  const session = { id: "session-pane", parent: frame, width: 90 };
  const pane = { id: "panel", parent: frame, width: 42, getChildren: () => [] };
  const divider = { id: "divider", parent: frame, visible: true, isDestroyed: false };
  const children: unknown[] = [session, pane, divider];
  const node = { parent: pane };
  return { frame, pane, divider, children, node: node as unknown as Renderable };
}

test("coloca el panel a la izquierda conservando su ancho y restaura al cerrar", () => {
  const f = fixture();
  const result = placeOnLeft(f.node, "2.6.4");
  assert.equal(result.applied, true);
  assert.equal(f.frame.flexDirection, "row-reverse");
  assert.equal(f.pane.width, 42);
  assert.equal(f.divider.visible, false);
  result.restore(); result.restore();
  assert.equal(f.frame.flexDirection, "row");
  assert.equal(f.divider.visible, true);
});

test("otras versiones o distribuciones distintas no se modifican", () => {
  const f = fixture();
  assert.equal(placeOnLeft(f.node, "2.6.5").applied, false);
  assert.equal(f.frame.flexDirection, "row");
  f.children.push({ id: "otro-panel" });
  assert.equal(placeOnLeft(f.node, "2.6.4").applied, false);
  assert.equal(f.divider.visible, true);
});

test("restaurar después de destruir la sesión no escribe sobre nodos destruidos", () => {
  const f = fixture();
  const result = placeOnLeft(f.node, "2.6.4");
  f.frame.isDestroyed = true; f.divider.isDestroyed = true;
  result.restore();
  assert.equal(f.frame.flexDirection, "row-reverse");
});

test("tolera el marcador de distribución que añade OpenTUI junto al panel", () => {
  const f = fixture();
  f.children.push({ id: "slot-layout-slot-node-70-1" });
  assert.equal(placeOnLeft(f.node, "2.6.4").applied, true);
});
