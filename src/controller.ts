import type { Plugin } from "@opencode/plugin/tui";
import { alias, DEFAULT_KEYBIND, DEFAULT_PREFERENCES, groupSessions, loadSnapshot, PANEL_NAME, preferences, type Preferences, type Search, type Session, type Settings, type Snapshot } from "./model.ts";

import { createChatActions } from "./chat-actions.ts";

export interface State extends Snapshot { loading: boolean; error?: string; search: Search }

export interface PanelSurface { show: () => boolean; close: () => void; isVisible: () => boolean; focus?: () => void; isFocused?: () => boolean; returnToChat?: () => void }

export function createController(context: Plugin.Context, changed: () => void, surface?: PanelSurface) {
  const [settings, save] = context.storage.store<Settings>("preferences.v1", {
    initial: { aliases: {}, collapsed: {}, visible: true },
  });
  const state: State = { projects: [], sessions: [], loading: false, search: { query: "" } };
  let disposed = false;
  let pending = false;
  let active: Promise<void> | undefined;
  let searchDialog = false;
  let projectDialog = false;
  const requests = new AbortController();

  function report(error: unknown) {
    if (disposed) return;
    context.ui.toast.show({ title: "Proyectos", message: error instanceof Error ? error.message : String(error), variant: "error" });
  }

  async function persist(mutate: (draft: Settings) => void) {
    if (disposed) return;
    try { await save(mutate); if (!disposed) changed(); } catch (error) { report(error); }
  }

  async function editSearch(open: () => Promise<Search | undefined>) {
    if (disposed || searchDialog) return;
    searchDialog = true;
    try {
      const result = await open();
      if (result && !disposed) { state.search = result; changed(); }
    } catch (error) { report(error); }
    finally { searchDialog = false; }
  }

  function refresh(): Promise<void> {
    if (disposed) return Promise.resolve();
    pending = true;
    if (active) return active;
    active = (async () => {
      state.loading = true;
      changed();
      while (pending && !disposed) {
        pending = false;
        try {
          const snapshot = await loadSnapshot(context.client, requests.signal);
          if (disposed) break;
          Object.assign(state, snapshot, { error: undefined });
        } catch (error) {
          if (disposed) break;
          state.error = error instanceof Error ? error.message : String(error);
        }
        if (!disposed) changed();
      }
    })().finally(() => {
      active = undefined;
      state.loading = false;
      if (!disposed) changed();
    });
    return active;
  }

  function currentSessionID(): string | undefined {
    const route = context.ui.router.current();
    return route.type === "session" ? route.sessionID : undefined;
  }

  function show() {
    if (!currentSessionID()) {
      context.ui.toast.show({ message: "Abre un chat para mostrar el panel de proyectos.", variant: "info" });
      return false;
    }
    return surface ? surface.show() : context.ui.panel.open(PANEL_NAME, { presentation: "panel" });
  }

  function returnToChat() {
    if (surface) surface.returnToChat?.(); else context.keymap.dispatch("pane.focus.left");
  }

  async function hide() {
    if (surface?.isFocused?.()) returnToChat();
    if (surface) surface.close(); else context.ui.panel.close();
    await persist(draft => { draft.visible = false; });
  }

  async function toggle() {
    if (disposed) return;
    if (surface ? surface.isVisible() : context.ui.panel.current()?.name === PANEL_NAME) {
      if (surface?.isFocused && !surface.isFocused()) { surface.focus?.(); return; }
      await hide(); return;
    }
    if (show()) {
      await persist(draft => { draft.visible = true; });
      if (!disposed) surface?.focus?.();
      void refresh();
    }
  }

  async function rename(projectID: string, currentName: string) {
    const result = await context.ui.dialog.prompt({
      title: "Nombre visible del proyecto",
      description: "Solo cambia este panel. Deja vacío para restaurar el nombre original. Máximo 80 caracteres.",
      value: settings.aliases[projectID] ?? "",
      placeholder: currentName,
    });
    if (result === undefined || disposed) return;
    await persist(draft => {
      const value = alias(result);
      if (value) draft.aliases[projectID] = value;
      else delete draft.aliases[projectID];
    });
  }

  async function removeProject(projectID: string, name: string) {
    if (disposed || projectDialog) return;
    projectDialog = true;
    try {
      const action = await context.ui.dialog.select({
        title: `¿Seguro que desea borrar «${name}»?`, current: "cancel",
        options: [
          { value: "delete", title: "Borrar", description: "Elimina sus conversaciones, incluidas las archivadas. No se puede deshacer. Conserva la carpeta y el código." },
          { value: "hide", title: "Ocultar", description: "Conserva conversaciones y archivos. Recuperable desde Opciones → Proyectos quitados." },
          { value: "cancel", title: "Cancelar", description: "Conservar el proyecto sin cambios" },
        ],
      });
      if (disposed || (action !== "delete" && action !== "hide")) return;
      if (action === "delete" && !await deleteProjectSessions(projectID)) return;
      await persist(draft => { (draft.hiddenProjects ??= {})[projectID] = true; });
      if (settings.hiddenProjects?.[projectID] && state.search.projectID === projectID) { state.search = { ...state.search, projectID: undefined }; changed(); }
    } catch (error) { report(error); }
    finally { projectDialog = false; }
  }

  async function deleteProjectSessions(projectID: string) {
    // Read the full project history, independently of the panel's filters.
    const sessions = new Map<string, Session>();
    for (const archived of [false, true]) {
      let cursor: string | undefined;
      const visited = new Set<string>();
      do {
        const page = await context.client.session.list({ project: projectID, archived, parentID: null, limit: 100, order: "desc", cursor }, { signal: requests.signal });
        if (disposed) return false;
        for (const session of page.data) if (session.projectID === projectID && !session.parentID) sessions.set(session.id, session);
        cursor = page.cursor.next ?? undefined;
        if (cursor && visited.has(cursor)) throw new Error("El servidor repitió un cursor del historial. No se borró ninguna conversación.");
        if (cursor) visited.add(cursor);
      } while (cursor);
    }
    const options = (session: Session) => ({ headers: { "x-opencode-directory": encodeURIComponent(session.location.directory) }, signal: requests.signal });
    async function checkRunning(session: Session) {
      const active = await context.client.session.active(options(session));
      const family = new Set([session.id, ...context.data.session.family(session.id)]);
      if (Object.keys(active).some(id => family.has(id))) throw new Error("Detén las respuestas del proyecto antes de borrar sus conversaciones.");
      return family;
    }
    // Check every conversation before the first destructive operation.
    for (const session of sessions.values()) { await checkRunning(session); if (disposed) return false; }
    let deleted = 0;
    try {
      for (const session of sessions.values()) {
        const family = await checkRunning(session);
        if (disposed) return false;
        await context.client.session.remove({ sessionID: session.id }, options(session));
        deleted++;
        if (disposed) return false;
        state.sessions = state.sessions.filter(item => !family.has(item.id));
        if (context.ui.tabs.enabled()) for (const id of family) context.ui.tabs.close(id);
        if (family.has(currentSessionID() ?? "")) {
          const next = state.sessions.find(item => item.projectID !== projectID);
          context.ui.router.navigate(next ? { type: "session", sessionID: next.id } : { type: "home" });
        }
        await persist(draft => { for (const id of family) delete draft.favoriteSessions?.[id]; });
        changed();
      }
      return true;
    } catch (error) {
      throw new Error(`Se borraron ${deleted} conversaciones. El proyecto sigue visible para revisar las restantes. ${error instanceof Error ? error.message : String(error)}`);
    } finally { if (!disposed) await refresh(); }
  }

  async function projectActions(projectID: string, name: string) {
    if (disposed || projectDialog) return;
    projectDialog = true;
    let action: string | undefined;
    try {
      action = await context.ui.dialog.select({ title: name, options: [
        { value: "rename", title: "Cambiar alias", description: "Nombre local del proyecto en este panel" },
        { value: "remove", title: "Borrar…", description: "Elegir entre borrar conversaciones, ocultar el proyecto o cancelar" },
      ] });
    } catch (error) { report(error); }
    finally { projectDialog = false; }
    if (disposed) return;
    if (action === "rename") await rename(projectID, name);
    if (action === "remove") await removeProject(projectID, name);
  }

  async function restoreProjects() {
    if (disposed || projectDialog) return;
    projectDialog = true;
    try {
      const hidden = Object.keys(settings.hiddenProjects ?? {}).filter(id => settings.hiddenProjects?.[id]);
      if (!hidden.length) { context.ui.toast.show({ title: "Proyectos", message: "No hay proyectos quitados de la lista.", variant: "info" }); return; }
      const groups = groupSessions(state, settings.aliases, { ...preferences(settings), showEmptyProjects: true });
      const selected = await context.ui.dialog.select({ title: "Recuperar proyectos quitados", options: [
        { value: "all", title: "Recuperar todos", description: `${hidden.length} proyecto${hidden.length === 1 ? "" : "s"}` },
        ...hidden.map(id => ({ value: `project:${id}`, title: groups.find(group => group.id === id)?.name ?? settings.aliases[id] ?? id,
          description: groups.find(group => group.id === id)?.directory })),
      ] });
      if (!selected || disposed) return;
      await persist(draft => {
        if (selected === "all") delete draft.hiddenProjects;
        else if (selected.startsWith("project:")) delete draft.hiddenProjects?.[selected.slice(8)];
      });
    } catch (error) { report(error); }
    finally { projectDialog = false; }
  }

  return {
    settings, state, refresh, toggle, hide, rename, returnToChat, removeProject, projectActions, restoreProjects,
    favorite(kind: "project" | "session", id: string) {
      return persist(draft => {
        const key = kind === "project" ? "favoriteProjects" : "favoriteSessions";
        const entries = draft[key] ??= {};
        if (entries[id]) delete entries[id]; else entries[id] = true;
      });
    },
    search: () => editSearch(async () => {
      const result = await context.ui.dialog.prompt({
        title: "Buscar conversaciones", description: "Filtra los datos cargados por título, proyecto o ruta. Vacío para quitar el texto del filtro.",
        value: state.search.query, placeholder: "Título o proyecto…",
      });
      return result === undefined ? undefined : { ...state.search, query: result.trim() };
    }),
    filterProject: () => editSearch(async () => {
      const groups = groupSessions(state, settings.aliases, preferences(settings), settings);
      const result = await context.ui.dialog.select({
        title: "Filtrar por proyecto", current: state.search.projectID ?? "",
        options: [{ value: "", title: "Todos los proyectos" }, ...groups.map(group => ({
          value: group.id, title: group.name, description: group.directory,
        }))],
      });
      return result === undefined ? undefined : { ...state.search, projectID: result || undefined };
    }),
    clearSearch() { if (!disposed) { state.search = { query: "" }; changed(); } },
    ...createChatActions(context, { state, refresh, disposed: () => disposed, changed, report }),
    disposed: () => disposed,
    shortcut: () => settings.shortcut || (
      typeof context.options?.keybind === "string" && context.options.keybind.trim()
        ? context.options.keybind.trim() : DEFAULT_KEYBIND),
    setPreference<Key extends keyof Preferences>(key: Key, value: Preferences[Key]) {
      return persist(draft => {
        if (value === undefined) delete draft[key];
        else Object.assign(draft, { [key]: value });
      });
    },
    resetPreferences() {
      return persist(draft => {
        for (const key of Object.keys(DEFAULT_PREFERENCES) as (keyof Preferences)[]) delete draft[key];
        delete draft.shortcut;
      });
    },
    currentSessionID,
    routeChanged() {
      if (disposed || !currentSessionID()) return;
      if (settings.visible) show();
      void refresh();
    },
    collapse(projectID: string) { return persist(draft => { draft.collapsed[projectID] = !draft.collapsed[projectID]; }); },
    open(session: Session) {
      if (disposed) return;
      if (!context.ui.tabs.enabled() || !context.ui.tabs.focus(session.id))
        context.ui.router.navigate({ type: "session", sessionID: session.id });
    },
    dispose() { disposed = true; pending = false; requests.abort(); if (surface) surface.close(); else context.ui.panel.close(); },
  };
}

export type Controller = ReturnType<typeof createController>;
