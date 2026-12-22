import test from "node:test";
import assert from "node:assert/strict";
import type { Plugin } from "@opencode/plugin/tui";
import { createController } from "../src/controller.ts";
import { createPreferencesMenu } from "../src/preferences.ts";
import { DEFAULT_PREFERENCES, groupSessions, preferences, type Settings } from "../src/model.ts";

function fixture(choices: (string | undefined)[] = [], initial?: Settings) {
  const settings: Settings = initial ?? { aliases: { p: "Mi proyecto" }, collapsed: { p: true }, visible: false };
  const menus: { options: { title: string; value: string; disabled?: boolean }[] }[] = [];
  let writes = 0;
  let confirmed = true;
  const host = {
    options: { keybind: "<leader>p" },
    storage: { store: () => [settings, async (change: (draft: Settings) => void) => { change(settings); writes++; }] },
    ui: {
      panel: { close: () => {} },
      dialog: {
        select: async (input: typeof menus[number]) => { menus.push(input); return choices.shift(); },
        confirm: async () => confirmed,
      },
      toast: { show: () => {} },
    },
  };
  const controller = createController(host as unknown as Plugin.Context, () => {});
  return { controller, settings, menus, host, writes: () => writes, confirm: (value: boolean) => { confirmed = value; },
    open: createPreferencesMenu(host as unknown as Plugin.Context, controller) };
}

test("los estados anteriores reciben los valores predeterminados sin escrituras ni pérdida de datos", () => {
  const f = fixture();
  assert.deepEqual(preferences(f.settings), { ...DEFAULT_PREFERENCES, shortcut: undefined });
  assert.equal(f.writes(), 0);
  assert.deepEqual(f.settings.aliases, { p: "Mi proyecto" });
  assert.deepEqual(f.settings.collapsed, { p: true });
  assert.equal(f.settings.visible, false);
});

test("el menú aplica las opciones y muestra su nuevo valor al volver", async () => {
  const f = fixture(["sort", "showEmptyProjects", "showCounts", "showPath", "showHelp", "autoRefresh", undefined]);
  await f.open();
  assert.deepEqual(preferences(f.settings), {
    position: "right",
    sort: "name", showEmptyProjects: false, showCounts: false, showPath: false,
    showHelp: false, autoRefresh: false, shortcut: undefined,
  });
  assert.equal(f.writes(), 6);
  assert.ok(f.menus[1]?.options.some(option => option.title === "Orden de proyectos: Nombre"));
  assert.ok(f.menus.at(-1)?.options.some(option => option.title === "Mostrar ruta al pie: No"));
  assert.ok(f.menus[0]?.options.find(option => option.value === "width")?.disabled);
});

test("el atajo elegido persiste y se puede volver al atajo configurado sin editar cli.json", async () => {
  const f = fixture(["shortcut", "ctrl+alt+j", undefined]);
  await f.open();
  assert.equal(f.controller.shortcut(), "ctrl+alt+j");
  const restarted = createController(f.host as unknown as Plugin.Context, () => {});
  assert.equal(restarted.shortcut(), "ctrl+alt+j");
  const openAgain = createPreferencesMenu({ ...f.host, ui: { ...f.host.ui, dialog: {
    ...f.host.ui.dialog, select: async () => ["shortcut", "configured", undefined][index++],
  } } } as unknown as Plugin.Context, restarted);
  let index = 0;
  await openAgain();
  assert.equal(restarted.shortcut(), "<leader>p");
  assert.equal(f.settings.shortcut, undefined);
  assert.equal(f.host.options.keybind, "<leader>p");
});

test("restaurar preferencias conserva alias, grupos plegados y visibilidad", async () => {
  const f = fixture(["reset", undefined], {
    aliases: { p: "Alias" }, collapsed: { p: true }, visible: false,
    showCounts: false, sort: "name", shortcut: "ctrl+alt+j",
  });
  await f.open();
  assert.deepEqual(f.settings, { aliases: { p: "Alias" }, collapsed: { p: true }, visible: false });
  assert.equal(f.controller.shortcut(), "<leader>p");
});

test("cancelar el diálogo o rechazar la restauración no escribe preferencias", async () => {
  const f = fixture(["shortcut", undefined, "reset", undefined]);
  f.confirm(false);
  await f.open();
  assert.equal(f.writes(), 0);
});

test("el menú no se abre dos veces y se puede volver a abrir después de cerrarlo", async () => {
  const f = fixture();
  await Promise.all([f.open(), f.open()]);
  assert.equal(f.menus.length, 1);
  await f.open();
  assert.equal(f.menus.length, 2);
  f.controller.dispose();
  await f.open();
  assert.equal(f.menus.length, 2);
});

test("orden alfabético usa los alias y permite omitir proyectos vacíos", () => {
  const groups = groupSessions({ projects: [
    { id: "a", canonical: "/a", time: {} }, { id: "z", canonical: "/z", time: {} },
    { id: "empty", canonical: "/empty", time: {} },
  ], sessions: [
    { id: "first", projectID: "a", time: { updated: 100 }, location: { directory: "/a" } },
    { id: "second", projectID: "z", time: { updated: 1 }, location: { directory: "/z" } },
  ] }, { a: "Zulu", z: "Alfa" }, preferences({ sort: "name", showEmptyProjects: false }));
  assert.deepEqual(groups.map(group => group.name), ["Alfa", "Zulu"]);
});
