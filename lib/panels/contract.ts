export const CONTRACT_VERSION = 4;
export interface FocusTarget {
  readonly id: string; readonly x: number; readonly y: number; readonly focused: boolean; focus(): void;
}
export interface PanelContext { width: number; height: number; focused: boolean; sessionID?: string; focus?: () => void; hide: () => void }
export interface PanelDescriptor<View = unknown> {
  readonly id: string;
  readonly title: string;
  readonly render: (context: PanelContext) => View;
  readonly side?: () => "left" | "right";
  readonly isVisible?: () => boolean;
  readonly onVisibilityChange?: (visible: boolean) => void | Promise<void>;
  readonly cleanup?: () => void | Promise<void>;
}
export interface PanelNavigation { focus(id: string): boolean; isFocused(id: string): boolean; chat(): void }
export function createPanelRegistry<View = unknown>() {
  const bounds = new Map<string, {x: number; y: number; width: number; height: number}>();
  const hosts = new Set<{ reveal: () => void; visible: () => boolean; navigation?: PanelNavigation }>();
  const panels = new Map<string, PanelDescriptor<View>>();
  const hidden = new Set<string>();
  const listeners = new Set<() => void>();
  const notify = () => { for (const listener of listeners) listener(); };
  const registry = {
    available: () => hosts.size > 0,
    bounds: (id: string) => bounds.get(id),
    setBounds(id: string, value: {x: number; y: number; width: number; height: number} | undefined) {
      if (JSON.stringify(bounds.get(id)) === JSON.stringify(value)) return;
      if (value) bounds.set(id, Object.freeze({...value})); else bounds.delete(id);
      notify();
    },
    displayed: () => [...hosts].some(host => host.visible()),
    focus(id: string) { return [...hosts].some(host => host.navigation?.focus(id)); },
    isFocused(id: string) { return [...hosts].some(host => host.navigation?.isFocused(id)); },
    returnToChat() { for (const host of hosts) host.navigation?.chat(); },
    reveal() { for (const host of hosts) host.reveal(); },
    connect(reveal: () => void = () => {}, visible: () => boolean = () => true, navigation?: PanelNavigation) { const host = { reveal, visible, navigation }; hosts.add(host); notify(); return () => { if (hosts.delete(host)) notify(); }; },
    invalidate: notify,
    register(input: PanelDescriptor<View>): () => Promise<boolean> {
      if (!input.id.trim() || !input.title.trim() || typeof input.render !== "function") throw new Error("El panel requiere id, título y renderizador.");
      if (panels.has(input.id)) throw new Error(`Panel duplicado: ${input.id}`);
      const descriptor = Object.freeze({ ...input }); panels.set(input.id, descriptor); notify();
      return () => panels.get(input.id) === descriptor ? registry.unregister(input.id) : Promise.resolve(false);
    },
    async unregister(id: string): Promise<boolean> {
      const descriptor = panels.get(id); if (!descriptor) return false;
      panels.delete(id); hidden.delete(id); notify(); await descriptor.cleanup?.(); return true;
    },
    list: () => [...panels.values()],
    get: (id: string) => panels.get(id),
    visible: (id: string) => panels.has(id) && (panels.get(id)?.isVisible?.() ?? !hidden.has(id)),
    setVisible(id: string, visible: boolean) {
      if (!panels.has(id)) throw new Error(`Panel no registrado: ${id}`);
      const descriptor = panels.get(id)!;
      if (descriptor.onVisibilityChange) return Promise.resolve(descriptor.onVisibilityChange(visible)).then(notify);
      if (visible) hidden.delete(id); else hidden.add(id); notify();
    },
    subscribe(listener: () => void) { listeners.add(listener); return () => { listeners.delete(listener); }; },
    async dispose(): Promise<void> {
      const results = await Promise.allSettled([...panels.keys()].map(id => registry.unregister(id)));
      const errors = results.filter(result => result.status === "rejected").map(result => result.reason);
      if (errors.length) throw new AggregateError(errors, "Falló la limpieza de paneles");
    },
  };
  return registry;
}
export type PanelRegistry<View = unknown> = ReturnType<typeof createPanelRegistry<View>>;
