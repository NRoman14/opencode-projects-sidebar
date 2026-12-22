import type { Plugin } from "@opencode/plugin/tui";
import { label, type Session } from "./model.ts";

interface ActionsState {
  state: { sessions: Session[] };
  refresh: () => Promise<void>;
  disposed: () => boolean;
  changed: () => void;
  report: (error: unknown) => void;
}

/** Mutate conversations through OpenCode, keeping local aliases separate. */
export function createChatActions(context: Plugin.Context, host: ActionsState) {
  let busy = false;
  const options = (session: Session) => ({ headers: { "x-opencode-directory": encodeURIComponent(session.location.directory) } });
  const title = (session: Session) => label(session.title ?? "") || "Chat sin título";

  async function renameSession(session: Session) {
    if (busy || host.disposed()) return;
    busy = true;
    try {
      const result = await context.ui.dialog.prompt({
        title: "Renombrar chat", value: session.title ?? "",
        description: "Cambia el título en OpenCode. Entre 1 y 200 caracteres.",
      });
      if (result === undefined || host.disposed()) return;
      const name = label(result);
      if (!name || [...name].length > 200) {
        context.ui.toast.show({ title: "Renombrar chat", message: "Escribe un título de entre 1 y 200 caracteres.", variant: "info" });
        return;
      }
      if (name === session.title) return;
      await context.client.session.update({ sessionID: session.id, title: name }, options(session));
      if (host.disposed()) return;
      host.state.sessions = host.state.sessions.map(item => item.id === session.id ? { ...item, title: name } : item);
      host.changed();
      await host.refresh();
    } catch (error) { host.report(error); }
    finally { busy = false; }
  }

  async function isRunning(session: Session) {
    const active = await context.client.session.active(options(session));
    const family = new Set([session.id, ...context.data.session.family(session.id)]);
    if (!Object.keys(active).some(id => family.has(id))) return false;
    if (!host.disposed()) context.ui.toast.show({ title: "Eliminar chat", message: "Detén la respuesta del chat antes de eliminarlo.", variant: "info" });
    return true;
  }

  async function deleteSession(session: Session) {
    if (busy || host.disposed()) return;
    busy = true;
    try {
      if (await isRunning(session) || host.disposed()) return;
      const confirmed = await context.ui.dialog.confirm({
        title: "Eliminar chat",
        message: `¿Eliminar «${title(session)}» de OpenCode? No se puede deshacer. Los archivos del proyecto se conservan.`,
      });
      if (!confirmed || host.disposed()) return;
      // A response may have started while the confirmation was open.
      if (await isRunning(session) || host.disposed()) return;
      await context.client.session.remove({ sessionID: session.id }, options(session));
      if (host.disposed()) return;
      host.state.sessions = host.state.sessions.filter(item => item.id !== session.id);
      if (context.ui.tabs.enabled()) context.ui.tabs.close(session.id);
      const route = context.ui.router.current();
      if (route.type === "session" && route.sessionID === session.id) {
        const next = host.state.sessions.filter(item => item.projectID === session.projectID)
          .sort((a, b) => b.time.updated - a.time.updated)[0] ?? host.state.sessions[0];
        if (!next) context.ui.router.navigate({ type: "home" });
        else if (!context.ui.tabs.enabled() || !context.ui.tabs.focus(next.id))
          context.ui.router.navigate({ type: "session", sessionID: next.id });
      }
      host.changed();
      await host.refresh();
    } catch (error) { host.report(error); }
    finally { busy = false; }
  }

  async function sessionActions(session: Session) {
    if (busy || host.disposed()) return;
    busy = true;
    let action: string | undefined;
    try {
      action = await context.ui.dialog.select({ title: title(session), options: [
        { title: "Renombrar chat", value: "rename", description: "Cambiar su título en OpenCode" },
        { title: "Eliminar chat…", value: "delete", description: "Pide confirmación; no se puede deshacer" },
      ] });
    } catch (error) { host.report(error); }
    finally { busy = false; }
    if (host.disposed()) return;
    if (action === "rename") await renameSession(session);
    if (action === "delete") await deleteSession(session);
  }

  return { renameSession, deleteSession, sessionActions };
}
