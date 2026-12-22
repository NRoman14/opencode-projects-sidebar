import type { Plugin } from "@opencode/plugin/tui";
import { createClipboard, createHostClipboard, createRendererClipboardAdapter, measureEditText, type ClipboardService } from "@opentui/core";
import { displayPath } from "./path.ts";
import { onLeftClick } from "./mouse.ts";

export function createPathDialog(context: Plugin.Context) {
  let opened = false, disposed = false;
  let clipboard: ClipboardService | undefined;
  async function copy(path: string) {
    try {
      clipboard ??= createClipboard({ host: createHostClipboard(), terminal: createRendererClipboardAdapter(context.renderer) });
      const result = await clipboard.writeText(path, { destination: "best-available", allowRemoteHost: false });
      if (disposed) return;
      if (result.host.status === "written") context.ui.toast.show({ message: "Ruta completa copiada.", variant: "success" });
      else if (result.terminal.status === "attempted") context.ui.toast.show({ message: "Ruta completa enviada al portapapeles del terminal.", variant: "info" });
      else context.ui.toast.show({ message: "No se pudo copiar. Puedes seleccionar la ruta en este diálogo.", variant: "error" });
    } catch (error) {
      if (!disposed) context.ui.toast.show({ title: "Copiar ruta", message: error instanceof Error ? error.message : String(error), variant: "error" });
    }
  }
  return {
    open(path: string) {
      if (!path || opened || disposed) return;
      opened = true;
      context.ui.dialog.show(() => {
        const close = () => context.ui.dialog.clear();
        context.keymap.layer(() => ({
          mode: "modal", priority: 50,
          commands: [
            { bind: "escape", run: close },
            { bind: "c", run: () => copy(path) },
            { bind: "return", run: () => copy(path) },
          ],
        }));
        context.ui.dialog.set({ size: "large", centered: true });
        const columns = Math.max(1, Math.min(88, context.renderer.width - 2) - 4);
        const lines = Math.ceil(measureEditText(displayPath(path), { widthMethod: context.renderer.widthMethod }) / columns);
        return <box paddingLeft={2} paddingRight={2} paddingBottom={1} gap={1}>
          <text fg={context.theme.text.base}><b>Ruta completa del proyecto</b></text>
          <scrollbox height={Math.max(1, Math.min(lines, 10, context.renderer.height - 12))} scrollX={false}>
            <text fg={context.theme.text.base} wrapMode="char">{displayPath(path)}</text>
          </scrollbox>
          <box flexDirection="row" gap={3}>
            <text fg={context.theme.text.base} onMouseUp={onLeftClick(() => { void copy(path); })}>[Copiar]</text>
            <text fg={context.theme.text.muted} onMouseUp={onLeftClick(close)}>[Cerrar]</text>
          </box>
          <text fg={context.theme.text.muted}>C o Enter · copiar ruta completa   Esc · cerrar</text>
        </box>;
      }, () => { opened = false; });
    },
    async dispose() {
      disposed = true;
      if (opened) context.ui.dialog.clear();
      await clipboard?.dispose();
    },
  };
}
