import type { Plugin } from "@opencode/plugin/tui";
import type { Controller } from "./controller.ts";
import { preferences } from "./model.ts";

const shortcutName = (key: string) => key === "<leader>p" ? "Líder + P (Ctrl+X, P por defecto)"
  : key === "ctrl+alt+b" ? "Ctrl+Alt+B" : key === "ctrl+alt+j" ? "Ctrl+Alt+J" : key;

/** All writes go through the plugin store. Never changes OpenCode's panel layout. */
export function createPreferencesMenu(context: Plugin.Context, controller: Controller) {
  let opened = false;
  return async function openPreferences() {
    if (opened || controller.disposed()) return;
    opened = true;
    let selected = "sort";
    const enabled = (value: boolean) => value ? "Sí" : "No";
    try {
      while (!controller.disposed()) {
        const view = preferences(controller.settings);
        const choice = await context.ui.dialog.select({
          title: "Preferencias de Proyectos", current: selected,
          options: [
            { value: "position", title: `Posición: ${view.position === "left" ? "Izquierda (experimental)" : "Derecha"}`, description: "Columna del gestor independiente de la barra nativa. Requiere OpenCode 2.6.4." },
            { value: "sort", title: `Orden de proyectos: ${view.sort === "name" ? "Nombre" : "Actividad reciente"}`, description: "Favoritos primero; el resto de chats mantiene el orden reciente." },
            { value: "showEmptyProjects", title: `Mostrar proyectos sin chats: ${enabled(view.showEmptyProjects)}` },
            { value: "restoreProjects", title: "Proyectos quitados…", description: "Recuperar uno o todos los proyectos retirados de este panel" },
            { value: "showCounts", title: `Mostrar cantidad de chats: ${enabled(view.showCounts)}` },
            { value: "showPath", title: `Mostrar ruta al pie: ${enabled(view.showPath)}` },
            { value: "showHelp", title: `Mostrar ayuda de teclado: ${enabled(view.showHelp)}` },
            { value: "autoRefresh", title: `Actualizar al cambiar los chats: ${enabled(view.autoRefresh)}`, description: "F5 y el botón de actualizar siempre están disponibles." },
            { value: "shortcut", title: `Atajo: ${shortcutName(controller.shortcut())}` },
            { value: "width", title: "Ancho: conservar el tamaño ajustado", description: view.position === "left" ? "El gestor conserva 42 columnas, independientemente de la barra nativa." : "El gestor conserva 42 columnas, independientemente de la barra nativa.", disabled: true },
            { value: "reset", title: "Restaurar preferencias de la extensión", description: "Conserva favoritos, nombres personalizados, proyectos plegados y ancho." },
          ],
        });
        if (choice === undefined || controller.disposed()) return;
        selected = choice;
        switch (choice) {
          case "position": {
            const position = await context.ui.dialog.select({
              title: "Posición del panel", current: view.position,
              options: [
                { value: "right", title: "Derecha", description: "Columna propia del gestor a la derecha; no reemplaza la barra nativa." },
                { value: "left", title: "Izquierda (experimental)", description: "Columna independiente para 2.6.4. Conserva el ancho y la barra nativa a la derecha." },
              ],
            });
            if ((position === "left" || position === "right") && !controller.disposed())
              await controller.setPreference("position", position);
            break;
          }
          case "sort":
            await controller.setPreference("sort", view.sort === "recent" ? "name" : "recent");
            break;
          case "restoreProjects":
            await controller.restoreProjects();
            break;
          case "showEmptyProjects": case "showCounts": case "showPath": case "showHelp": case "autoRefresh":
            await controller.setPreference(choice, !view[choice]);
            break;
          case "shortcut": {
            const key = await context.ui.dialog.select({
              title: "Atajo para mostrar/ocultar proyectos",
              current: controller.settings.shortcut ?? "configured",
              options: [
                { value: "configured", title: "Usar el atajo de la instalación", description: "Actualmente configurado en cli.json; Ctrl+X, P en esta instalación." },
                { value: "<leader>p", title: "Líder + P", description: "Ctrl+X, luego P con el líder predeterminado de OpenCode." },
                { value: "ctrl+alt+b", title: "Ctrl+Alt+B" },
                { value: "ctrl+alt+j", title: "Ctrl+Alt+J" },
              ],
            });
            if (key !== undefined && !controller.disposed())
              await controller.setPreference("shortcut", key === "configured" ? undefined : key);
            break;
          }
          case "reset":
            if (await context.ui.dialog.confirm({
              title: "Restaurar preferencias",
              message: "¿Restaurar las opciones de visualización y el atajo? Se conservan favoritos, nombres personalizados, proyectos plegados y ancho.",
            })) await controller.resetPreferences();
            break;
        }
      }
    } finally { opened = false; }
  };
}
