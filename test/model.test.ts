import test from "node:test";
import assert from "node:assert/strict";
import { alias, directoryName, filterGroups, groupSessions, loadSnapshot, preferences, REFRESH_EVENTS, rowsFor, type ReadClient, type Session } from "../src/model.ts";

const chat = (id: string, projectID = "p1", updated = 1): Session => ({
  id, projectID, title: id, time: { updated }, location: { directory: "C:\\dev\\tienda" },
});

test("favoritos primero sin cambiar la actividad del proyecto ni duplicar chats", () => {
  const snapshot = { projects: [], sessions: [chat("old", "a", 1), chat("new", "a", 20), chat("other", "b", 10)] };
  const favorites = { favoriteSessions: { old: true }, favoriteProjects: { b: true } };
  const groups = groupSessions(snapshot, {}, preferences({}), favorites);
  assert.deepEqual(groups.map(g => g.id), ["b", "a"]);
  assert.deepEqual(groups[1]!.sessions.map(s => s.id), ["old", "new"]);
  assert.deepEqual(groupSessions(snapshot, {}, preferences({}), { favoriteSessions: { old: true } }).map(g => g.id), ["a", "b"]);
  const named = groupSessions(snapshot, { a: "A", b: "B" }, preferences({ sort: "name" }), favorites);
  assert.deepEqual(named.map(g => g.id), ["b", "a"]);
  assert.equal(groups.flatMap(g => g.sessions).length, 3);
});

test("busca título, alias, nombre original y rutas sin acentos ni distinción de mayúsculas", () => {
  const projects = [{ id: "p1", name: "Código", canonical: "/dev/repo", time: {} }];
  const snapshot = { projects, sessions: [
    { ...chat("a"), title: "Revisión del menú", location: { directory: "/worktrees/feature" } },
    { ...chat("b"), title: "Pruebas" }, chat("c", "p2"),
  ] };
  const groups = groupSessions(snapshot, { p1: "Mi tienda" });
  const before = structuredClone(groups);
  const find = (query: string) => filterGroups(groups, { query }, projects).flatMap(g => g.sessions).map(s => s.id);
  assert.deepEqual(find("TIENDA revision"), ["a"]);
  assert.deepEqual(find("codigo"), ["a", "b"]);
  assert.deepEqual(find("feature menu"), ["a"]);
  assert.deepEqual(find("/dev/repo"), ["a", "b"]);
  assert.deepEqual(find("inexistente"), []);
  assert.deepEqual(filterGroups(groups, { query: "", projectID: "p2" }).map(g => g.id), ["p2"]);
  assert.deepEqual(groups, before);
  assert.equal(rowsFor(groups, { p1: true }).some(row => row.key === "session:a"), false);
  assert.equal(rowsFor(filterGroups(groups, { query: "revision" }), {}).some(row => row.key === "session:a"), true);
});

test("lee todas las páginas, deduplica y excluye chats archivados y subordinados", async () => {
  const cursors: (string | undefined)[] = [];
  const client: ReadClient = {
    project: { list: async () => [] },
    session: { list: async input => {
      assert.equal(input.archived, false);
      assert.equal(input.parentID, null);
      cursors.push(input.cursor);
      return input.cursor
        ? { data: [chat("a", "p1", 2), chat("b"), { ...chat("child"), parentID: "a" }, { ...chat("old"), time: { updated: 1, archived: 0 } }], cursor: {} }
        : { data: [chat("a")], cursor: { next: "page2" } };
    } },
  };
  const snapshot = await loadSnapshot(client);
  assert.deepEqual(cursors, [undefined, "page2"]);
  assert.deepEqual(snapshot.sessions.map(s => [s.id, s.time.updated]), [["a", 2], ["b", 1]]);
});

test("detecta cursores repetidos en lugar de quedarse leyendo indefinidamente", async () => {
  await assert.rejects(loadSnapshot({
    project: { list: async () => [] },
    session: { list: async () => ({ data: [], cursor: { next: "loop" } }) },
  }), /repitió un cursor/);
});

test("propaga fallos de páginas posteriores para no publicar un historial incompleto", async () => {
  await assert.rejects(loadSnapshot({
    project: { list: async () => [] },
    session: { list: async input => {
      if (input.cursor) throw new Error("sin conexión");
      return { data: [chat("a")], cursor: { next: "second" } };
    } },
  }), /sin conexión/);
});

test("agrupa por identidad, mantiene worktrees juntos y ordena por actividad", () => {
  const snapshot = {
    projects: [{ id: "p1", name: "Original", canonical: "C:\\dev\\repo", time: {} },
      { id: "p2", canonical: "/home/proyecto", time: {} }, { id: "p3", canonical: "/empty", time: {} }],
    sessions: [chat("old", "p1", 1), { ...chat("worktree", "p1", 10), location: { directory: "C:\\trees\\otra" } }, chat("other", "p2", 20)],
  };
  const original = structuredClone(snapshot);
  const groups = groupSessions(snapshot, { p1: "Mi tienda" });
  assert.deepEqual(groups.map(g => g.id), ["p2", "p1", "p3"]);
  assert.equal(groups[1]?.name, "Mi tienda");
  assert.deepEqual(groups[1]?.sessions.map(s => s.id), ["worktree", "old"]);
  assert.deepEqual(snapshot, original, "no modifica las rutas ni los datos de origen");
});

test("conserva sesiones cuyo proyecto no esté en el catálogo y diferencia carpetas homónimas", () => {
  const groups = groupSessions({ projects: [], sessions: [chat("a", "p1"), chat("b", "p2")] }, {});
  assert.equal(groups.length, 2);
  assert.ok(groups.every(g => g.name === "tienda"));
  assert.notEqual(groups[0]?.id, groups[1]?.id);
});

test("oculta proyectos archivados y pliega solo el proyecto elegido", () => {
  const groups = groupSessions({
    projects: [{ id: "archived", canonical: "/old", time: { archived: 1 } }],
    sessions: [chat("a", "p1"), chat("b", "p2"), chat("hidden", "archived")],
  }, {});
  const rows = rowsFor(groups, { p1: true });
  assert.deepEqual(rows.filter(r => r.kind === "session").map(r => r.session.id), ["b"]);
  assert.equal(rows.filter(r => r.kind === "project").length, 2);
});

test("normaliza nombres de Windows y Linux y limpia caracteres de control en alias", () => {
  assert.equal(directoryName("C:\\dev\\mi-proyecto\\"), "mi-proyecto");
  assert.equal(directoryName("/home/me/proyecto/"), "proyecto");
  assert.equal(alias("  Mi\n tienda\u001b  "), "Mi tienda");
  assert.equal([...alias("🦊".repeat(90))].length, 80);
});

test("el streaming no dispara una recarga del historial", () => {
  assert.equal(REFRESH_EVENTS.has("session.text.delta"), false);
  assert.equal(REFRESH_EVENTS.has("session.tool.progress"), false);
  assert.equal(REFRESH_EVENTS.has("session.renamed"), true);
});

test("cancelar interrumpe la paginación antes de pedir otra página", async () => {
  const abort = new AbortController();
  let reads = 0;
  await assert.rejects(loadSnapshot({
    project: { list: async () => [] },
    session: { list: async (_input, options) => {
      assert.equal(options?.signal, abort.signal);
      reads++;
      abort.abort();
      return { data: [], cursor: { next: "second" } };
    } },
  }, abort.signal), { name: "AbortError" });
  assert.equal(reads, 1);
});
