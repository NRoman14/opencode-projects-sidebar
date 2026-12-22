import type { Renderable } from "@opentui/core";

export interface PlacementResult { applied: boolean; reason?: string; restore: () => void }

/** Compatibility adapter, NOT a public plugin layout API. Pin to the audited host.
 * SessionFrame 2.6.4 owns [session-pane, panel, native resize handle].
 * Reversing its flex order preserves the host's width and the complete panel.
 * The native resize handler assumes a right pane: disable its hit area on the left.
 */
export function placeOnLeft(node: Renderable, version: string): PlacementResult {
  const unavailable = (reason: string): PlacementResult => ({ applied: false, reason, restore() {} });
  if (version !== "2.6.4") return unavailable("La posición izquierda requiere OpenCode 2.6.4. Se mantiene el panel a la derecha.");
  let branch = node;
  for (let depth = 0; depth < 12 && branch.parent; depth++) {
    const frame = branch.parent;
    // OpenTUI also exposes internal slot boundary nodes as siblings.
    const children = frame.getChildren().filter(child => !child.id.startsWith("slot-layout-"));
    const session = children.find(child => child.id === "session-pane");
    if (!session) { branch = frame; continue; }
    // Yoga FlexDirection.Row = 2. Refuse to overwrite another layout adaptation.
    if (session === branch || children.length !== 3 || frame.getFlexDirection() !== 2)
      return unavailable("La distribución de OpenCode no coincide con la versión compatible. Se mantiene a la derecha.");
    const handles = children.filter(child => child !== branch && child !== session);
    if (handles.length !== 1) return unavailable("No se pudo identificar el divisor del panel.");
    const handle = handles[0]!;
    const wasVisible = handle.visible;
    frame.flexDirection = "row-reverse";
    handle.visible = false;
    let restored = false;
    return {
      applied: true,
      restore() {
        if (restored) return;
        restored = true;
        if (!frame.isDestroyed) frame.flexDirection = "row";
        if (!handle.isDestroyed) handle.visible = wasVisible;
      },
    };
  }
  return unavailable("No se encontró el contenedor de la sesión. Se mantiene el panel a la derecha.");
}
