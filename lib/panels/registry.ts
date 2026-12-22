import type { JSX } from "@opentui/solid";
import { createPanelRegistry, type PanelRegistry } from "./contract.ts";
const key = Symbol.for("personal.panel-manager.registry.v4");
const scope = globalThis as typeof globalThis & { [key: symbol]: WeakMap<object, PanelRegistry<JSX.Element>> };
const instances = scope[key] ??= new WeakMap();
// Shared explicitly by renderer, including separately evaluated plugin dependencies.
export function getPanelRegistry(renderer: object) {
  let registry = instances.get(renderer);
  if (!registry) { registry = createPanelRegistry<JSX.Element>(); instances.set(renderer, registry); }
  return registry;
}
