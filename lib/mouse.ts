import type { MouseEvent } from "@opentui/core";

/** Finish the click before opening/replacing UI; the release must not reach a new backdrop. */
export function onLeftClick(action: () => void) {
  return (event: MouseEvent) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    action();
  };
}
