/** Small, structural read models; the host's full API values satisfy these. */
export interface Session {
  id: string;
  projectID: string;
  title?: string;
  parentID?: string;
  time: { updated: number; archived?: number };
  location: { directory: string };
}

export interface Project {
  id: string;
  canonical: string;
  name?: string;
  time: { archived?: number };
}

export interface Preferences {
  position: "left" | "right";
  sort: "recent" | "name";
  showEmptyProjects: boolean;
  showCounts: boolean;
  showPath: boolean;
  showHelp: boolean;
  autoRefresh: boolean;
  shortcut?: string;
}

export const DEFAULT_PREFERENCES = {
  position: "right",
  sort: "recent", showEmptyProjects: true, showCounts: true,
  showPath: true, showHelp: true, autoRefresh: true,
} as const satisfies Preferences;

export interface Settings extends Partial<Preferences> {
  aliases: Record<string, string>;
  collapsed: Record<string, boolean>;
  visible: boolean;
  favoriteProjects?: Record<string, boolean>;
  favoriteSessions?: Record<string, boolean>;
  hiddenProjects?: Record<string, boolean>;
}

export function preferences(settings: Partial<Preferences>): Preferences {
  return { ...DEFAULT_PREFERENCES, ...Object.fromEntries(Object.entries(settings)
    .filter(([key, value]) => key in DEFAULT_PREFERENCES && value !== undefined)), shortcut: settings.shortcut };
}

export interface ReadClient {
  project: { list(input: { archived: boolean }, options?: { signal?: AbortSignal }): Promise<Project[]> };
  session: {
    list(input: { limit: number; order: "desc"; parentID: null; archived: false; cursor?: string }, options?: { signal?: AbortSignal }):
      Promise<{ data: Session[]; cursor: { next?: string | null } }>;
  };
}

export interface Snapshot { projects: Project[]; sessions: Session[] }
export interface Group { id: string; name: string; directory: string; sessions: Session[] }
export interface Search { query: string; projectID?: string }

const searchable = (value: string) => label(value).normalize("NFD").replace(/\p{M}/gu, "").toLocaleLowerCase("es");

/** Filter the loaded snapshot only; never fetch or persist a search. */
export function filterGroups(groups: Group[], search: Search, projects: Project[] = []): Group[] {
  const words = searchable(search.query).split(/\s+/u).filter(Boolean);
  const names = new Map(projects.map(project => [project.id, project.name ?? ""]));
  return groups.filter(group => !search.projectID || group.id === search.projectID).flatMap(group => {
    if (!words.length) return [group];
    const project = `${group.name} ${names.get(group.id) ?? ""} ${group.directory}`;
    const matches = (value: string) => { const text = searchable(value); return words.every(word => text.includes(word)); };
    const sessions = group.sessions.filter(session => matches(`${project} ${session.title ?? ""} ${session.location.directory}`));
    return sessions.length || matches(project) ? [{ ...group, sessions }] : [];
  });
}
export type Row =
  | { kind: "project"; key: string; group: Group }
  | { kind: "session"; key: string; group: Group; session: Session };

export const PANEL_NAME = "personal.projects";
export const DEFAULT_KEYBIND = "ctrl+alt+b";

/** Ignore token streaming: re-reading the whole history per delta is expensive. */
export const REFRESH_EVENTS = new Set([
  "server.connected", "project.updated", "session.created", "session.deleted",
  "session.renamed", "session.moved", "session.archived", "session.unarchived", "session.forked",
  "session.execution.started", "session.execution.succeeded", "session.execution.failed", "session.execution.interrupted",
]);

export function label(value: string): string {
  return value.replace(/\p{Cc}|\p{Cf}/gu, " ").replace(/\s+/gu, " ").trim();
}

export function alias(value: string): string {
  return [...label(value)].slice(0, 80).join("");
}

export function directoryName(directory: string): string {
  const path = directory.replace(/[\\/]+$/u, "");
  return label(path.split(/[\\/]/u).at(-1) || directory) || "Proyecto sin nombre";
}

/** Read every page. A partial failure never replaces the last complete snapshot. */
export async function loadSnapshot(client: ReadClient, signal?: AbortSignal): Promise<Snapshot> {
  const loadSessions = async () => {
    const sessions = new Map<string, Session>();
    const visited = new Set<string>();
    let cursor: string | undefined;
    do {
      signal?.throwIfAborted();
      const response = await client.session.list({ limit: 100, order: "desc", parentID: null, archived: false, cursor }, { signal });
      for (const session of response.data) {
        if (session.parentID || session.time.archived != null) continue;
        const previous = sessions.get(session.id);
        if (!previous || session.time.updated >= previous.time.updated) sessions.set(session.id, session);
      }
      cursor = response.cursor.next ?? undefined;
      if (cursor && visited.has(cursor)) throw new Error("El servidor repitió un cursor del historial. Intenta actualizar.");
      if (cursor) visited.add(cursor);
    } while (cursor);
    return [...sessions.values()];
  };
  signal?.throwIfAborted();
  const [projects, sessions] = await Promise.all([client.project.list({ archived: false }, { signal }), loadSessions()]);
  return { projects, sessions };
}

export function groupSessions(snapshot: Snapshot, aliases: Record<string, string>, view = preferences({}), favorites: Pick<Settings, "favoriteProjects" | "favoriteSessions" | "hiddenProjects"> = {}): Group[] {
  const groups = new Map<string, Group>();
  const archived = new Set(snapshot.projects.filter(p => p.time.archived != null).map(p => p.id));
  const makeGroup = (id: string, directory: string, name?: string): Group => ({
    id, directory,
    name: label(aliases[id] || name || "") || directoryName(directory),
    sessions: [],
  });
  for (const project of snapshot.projects) {
    if (!archived.has(project.id)) groups.set(project.id, makeGroup(project.id, project.canonical, project.name));
  }
  const seen = new Set<string>();
  for (const session of snapshot.sessions) {
    if (seen.has(session.id) || session.parentID || session.time.archived != null || archived.has(session.projectID)) continue;
    seen.add(session.id);
    let group = groups.get(session.projectID);
    if (!group) {
      group = makeGroup(session.projectID, session.location.directory);
      groups.set(group.id, group);
    }
    group.sessions.push(session);
  }
  const updated = new Map([...groups.values()].map(group => [group.id, group.sessions.reduce((latest, session) => Math.max(latest, session.time.updated), 0)]));
  for (const group of groups.values()) group.sessions.sort((a, b) =>
    Number(!!favorites.favoriteSessions?.[b.id]) - Number(!!favorites.favoriteSessions?.[a.id])
    || b.time.updated - a.time.updated || a.id.localeCompare(b.id));
  return [...groups.values()].filter(group => !favorites.hiddenProjects?.[group.id] && (view.showEmptyProjects || group.sessions.length > 0))
    .sort((a, b) =>
      Number(!!favorites.favoriteProjects?.[b.id]) - Number(!!favorites.favoriteProjects?.[a.id])
      || (view.sort === "recent" ? updated.get(b.id)! - updated.get(a.id)! : 0)
      || a.name.localeCompare(b.name, "es", { numeric: true }) || a.id.localeCompare(b.id));
}

export function rowsFor(groups: Group[], collapsed: Record<string, boolean>): Row[] {
  return groups.flatMap(group => [
    { kind: "project", key: `project:${group.id}`, group } as Row,
    ...(collapsed[group.id] ? [] : group.sessions.map(session =>
      ({ kind: "session", key: `session:${session.id}`, group, session }) as Row)),
  ]);
}
