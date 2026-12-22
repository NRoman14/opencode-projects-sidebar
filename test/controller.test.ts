import test from "node:test";
import assert from "node:assert/strict";
import type { Plugin } from "@opencode/plugin/tui";
import { createController } from "../src/controller.ts";
import { PANEL_NAME, groupSessions, preferences, type Settings, type Session } from "../src/model.ts";

function fixture(initial?: Settings) {
  const settings = initial ?? { aliases: {}, collapsed: {}, visible: true };
  const writes: string[] = [];
  const navigations: unknown[] = [];
  const toasts: unknown[] = [];
  let current: { name: string; sessionID: string } | undefined;
  let route: { type: "home" } | { type: "session"; sessionID: string } = { type: "session", sessionID: "a" };
  let prompt: string | undefined;
  let tabs = false;
  let fail = false;
  let loads = 0;
  let confirmation: boolean | undefined = true, failSave = false;
  let onConfirm = () => {};
  const focused: string[] = [];
  const chat: Session = { id: "a", projectID: "p1", location: { directory: "C:\\dev\\folder" }, time: { updated: 1 } };
  const host = {
    storage: { store: () => [settings, async (mutate: (draft: Settings) => void) => { if (failSave) throw new Error("No se pudo guardar"); mutate(settings); writes.push("plugin-state"); }] },
    client: {
      project: { list: async () => [] },
      session: { list: async () => { loads++; if (fail) throw new Error("desconectado"); return { data: [chat], cursor: {} }; } },
    },
    ui: {
      panel: {
        current: () => current,
        open: (name: string) => { if (route.type !== "session") return false; current = { name, sessionID: route.sessionID }; return true; },
        close: () => { current = undefined; },
      },
      router: { current: () => route, navigate: (value: unknown) => { navigations.push(value); } },
      tabs: { enabled: () => tabs, focus: (id: string) => { focused.push(id); return true; } },
      dialog: { prompt: async () => prompt, select: async (input: { current?: string }) => {
        if (input.current === "cancel") { onConfirm(); return confirmation ? "hide" : "cancel"; }
        return prompt;
      }, confirm: async () => { onConfirm(); return confirmation; } },
      toast: { show: (value: unknown) => { toasts.push(value); } },
    },
  };
  let updates = 0;
  const controller = createController(host as unknown as Plugin.Context, () => updates++);
  return {
    controller, settings, writes, navigations, focused, toasts, chat, host,
    panel: () => current,
    updates: () => updates,
    loads: () => loads,
    prompt: (value: string | undefined) => { prompt = value; },
    route: (value: typeof route) => { route = value; },
    tabs: () => { tabs = true; },
    fail: () => { fail = true; },
    confirm: (value: boolean | undefined) => { confirmation = value; },
    failSave: () => { failSave = true; },
    onConfirm: (callback: () => void) => { onConfirm = callback; },
  };
}

test("quitar proyectos vacíos y con chats solo cambia la lista local; persiste y permite recuperarlos", async () => {
  const f = fixture({ aliases: { empty: "Vacío" }, collapsed: {}, visible: true, favoriteProjects: { empty: true } });
  f.controller.state.projects = [
    { id: "empty", canonical: "C:/empty", time: {} }, { id: "p1", canonical: "C:/folder", time: {} },
  ];
  f.controller.state.sessions = [f.chat];
  f.controller.state.search = { query: "texto", projectID: "empty" };
  const groups = () => groupSessions(f.controller.state, f.settings.aliases, preferences(f.settings), f.settings);
  await f.controller.removeProject("empty", "Vacío");
  assert.deepEqual(groups().map(group => group.id), ["p1"]);
  assert.equal(f.controller.state.search.projectID, undefined);
  assert.equal(f.controller.state.search.query, "texto");
  await f.controller.removeProject("p1", "Con chats");
  assert.equal(groups().length, 0);
  assert.deepEqual(f.controller.state.sessions, [f.chat]);
  assert.equal(f.loads(), 0); assert.equal(f.navigations.length, 0);
  const restarted = createController(f.host as unknown as Plugin.Context, () => {});
  assert.deepEqual(restarted.settings.hiddenProjects, { empty: true, p1: true });
  await restarted.resetPreferences();
  assert.deepEqual(f.settings.hiddenProjects, { empty: true, p1: true });
  f.prompt("project:empty"); await f.controller.restoreProjects();
  assert.deepEqual(groups().map(group => group.id), ["empty"]);
  assert.equal(f.settings.aliases.empty, "Vacío"); assert.equal(f.settings.favoriteProjects?.empty, true);
  f.prompt("all"); await f.controller.restoreProjects();
  assert.equal(groups().length, 2); assert.equal(f.settings.hiddenProjects, undefined);
  restarted.dispose(); f.controller.dispose();
});

test("cancelar, fallar al guardar o cerrar durante la confirmación conserva el proyecto", async () => {
  for (const mode of ["cancel", "fail", "dispose"]) {
    const f = fixture();
    if (mode === "cancel") f.confirm(false);
    if (mode === "fail") f.failSave();
    if (mode === "dispose") f.onConfirm(() => f.controller.dispose());
    f.controller.state.search = { query: "", projectID: "p1" };
    await f.controller.removeProject("p1", "Proyecto");
    assert.equal(f.settings.hiddenProjects, undefined, mode);
    assert.equal(f.controller.state.search.projectID, "p1", mode);
    assert.equal(f.writes.length, 0, mode);
    f.controller.dispose();
  }
});

test("el menú de proyecto permite quitarlo y restaurar puede cancelarse", async () => {
  const f = fixture();
  f.prompt("remove"); await f.controller.projectActions("p1", "Proyecto");
  assert.equal(f.settings.hiddenProjects?.p1, true);
  f.prompt(undefined); await f.controller.restoreProjects();
  assert.equal(f.settings.hiddenProjects?.p1, true);
  assert.equal(f.loads(), 0); f.controller.dispose();
});

test("borrar recorre historial archivado y paginado, conserva otros proyectos y cierra el chat borrado", async () => {
  const f = fixture();
  const archived = { ...f.chat, id: "archived", time: { updated: 0, archived: 1 } };
  const worktree = { ...f.chat, id: "worktree", location: { directory: "C:/worktree" } };
  const other = { ...f.chat, id: "other", projectID: "p2" };
  f.controller.state.sessions = [f.chat, worktree, other];
  const removed: string[] = [], closed: string[] = [], requests: any[] = [];
  const host = f.host as any;
  host.data = { session: { family: (id: string) => id === "a" ? ["child"] : [] } };
  host.ui.tabs.close = (id: string) => closed.push(id);
  host.ui.dialog.select = async (input: any) => {
    assert.equal(input.current, "cancel");
    assert.deepEqual(input.options.map((item: any) => item.title), ["Borrar", "Ocultar", "Cancelar"]);
    return "delete";
  };
  host.client.session.active = async () => ({});
  host.client.session.list = async (input: any) => {
    if (!input.project) return { data: [other], cursor: {} };
    requests.push(input);
    return input.archived ? { data: [archived], cursor: {} }
      : input.cursor ? { data: [worktree, other], cursor: {} } : { data: [f.chat], cursor: { next: "page2" } };
  };
  host.client.session.remove = async (input: any, options: any) => {
    removed.push(input.sessionID);
    if (input.sessionID === "worktree") assert.equal(options.headers["x-opencode-directory"], encodeURIComponent("C:/worktree"));
  };
  f.tabs();
  await f.controller.removeProject("p1", "Proyecto");
  assert.deepEqual(removed, ["a", "worktree", "archived"]);
  assert.deepEqual(closed, ["a", "child", "worktree", "archived"]);
  assert.deepEqual(requests.map(input => [input.archived, input.cursor]), [[false, undefined], [false, "page2"], [true, undefined]]);
  assert.equal(f.settings.hiddenProjects?.p1, true);
  assert.deepEqual(f.controller.state.sessions, [other]);
  assert.deepEqual(f.navigations[0], { type: "session", sessionID: "other" });
  f.controller.dispose();
});

test("cancelar no consulta el servidor; actividad, errores y cierre impiden completar el borrado", async () => {
  for (const mode of ["cancel", "escape", "active", "list-error", "partial", "dispose", "cursor"]) {
    const f = fixture();
    const host = f.host as any;
    const second = { ...f.chat, id: "b" };
    let reads = 0;
    const removed: string[] = [];
    host.data = { session: { family: () => ["child"] } };
    host.ui.dialog.select = async () => mode === "cancel" ? "cancel" : mode === "escape" ? undefined : "delete";
    host.client.session.list = async (input: any) => {
      reads++;
      if (mode === "list-error") throw new Error("Sin conexión");
      return { data: [f.chat, second], cursor: mode === "cursor" ? { next: "loop" } : {} };
    };
    host.client.session.active = async () => {
      if (mode === "dispose") f.controller.dispose();
      return mode === "active" ? { child: {} } : {};
    };
    host.client.session.remove = async ({ sessionID }: any) => {
      if (sessionID === "b") throw new Error("No se pudo borrar");
      removed.push(sessionID);
    };
    f.route({ type: "home" });
    await f.controller.removeProject("p1", "Proyecto");
    assert.equal(f.settings.hiddenProjects?.p1, undefined, mode);
    assert.deepEqual(removed, mode === "partial" ? ["a"] : [], mode);
    if (mode === "cancel" || mode === "escape") assert.equal(reads, 0);
    if (mode === "partial") assert.match(JSON.stringify(f.toasts), /Se borraron 1 conversaciones/);
    f.controller.dispose();
  }
});

test("un proyecto vacío puede borrarse; una respuesta iniciada durante la comprobación bloquea el borrado", async () => {
  for (const empty of [true, false]) {
    const f = fixture();
    const host = f.host as any;
    let checks = 0, removes = 0;
    host.data = { session: { family: () => [] } };
    host.ui.dialog.select = async () => "delete";
    host.client.session.list = async () => ({ data: empty ? [] : [f.chat], cursor: {} });
    host.client.session.active = async () => ++checks === 2 ? { a: {} } : {};
    host.client.session.remove = async () => removes++;
    await f.controller.removeProject("p1", "Proyecto");
    assert.equal(f.settings.hiddenProjects?.p1, empty ? true : undefined);
    assert.equal(removes, 0);
    if (!empty) assert.match(JSON.stringify(f.toasts), /Detén las respuestas/);
    f.controller.dispose();
  }
});

test("el atajo alterna el panel y persiste su preferencia sin tocar configuración del host", async () => {
  const f = fixture();
  await f.controller.toggle();
  assert.equal(f.panel()?.name, PANEL_NAME);
  await f.controller.toggle();
  assert.equal(f.panel(), undefined);
  assert.equal(f.settings.visible, false);
  await f.controller.toggle();
  assert.equal(f.panel()?.name, PANEL_NAME);
  assert.ok(f.writes.every(write => write === "plugin-state"));
});

test("favoritos persisten y restaurar preferencias conserva favoritos, alias y grupos", async () => {
  const f = fixture({ aliases: { p1: "Tienda" }, collapsed: { p1: true }, visible: true, sort: "name" });
  assert.equal(f.writes.length, 0);
  await f.controller.favorite("project", "p1"); await f.controller.favorite("session", "a");
  const restarted = createController(f.host as unknown as Plugin.Context, () => {});
  assert.deepEqual(restarted.settings.favoriteProjects, { p1: true });
  assert.deepEqual(restarted.settings.favoriteSessions, { a: true });
  await restarted.resetPreferences();
  assert.deepEqual(f.settings.favoriteProjects, { p1: true });
  assert.deepEqual(f.settings.favoriteSessions, { a: true });
  assert.deepEqual(f.settings.collapsed, { p1: true });
  assert.deepEqual(f.settings.aliases, { p1: "Tienda" });
  await restarted.favorite("session", "a");
  assert.deepEqual(f.settings.favoriteSessions, {});
  assert.equal(f.loads(), 0); assert.equal(f.navigations.length, 0);
  restarted.dispose(); f.controller.dispose();
});

test("buscar y filtrar son temporales, cancelables y no llaman al servidor ni escriben preferencias", async () => {
  const f = fixture();
  f.controller.state.sessions = [f.chat];
  f.prompt("  revisión  "); await f.controller.search();
  assert.deepEqual(f.controller.state.search, { query: "revisión" });
  f.prompt("p1"); await f.controller.filterProject();
  assert.deepEqual(f.controller.state.search, { query: "revisión", projectID: "p1" });
  f.prompt(undefined); await f.controller.search(); await f.controller.filterProject();
  assert.deepEqual(f.controller.state.search, { query: "revisión", projectID: "p1" });
  f.controller.clearSearch();
  assert.deepEqual(f.controller.state.search, { query: "" });
  assert.equal(f.loads(), 0); assert.equal(f.writes.length, 0); assert.equal(f.navigations.length, 0);
  f.controller.dispose();
});

test("no intenta crear un panel fuera de un chat", async () => {
  const f = fixture();
  f.route({ type: "home" });
  await f.controller.toggle();
  assert.equal(f.panel(), undefined);
  assert.equal(f.writes.length, 0);
  assert.equal(f.toasts.length, 1);
});

test("ocultar se mantiene al cambiar de chat y reiniciar el controlador", async () => {
  const f = fixture();
  await f.controller.hide();
  f.route({ type: "session", sessionID: "b" });
  f.controller.routeChanged();
  assert.equal(f.panel(), undefined);
  const restarted = createController(f.host as unknown as Plugin.Context, () => {});
  restarted.routeChanged();
  assert.equal(f.panel(), undefined);
  restarted.dispose();
});

test("guarda alias locales, permite cancelar y restaura el nombre dejando vacío", async () => {
  const f = fixture();
  f.prompt("  Mi tienda  ");
  await f.controller.rename("p1", "folder");
  assert.equal(f.settings.aliases.p1, "Mi tienda");
  assert.equal(f.chat.location.directory, "C:\\dev\\folder");
  const restarted = createController(f.host as unknown as Plugin.Context, () => {});
  assert.equal(restarted.settings.aliases.p1, "Mi tienda");
  f.prompt(undefined);
  await f.controller.rename("p1", "folder");
  assert.equal(f.settings.aliases.p1, "Mi tienda");
  f.prompt("   ");
  await f.controller.rename("p1", "folder");
  assert.equal(f.settings.aliases.p1, undefined);
  restarted.dispose();
});

test("abre sesiones mediante navegación pública o pestañas, sin generar mensajes", () => {
  const f = fixture();
  f.controller.open(f.chat);
  assert.deepEqual(f.navigations, [{ type: "session", sessionID: "a" }]);
  f.tabs();
  f.controller.open(f.chat);
  assert.deepEqual(f.focused, ["a"]);
  assert.equal(f.navigations.length, 1);
});

test("un fallo de actualización conserva la última lista completa", async () => {
  const f = fixture();
  await f.controller.refresh();
  const previous = structuredClone(f.controller.state.sessions);
  f.fail();
  await f.controller.refresh();
  assert.deepEqual(f.controller.state.sessions, previous);
  assert.match(f.controller.state.error!, /desconectado/);
  assert.equal(f.controller.state.loading, false);
});

test("agrupa peticiones simultáneas y relee una vez si llegan cambios durante la carga", async () => {
  const f = fixture();
  const first = f.controller.refresh();
  const second = f.controller.refresh();
  const third = f.controller.refresh();
  assert.equal(first, second);
  assert.equal(second, third);
  await first;
  assert.equal(f.loads(), 2);
});

test("al desactivar descarta respuestas en curso y cierra su panel", async () => {
  const f = fixture();
  const request = f.controller.refresh();
  f.controller.dispose();
  const updatesAtDispose = f.updates();
  await request;
  assert.equal(f.updates(), updatesAtDispose);
  assert.deepEqual(f.controller.state.sessions, []);
  assert.equal(f.panel(), undefined);
  await f.controller.toggle();
  assert.equal(f.panel(), undefined);
});

test("el gestor alterna Proyectos sin abrir ni cerrar el panel nativo y conserva preferencias", async () => {
  const f = fixture({ aliases: { p1: "Mi tienda" }, collapsed: { p1: true }, visible: true, position: "left", showCounts: false });
  let available = true; let closes = 0;
  f.host.ui.panel.open("native-test");
  const managed = createController(f.host as unknown as Plugin.Context, () => {}, {
    show: () => available, close: () => { closes++; }, isVisible: () => f.settings.visible,
  });
  await managed.toggle(); assert.equal(f.settings.visible, false); assert.equal(f.panel()?.name, "native-test");
  managed.routeChanged(); assert.equal(f.settings.visible, false);
  available = false; await managed.toggle(); assert.equal(f.settings.visible, false);
  available = true; await managed.toggle(); assert.equal(f.settings.visible, true);
  assert.equal(f.settings.aliases.p1, "Mi tienda"); assert.equal(f.settings.collapsed.p1, true);
  assert.equal(f.settings.position, "left"); assert.equal(f.settings.showCounts, false);
  managed.dispose(); assert.equal(closes, 2); assert.equal(f.panel()?.name, "native-test"); f.controller.dispose();
});

test("el atajo muestra y enfoca, enfoca si está visible y solo oculta si ya tiene el foco", async () => {
  const f = fixture({ aliases: { p1: "Tienda" }, collapsed: { p1: true }, visible: true, position: "left" });
  let focused = false, focuses = 0, chat = 0;
  const managed = createController(f.host as unknown as Plugin.Context, () => {}, {
    show: () => true, close: () => {}, isVisible: () => f.settings.visible,
    isFocused: () => focused, focus: () => { focused = true; focuses++; },
    returnToChat: () => { focused = false; chat++; },
  });
  await managed.toggle(); assert.equal(f.settings.visible, true); assert.equal(focused, true);
  assert.equal(f.writes.length, 0); assert.equal(focuses, 1);
  managed.returnToChat(); assert.equal(focused, false); assert.equal(f.settings.visible, true); assert.equal(f.writes.length, 0);
  await managed.toggle(); assert.equal(focused, true); assert.equal(f.settings.visible, true);
  await managed.toggle(); assert.equal(f.settings.visible, false); assert.equal(focused, false); assert.equal(chat, 2);
  await managed.toggle(); assert.equal(f.settings.visible, true); assert.equal(focused, true);
  assert.deepEqual(f.settings.aliases, { p1: "Tienda" }); assert.deepEqual(f.settings.collapsed, { p1: true });
  managed.dispose(); f.controller.dispose();
});
