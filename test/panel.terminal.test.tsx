import { test, expect } from "bun:test";
import { createTestRenderer } from "@opentui/core/testing";
import { render } from "@opentui/solid";
import { createSignal } from "solid-js";
import type { Plugin } from "@opencode/plugin/tui";
import { ProjectsPanel } from "../src/panel.tsx";
import { createController } from "../src/controller.ts";
import type { Settings } from "../src/model.ts";

test("42 columnas: favoritos y búsqueda conservan panel, editor, selección y plegados", async () => {
  const terminal = await createTestRenderer({ width: 100, height: 24 });
  const [revision, update] = createSignal(0);
  const settings: Settings = { aliases: {}, collapsed: { p: true }, visible: true };
  const layers: any[] = [];
  let prompt: string | undefined, navigations = 0, choice = "p";
  const context = {
    renderer: terminal.renderer,
    theme: { background: { raised: { base: "#111111" } }, text: { base: "#ffffff", muted: "#888888" } },
    client: new Proxy({}, { get() { throw new Error("No se permiten llamadas al servidor"); } }),
    storage: { store: () => [settings, async (mutate: (draft: Settings) => void) => { mutate(settings); }] },
    keymap: { layer: (fn: any) => { layers.push(fn); }, mode: { current: () => "base" } },
    ui: {
      panel: { close() {} }, dialog: { prompt: async () => prompt, select: async () => choice, confirm: async () => true },
      tabs: { enabled: () => false }, router: { navigate: () => navigations++ },
      toast: { show() {} },
    },
    app: { version: "2.6.4" },
  } as unknown as Plugin.Context;
  const controller = createController(context, () => update(value => value + 1));
  controller.state.projects = [{ id: "p", name: "OpenCode", canonical: "/dev/OpenCode", time: {} }];
  controller.state.sessions = [{ id: "a", projectID: "p", title: "Revisión del panel con un título largo para recortar al final", time: { updated: 1 }, location: { directory: "/dev/OpenCode" } }];
  const settle = async () => { await terminal.renderOnce(); await terminal.renderOnce(); };
  const command = async (bind: string) => { await layers.at(-1)().commands.find((c: any) => c.bind === bind).run(); await settle(); };
  try {
    await render(() => <box width="100%" height="100%" flexDirection="row">
      <box id="projects-region" width={42} height="100%">
        <ProjectsPanel managed context={context} panel={{ width: 42, focused: true, sessionID: "a", presentation: "panel", focus() {} } as any}
          controller={controller} revision={revision} shortcut="Ctrl+X P" openPreferences={async () => {}} openPath={() => {}} />
      </box>
      <box flexGrow={1}><text>Chat</text><box flexGrow={1} /><textarea id="projects-composer" height={3} placeholder="Escribir mensaje" /></box>
    </box>, terminal.renderer);
    await settle();
    const region = terminal.renderer.root.findDescendantById("projects-region")!;
    const composer = terminal.renderer.root.findDescendantById("projects-composer")!;
    const position = [composer.x, composer.y, composer.width, composer.height];
    expect(region.width).toBe(42); expect(region.height).toBe(24);
    await command("c");
    choice = "hide"; await command("delete"); await Bun.sleep(0); await settle();
    expect(settings.hiddenProjects?.p).toBe(true);
    expect(terminal.captureCharFrame()).not.toContain("OpenCode (");
    expect(controller.state.sessions).toHaveLength(1);
    choice = "all"; await controller.restoreProjects(); await settle(); choice = "p";
    expect(terminal.captureCharFrame()).toContain("OpenCode (");
    expect([composer.x, composer.y, composer.width, composer.height]).toEqual(position);
    expect(terminal.captureCharFrame()).not.toContain("Revisión");
    await command("f"); expect(settings.favoriteProjects?.p).toBe(true);
    expect(terminal.captureCharFrame()).toContain("\uf005");
    prompt = "REVISION"; await command("/");
    expect(terminal.captureCharFrame()).toContain("Revisión del panel");
    expect(terminal.captureCharFrame()).toContain("Filtro:");
    expect(terminal.captureCharFrame()).not.toContain("…");
    expect(settings.collapsed.p).toBe(true);
    await command("down"); await command("f");
    expect(settings.favoriteSessions?.a).toBe(true); expect(navigations).toBe(0);
    // Clicking the star removes it without opening the chat.
    const lines = terminal.captureCharFrame().split("\n");
    const row = lines.findIndex(line => line.includes("Revisión del panel"));
    await terminal.mockMouse.click(1, row); await settle();
    expect(settings.favoriteSessions?.a).toBeUndefined(); expect(navigations).toBe(0);
    await command("c");
    expect(terminal.captureCharFrame()).not.toContain("Revisión");
    expect(settings.collapsed.p).toBe(true);
    await command("p"); expect(controller.state.search.projectID).toBe("p");
    expect(terminal.captureCharFrame()).toContain("Revisión del panel");
    prompt = "sin coincidencias"; await command("/");
    expect(terminal.captureCharFrame()).toContain("Sin coincidencias.");
    expect([composer.x, composer.y, composer.width, composer.height]).toEqual(position);
    expect(region.width).toBe(42); expect(region.height).toBe(24);
  } finally { controller.dispose(); await terminal.dispose(); }
});
