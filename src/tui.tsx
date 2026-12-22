import { Plugin } from "@opencode/plugin/tui";
import { createEffect, createSignal, on } from "solid-js";
import { getPanelRegistry } from "../../shared/panels/registry.ts";
import { createController } from "./controller.ts";
import { PANEL_NAME, preferences, REFRESH_EVENTS } from "./model.ts";
import { ProjectsPanel } from "./panel.tsx";
import { createPreferencesMenu } from "./preferences.ts";
import { createPathDialog } from "./path-dialog.tsx";

export default Plugin.define({
  id: "personal.projects-sidebar",
  setup(context) {
    const registry = getPanelRegistry(context.renderer);
    const [revision, updateRevision] = createSignal(0);
    const controller = createController(context, () => {
      updateRevision(value => value + 1); registry.invalidate();
    }, {
      show: () => {
        if (registry.available()) { registry.reveal(); return true; }
        context.ui.toast.show({ title: "Proyectos", message: "Activa también panel-manager para mostrar la barra independiente.", variant: "info" });
        return false;
      },
      close: () => {},
      focus: () => { registry.focus(PANEL_NAME); },
      isFocused: () => registry.isFocused(PANEL_NAME),
      returnToChat: () => registry.returnToChat(),
      isVisible: () => controller.settings.visible && registry.displayed(),
    });
    const pathDialog = createPathDialog(context);
    const openPreferences = createPreferencesMenu(context, controller);
    const commandID = "personal.projects.toggle";
    const unregister = registry.register({
      id: PANEL_NAME, title: "Proyectos",
      side: () => preferences(controller.settings).position,
      isVisible: () => controller.settings.visible,
      onVisibilityChange: async visible => {
        if (visible && !controller.settings.visible) await controller.toggle();
        else if (!visible) await controller.hide();
      },
      render: panel => <ProjectsPanel context={context} managed panel={{
        name: PANEL_NAME, get sessionID() { return panel.sessionID ?? ""; },
        get width() { return panel.width; }, presentation: "panel",
        get focused() { return panel.focused; }, focus: () => panel.focus?.(),
        close: () => { void controller.hide(); }, toggleFullscreen() {},
      }} controller={controller} revision={revision}
        shortcut={context.keymap.shortcuts(commandID).join(" / ") || controller.shortcut()}
        openPreferences={openPreferences} openPath={pathDialog.open} />,
    });
    context.keymap.layer(() => ({
      mode: "global",
      commands: [{
        id: commandID, title: "Mostrar, enfocar u ocultar Proyectos", group: "Proyectos",
        bind: controller.shortcut(), palette: true, slash: { name: "proyectos" }, run: controller.toggle,
      }, {
        id: "personal.projects.preferences", title: "Preferencias de Proyectos", group: "Proyectos",
        palette: true, slash: { name: "proyectos-config" }, run: openPreferences,
      }, {
        id: "personal.projects.search", title: "Buscar conversaciones por título o proyecto", group: "Proyectos",
        palette: true, slash: { name: "proyectos-buscar" }, run: controller.search,
      }, {
        id: "personal.projects.filter", title: "Filtrar conversaciones por proyecto", group: "Proyectos",
        palette: true, slash: { name: "proyectos-filtrar" }, run: controller.filterProject,
      }, {
        id: "personal.projects.clear-search", title: "Quitar filtro de conversaciones", group: "Proyectos",
        palette: true, run: controller.clearSearch,
      }],
    }));
    const remove = context.ui.slot({ append: "app", render: () => {
      createEffect(on(() => {
        const route = context.ui.router.current();
        return route.type === "session" ? route.sessionID : undefined;
      }, () => controller.routeChanged()));
      return null;
    } });
    let timer: ReturnType<typeof setTimeout> | undefined;
    let disposed = false;
    const stopEvents = context.data.listen(({ details }) => {
      if (disposed || !preferences(controller.settings).autoRefresh || !REFRESH_EVENTS.has(details.type)) return;
      if (timer !== undefined) return;
      timer = setTimeout(() => { timer = undefined; if (preferences(controller.settings).autoRefresh) void controller.refresh(); }, 500);
    });
    return async () => {
      disposed = true; clearTimeout(timer); stopEvents(); controller.dispose(); remove(); try { await pathDialog.dispose(); } finally { await unregister(); }
    };
  },
});
