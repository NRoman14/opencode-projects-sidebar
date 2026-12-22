import type { Plugin } from "@opencode/plugin/tui";
import type { PanelInput } from "@opencode/plugin/tui/context";
import { measureEditText, type BoxRenderable, type ScrollBoxRenderable } from "@opentui/core";
import { createEffect, createMemo, createSignal, For, onCleanup, Show, type Accessor } from "solid-js";
import { filterGroups, groupSessions, label, preferences, rowsFor, type Row } from "./model.ts";
import type { Controller } from "./controller.ts";
import { placeOnLeft } from "./placement.ts";
import { abbreviatePath } from "./path.ts";
import { onLeftClick } from "./mouse.ts";

export function ProjectsPanel(props: {
  managed?: boolean; context: Plugin.Context; panel: PanelInput; controller: Controller; revision: Accessor<number>; shortcut: string;
  openPreferences: () => Promise<void>; openPath: (path: string) => void;
}) {
  const { context, controller } = props;
  const theme = context.theme;
  let scroll: ScrollBoxRenderable | undefined;
  let root: BoxRenderable | undefined;
  const [selected, select] = createSignal("");
  const view = createMemo(() => { props.revision(); return preferences(controller.settings); });
  const filtering = () => { props.revision(); return !!(controller.state.search.query || controller.state.search.projectID); };
  const groups = createMemo(() => {
    props.revision();
    return filterGroups(groupSessions(controller.state, controller.settings.aliases, view(), controller.settings), controller.state.search, controller.state.projects);
  });
  const rows = createMemo(() => rowsFor(groups(), filtering() ? {} : controller.settings.collapsed));
  const filterLabel = () => {
    props.revision();
    const search = controller.state.search;
    const project = search.projectID ? controller.settings.aliases[search.projectID]
      || controller.state.projects.find(project => project.id === search.projectID)?.name
      || controller.state.projects.find(project => project.id === search.projectID)?.canonical || search.projectID : "";
    return [project, search.query && `“${label(search.query)}”`].filter(Boolean).join(" · ");
  };
  const current = () => rows().find(row => row.key === selected());
  const directory = () => current()?.group.directory ?? "";
  const shortPath = () => abbreviatePath(directory(), Math.max(0, props.panel.width - 2),
    text => measureEditText(text, { widthMethod: context.renderer.widthMethod }));
  const status = () => { props.revision(); return controller.state; };
  const [leftApplied, setLeftApplied] = createSignal(false);
  const shouldPlaceLeft = createMemo(() => !props.managed && view().position === "left" && props.panel.presentation === "panel");

  createEffect(() => {
    if (!shouldPlaceLeft()) return;
    let restore: (() => void) | undefined;
    // The host mounts its native divider after the panel's children.
    const timer = setTimeout(() => {
      if (!root || root.isDestroyed) return;
      const result = placeOnLeft(root, context.app.version);
      restore = result.restore;
      setLeftApplied(result.applied);
      if (!result.applied) {
        context.ui.toast.show({ title: "Posición del panel", message: result.reason!, variant: "info" });
        void controller.setPreference("position", "right");
      }
    }, 0);
    onCleanup(() => { clearTimeout(timer); restore?.(); setLeftApplied(false); });
  });

  context.keymap.layer(() => ({
    mode: "global", priority: 20,
    enabled: () => leftApplied() && context.keymap.mode.current() === "base",
    commands: [
      { bind: "<leader>left", run: props.panel.focus },
      { bind: "<leader>right", run: () => context.keymap.dispatch("pane.focus.left") },
    ],
  }));

  createEffect(() => {
    const items = rows();
    if (!items.some(row => row.key === selected())) {
      const active = items.find(row => row.kind === "session" && row.session.id === props.panel.sessionID);
      select(active?.key ?? items[0]?.key ?? "");
    }
    const index = items.findIndex(row => row.key === selected());
    if (index >= 0) scroll?.scrollTo(Math.max(0, index - 2));
  });

  function move(delta: number) {
    const items = rows();
    if (!items.length) return;
    const index = Math.max(0, Math.min(items.length - 1, items.findIndex(row => row.key === selected()) + delta));
    select(items[index]!.key);
    scroll?.scrollTo(Math.max(0, index - 2));
  }

  function activate(row: Row | undefined) {
    if (!row) return;
    select(row.key);
    if (row.kind === "project") { if (!filtering()) void controller.collapse(row.group.id); }
    else controller.open(row.session);
  }

  function rename(row: Row | undefined) {
    if (row?.kind === "session") void controller.renameSession(row.session);
    else if (row) void controller.rename(row.group.id, row.group.name);
  }

  function actions(row: Row | undefined) {
    if (row?.kind === "session") void controller.sessionActions(row.session);
    else if (row) void controller.projectActions(row.group.id, row.group.name);
  }

  function favorite(row: Row | undefined) {
    if (!row) return;
    select(row.key);
    void controller.favorite(row.kind, row.kind === "session" ? row.session.id : row.group.id);
  }

  const isFavorite = (row: Row) => {
    props.revision();
    return row.kind === "session" ? controller.settings.favoriteSessions?.[row.session.id] : controller.settings.favoriteProjects?.[row.group.id];
  };

  context.keymap.layer(() => ({
    mode: "base", priority: 40,
    enabled: () => props.panel.focused,
    commands: [
      { bind: "up", run: () => move(-1) },
      { bind: "down", run: () => move(1) },
      { bind: "return", run: () => activate(current()) },
      { bind: "space", run: () => { const row = current(); if (row && !filtering()) void controller.collapse(row.group.id); } },
      { bind: "r", run: () => rename(current()) },
      { bind: "f2", run: () => rename(current()) },
      { bind: "m", run: () => actions(current()) },
      { bind: "f", run: () => favorite(current()) },
      { bind: "/", run: controller.search },
      { bind: "p", run: controller.filterProject },
      { bind: "c", run: controller.clearSearch },
      { bind: "delete", run: () => { const row = current(); if (row?.kind === "session") void controller.deleteSession(row.session); else if (row) void controller.removeProject(row.group.id, row.group.name); } },
      { bind: "f5", run: () => { void controller.refresh(); } },
      { bind: "o", run: props.openPreferences },
      { bind: "escape", run: controller.returnToChat },
    ],
  }));

  return (
    <box ref={value => { root = value; }} flexGrow={1} height="100%" paddingLeft={1} paddingRight={1} backgroundColor={theme.background.raised.base}
      onMouseDown={() => props.panel.focus()}>
      <Show when={!props.managed}><box flexDirection="row" justifyContent="space-between" flexShrink={0}>
        <text fg={theme.text.base}><b>{props.panel.focused ? "Proyectos ●" : "Proyectos"}</b></text>
        <box flexDirection="row" gap={1}>
          <text fg={theme.text.muted} onMouseUp={onLeftClick(() => { void props.openPreferences(); })}>[Opciones]</text>
          <text fg={theme.text.muted} onMouseUp={onLeftClick(() => { void controller.hide(); })}>[×]</text>
        </box>
      </box>
      <text fg={theme.text.muted} flexShrink={0}>{props.shortcut} · mostrar / enfocar / ocultar</text></Show>
      <box flexDirection="row" gap={1} flexShrink={0} height={1}>
        <text fg={theme.text.base} onMouseUp={onLeftClick(() => actions(current()))}>[Acciones]</text>
        <text fg={theme.text.base} onMouseUp={onLeftClick(() => { void controller.search(); })}>[Buscar]</text>
        <text fg={theme.text.base} onMouseUp={onLeftClick(() => { void controller.filterProject(); })}>{'[\uf0b0]'}</text>
        <text fg={theme.text.base} onMouseUp={onLeftClick(() => { void controller.refresh(); })}>{'[\uf021]'}</text>
        <Show when={props.managed}>
          <text fg={theme.text.muted} onMouseUp={onLeftClick(() => { void props.openPreferences(); })}>{'[\uf013]'}</text>
          <text fg={theme.text.muted} onMouseUp={onLeftClick(() => { void controller.hide(); })}>[×]</text>
        </Show>
      </box>
      <Show when={filtering()}><box flexDirection="row" flexShrink={0} height={1}>
        <text fg={theme.text.muted} flexGrow={1} minWidth={0} wrapMode="none" truncate={false}>Filtro: {filterLabel()}</text>
        <text fg={theme.text.base} flexShrink={0} onMouseUp={onLeftClick(controller.clearSearch)}>[×]</text>
      </box></Show>
      <Show when={status().loading}><text fg={theme.text.muted}>Actualizando…</text></Show>
      <Show when={status().error}><text fg={theme.text.base}>No se pudo actualizar. F5 para reintentar. Se conserva la lista anterior.</text></Show>
      <scrollbox flexGrow={1} minHeight={0} ref={value => { scroll = value; }}
        horizontalScrollbarOptions={{ visible: false }}>
        <For each={rows()}>{row => (
          <box flexDirection="row" flexShrink={0}
            backgroundColor={selected() === row.key ? "#ffffff" : undefined}>
            <text width={2} flexShrink={0} fg={selected() === row.key ? "#000000" : theme.text.muted}
              onMouseUp={onLeftClick(() => favorite(row))}>{isFavorite(row) ? '\uf005 ' : '\uf006 '}</text>
            <Show when={row.kind === "project"} fallback={
              <>
                <text fg={selected() === row.key ? "#000000" : theme.text.base} flexGrow={1} minWidth={0} wrapMode="none" truncate={false} onMouseUp={onLeftClick(() => activate(row))}>
                  {row.kind === "session" ? `${row.session.id === props.panel.sessionID ? "●" : " "}   ${label(row.session.title ?? "") || "Chat sin título"}` : ""}
                </text>
                <text fg={selected() === row.key ? "#000000" : theme.text.muted} width={3} flexShrink={0} onMouseUp={onLeftClick(() => { select(row.key); actions(row); })}>{' \uf142 '}</text>
              </>
            }>
              <text fg={selected() === row.key ? "#000000" : theme.text.base} flexGrow={1} minWidth={0} wrapMode="none" truncate={false} onMouseUp={onLeftClick(() => activate(row))}>
                <b>{`${!filtering() && controller.settings.collapsed[row.group.id] ? "▸" : "▾"} ${row.group.name}${view().showCounts ? ` (${row.group.sessions.length})` : ""}`}</b>
              </text>
              <text fg={selected() === row.key ? "#000000" : theme.text.muted} width={3} flexShrink={0} onMouseUp={onLeftClick(() => { select(row.key); rename(row); })}>{' \uf040 '}</text>
              <text fg={selected() === row.key ? "#000000" : theme.text.muted} width={3} flexShrink={0} onMouseUp={onLeftClick(() => { select(row.key); actions(row); })}>{' \uf142 '}</text>
            </Show>
          </box>
        )}</For>
        <Show when={!rows().length && !status().loading}>
          <text fg={theme.text.muted}>{status().error ? "Sin datos disponibles." : filtering() ? "Sin coincidencias." : "No hay proyectos ni chats en este servidor."}</text>
        </Show>
      </scrollbox>
      <Show when={view().showPath}>
        <text fg={theme.text.muted} flexShrink={0} wrapMode="none" width="100%"
          onMouseUp={onLeftClick(() => props.openPath(directory()))}>
          {shortPath()}
        </text>
      </Show>
      <Show when={view().showHelp}>
        <text fg={theme.text.muted} flexShrink={0}>↑↓ mover · Enter abrir · Espacio plegar</text>
        <text fg={theme.text.muted} flexShrink={0}>F fav · / buscar · P proyecto · C limpiar</text>
      </Show>
    </box>
  );
}
