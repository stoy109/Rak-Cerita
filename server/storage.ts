import { resolve, join, basename } from "node:path";
import { type Agent, type AgentSession } from "./agents";
import { type SceneDesign } from "../scene-design";
import { type Scene, type Language, narrativeText, type State, buildRecap, type Draft } from "../story";
import { rename, rm, mkdir, readdir, lstat, mkdtemp } from "node:fs/promises";
import { RequestError } from "./errors";
import { translate } from "../public/i18n.js";

const root = resolve(process.env.STORY_DIR ?? join(import.meta.dir, "..", "stories"));
const deletedStories = join(root, ".deleted-stories");
const recoveryPeriod = 30 * 24 * 60 * 60 * 1000;
const deletedAtFile = ".deleted-at";
const purgingPrefix = ".purging-";
const idPattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
type SavedDesign = { sceneKey: string; agent: Agent; model?: string; session?: AgentSession; design: SceneDesign };
type Pending = { action: string; message: string };
type TurnRecord = { turn: number; action?: string; result: string; scene: string; location: string; recordedAt?: string };
type SavedScene = { scene: Scene; pending?: Pending; session?: AgentSession; recentTurns?: TurnRecord[] };
type PreviousTurn = { id: string; turn: number; documents: [string, string] };
type StoryJournal = {
  documents: [string, string];
  bible?: string;
  log?: Record<string, string>;
  previousTurn?: PreviousTurn;
  archivedTurn?: { entry: string; archive: string };
};
const files = ["state.md", "current_scene.md"] as const;
const logEntryPattern = /^\d{6,16}\.md$/;
const logIndex = "logs/index.md";
const previousTurnFile = ".previous-turn.json";
const busy = new Set<string>();
const turning = new Set<string>();
const committing = new Set<string>();
const snapshots = new Map<string, symbol>();

async function readText(path: string) {
  return Bun.file(path).text();
}

async function readJson<T>(path: string): Promise<T> {
  return Bun.file(path).json();
}

async function atomicWrite(path: string, contents: string) {
  const temporary = path + "." + crypto.randomUUID() + ".tmp";
  try {
    await Bun.write(temporary, contents);
    await rename(temporary, path);
  } finally {
    await rm(temporary, { force: true });
  }
}

function asMarkdown(title: string, data: object, summary: string) {
  const fence = "```";
  const json = JSON.stringify(data, null, 2).replaceAll("`", "\\u0060");
  return `# ${title}\n\n${summary}\n\n${fence}json\n${json}\n${fence}\n`;
}

function fromMarkdown<T>(raw: string): T {
  const start = raw.lastIndexOf("\n```json\n");
  const json =
    start < 0
      ? undefined
      : raw
          .slice(start)
          .trimEnd()
          .match(/^\n```json\n([\s\S]*?)\n```$/)?.[1];
  if (!json) throw new RequestError("Blok JSON di bagian akhir hot state Markdown hilang atau rusak.", 422);
  try {
    return JSON.parse(json);
  } catch {
    throw new RequestError("Blok JSON di hot state Markdown tidak valid.", 422);
  }
}

function sceneForPrompt(scene: Scene, language: Language) {
  const passages = scene.beats.flatMap((beat) => {
    if (!beat.text) return [];
    const text = narrativeText(beat.text);
    return [
      beat.type === "message"
        ? translate(language, beat.direction === "out" ? "Pesan terkirim: {0}" : "Pesan masuk: {0}", text)
        : text
    ];
  });
  return [
    "# " + scene.title,
    scene.location,
    ...passages,
    translate(language, "Pilihan sebelumnya:") + "\n" + scene.choices.map((choice) => "- " + choice).join("\n")
  ].join("\n\n");
}

function stateDocument(state: State, entry?: string) {
  const language = state.settings?.language;
  return asMarkdown(
    "State",
    state,
    [
      `${language === "en" ? "Turn" : "Giliran"} ${state.turn}. ${state.lastBeat}`,
      ...state.clocks.map((clock) => `- ${clock.name} ${clock.value}/${clock.max}`),
      "\n" + logLinks(entry, language)
    ].join("\n")
  );
}

function sceneDocument(saved: SavedScene, entry?: string, language: Language = "id") {
  const { scene } = saved;
  return asMarkdown(
    language === "en" ? "Active scene" : "Adegan aktif",
    saved,
    [
      `## ${scene.title}`,
      scene.location,
      ...scene.beats.flatMap((beat) => (beat.text ? [beat.text] : [])),
      ...scene.choices.map((choice, index) => `${index + 1}. ${choice}`),
      logLinks(entry, language)
    ].join("\n\n")
  );
}

async function recover(dir: string) {
  const journal = join(dir, ".pending-turn.json");
  if (!(await Bun.file(journal).exists())) return;
  const pending = await readJson<StoryJournal | [string, string]>(journal);
  const journalData: StoryJournal = Array.isArray(pending) ? { documents: pending } : pending;
  const { documents, bible, log, previousTurn, archivedTurn } = journalData;
  if (archivedTurn) {
    const { entry, archive } = archivedTurn;
    if (!logEntryPattern.test(entry) || !/^undone-\d{6,16}-[0-9a-f-]{36}\.md$/.test(archive)) {
      throw new Error("Nama arsip giliran tidak valid.");
    }
    const target = join(dir, "logs", archive);
    // The journal can replay after the log was already moved.
    if (!(await Bun.file(target).exists())) await rename(join(dir, "logs", entry), target);
  }
  if (log) {
    await mkdir(join(dir, "logs"), { recursive: true });
    for (const [name, document] of Object.entries(log)) {
      if (name !== "index.md" && !logEntryPattern.test(name)) throw new Error("Nama berkas log tidak valid.");
      await atomicWrite(join(dir, "logs", name), document);
    }
  }
  if (bible !== undefined) await atomicWrite(join(dir, "world_bible.md"), bible);
  if (previousTurn) await atomicWrite(join(dir, previousTurnFile), JSON.stringify(previousTurn));
  for (const [index, file] of files.entries()) {
    await atomicWrite(join(dir, file), documents[index]!);
  }
  await rm(journal);
}

async function applyJournal(dir: string, journal: StoryJournal) {
  await atomicWrite(join(dir, ".pending-turn.json"), JSON.stringify(journal));
  await recover(dir);
}

function logName(turn: number) {
  return String(turn).padStart(6, "0") + ".md";
}

function logLinks(entry?: string, language: Language = "id") {
  return (
    (language === "en" ? "[Story log](logs/index.md)" : "[Log cerita](logs/index.md)") +
    (entry ? (language === "en" ? " · [Last note](logs/" : " · [Catatan terakhir](logs/") + entry + ")" : "")
  );
}

async function logEntries(dir: string) {
  const entries = await readdir(join(dir, "logs"), { withFileTypes: true }).catch((error) => {
    if (!missingFile(error)) throw error;
    return [];
  });
  return entries
    .filter((entry) => entry.isFile() && logEntryPattern.test(entry.name))
    .map((entry) => entry.name)
    .sort((a, b) => Number.parseInt(a) - Number.parseInt(b));
}

async function storyLog(dir: string, snapshot = false) {
  const { state } = await load(dir, snapshot);
  const turns: TurnRecord[] = [];
  for (const name of (await logEntries(dir)).reverse()) {
    if (Number.parseInt(name) > state.turn) continue;
    const { turn, action, result, scene, location } = fromMarkdown<TurnRecord>(await readText(join(dir, "logs", name)));
    turns.push({ turn, action, result, scene, location });
  }
  return { turns };
}

function logNavigation(language: Language) {
  const active = language === "en" ? "Active scene" : "Adegan aktif";
  return `[World bible](../world_bible.md) · [State](../state.md) · [${active}](../current_scene.md)`;
}

function logIndexDocument(names: string[], language: Language = "id") {
  return [
    language === "en" ? "# Story log" : "# Log cerita",
    logNavigation(language),
    names
      .map((name) => {
        const turn = Number.parseInt(name);
        return (
          "- [" +
          (turn === 0 ? (language === "en" ? "Opening" : "Pembuka") : (language === "en" ? "Turn " : "Giliran ") + turn) +
          "](" +
          name +
          ")"
        );
      })
      .join("\n"),
    ""
  ].join("\n\n");
}

function logDocument(record: TurnRecord, previous?: string, scene?: Scene, language: Language = "id") {
  return asMarkdown(
    record.turn === 0 ? (language === "en" ? "Opening" : "Pembuka") : (language === "en" ? "Turn " : "Giliran ") + record.turn,
    record,
    [
      (language === "en" ? "[Index](index.md) · " : "[Indeks log](index.md) · ") + logNavigation(language),
      ...(previous ? [(language === "en" ? "[Previous note](" : "[Catatan sebelumnya](") + previous + ")"] : []),
      ...(record.recordedAt ? [(language === "en" ? "Recorded " : "Dicatat ") + record.recordedAt] : []),
      (language === "en" ? "## Scene\n\n" : "## Adegan\n\n") + record.scene + "\n\n" + record.location,
      ...(record.action ? [(language === "en" ? "## Player action\n\n" : "## Aksi pemain\n\n") + record.action] : []),
      (language === "en" ? "## Outcome\n\n" : "## Hasil\n\n") + record.result,
      ...(scene
        ? [
            language === "en" ? "## Scene text" : "## Isi adegan",
            ...scene.beats.flatMap((beat) => (beat.text ? [beat.text] : []))
          ]
        : [])
    ].join("\n\n")
  );
}

async function commit(dir: string, state: State, scene: SavedScene, record?: TurnRecord, previousTurn?: PreviousTurn) {
  const names = await logEntries(dir);
  const name = record ? logName(record.turn) : names.at(-1);
  if (record && name && names.includes(name))
    throw new RequestError("Giliran ini sudah ada di log. Cek nomor giliran di state.md.", 409, "stale");
  const language = state.settings?.language;
  const log =
    record && name
      ? {
          [name]: logDocument(record, names.at(-1), scene.scene, language),
          "index.md": logIndexDocument([...names, name], language)
        }
      : undefined;
  const id = basename(dir);
  committing.add(id);
  snapshots.delete(id);
  try {
    await applyJournal(dir, {
      documents: [stateDocument(state, name), sceneDocument(scene, name, language)],
      log,
      previousTurn
    });
  } finally {
    committing.delete(id);
  }
}

function recordTurn(turn: number, result: string, scene: Scene, action?: string): TurnRecord {
  return { turn, action, result, scene: scene.title, location: scene.location, recordedAt: new Date().toISOString() };
}

async function initializeStoryLog(dir: string, state: State, saved: SavedScene, raw: [string, string], bible: string) {
  const language = state.settings?.language;
  const records = new Map((saved.recentTurns ?? []).map((entry) => [entry.turn, entry]));
  if (!records.has(state.turn)) {
    records.set(state.turn, {
      turn: state.turn,
      result: state.lastBeat,
      scene: saved.scene.title,
      location: saved.scene.location
    });
  }
  const existing = await logEntries(dir);
  const log: Record<string, string> = {};
  const names = [...new Set([...existing, ...[...records.keys()].map(logName)])].sort(
    (a, b) => Number.parseInt(a) - Number.parseInt(b)
  );
  for (const [index, name] of names.entries()) {
    if (existing.includes(name)) continue;
    const record = records.get(Number.parseInt(name))!;
    log[name] = logDocument(record, names[index - 1], record.turn === state.turn ? saved.scene : undefined, language);
  }
  log["index.md"] = logIndexDocument(names, language);
  const addLink = (document: string) => {
    if (document.includes(logIndex)) return document;
    const tail = document.lastIndexOf("\n```json\n");
    return document.slice(0, tail).trimEnd() + "\n\n" + logLinks(logName(state.turn), language) + "\n" + document.slice(tail);
  };
  const documents: [string, string] = [addLink(raw[0]), addLink(raw[1])];
  const linkedBible = bible.includes(logIndex) ? bible : bible.trimEnd() + "\n\n" + logLinks(undefined, language) + "\n";
  await applyJournal(dir, { documents, bible: linkedBible === bible ? undefined : linkedBible, log });
  return { raw: documents, bible: linkedBible };
}

async function contextFromLog(dir: string, through: number, action: string, language: Language = "id") {
  const names = (await logEntries(dir)).filter((name) => Number.parseInt(name) <= through);
  const recent = names.slice(-6);
  const recent_turns = await Promise.all(
    recent.map(async (name) => ({
      ...fromMarkdown<TurnRecord>(await readText(join(dir, "logs", name))),
      path: "logs/" + name
    }))
  );
  const terms = new Set(action.toLocaleLowerCase("id").match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  for (const common of language === "en"
    ? "the and for with that this from have your into about what will when they them their".split(" ")
    : ["yang", "untuk", "dengan", "saya", "dari", "lagi", "kalau", "pada", "tidak", "apakah", "lanjut"])
    terms.delete(common);
  const related: { path: string; excerpt: string; score: number }[] = [];
  if (terms.size) {
    // ponytail: scan older Markdown for action keywords. Use a search index if stories outgrow this scan.
    for (const name of names.slice(0, -6).reverse()) {
      const document = await readText(join(dir, "logs", name));
      const words = new Set(document.toLocaleLowerCase("id").match(/[\p{L}\p{N}]{4,}/gu) ?? []);
      const score = [...terms].filter((term) => words.has(term)).length;
      if (score) {
        related.push({ path: "logs/" + name, excerpt: document.slice(0, 3600), score });
        related.sort((a, b) => b.score - a.score);
        related.length = Math.min(3, related.length);
      }
    }
  }
  return { log_index: logIndex, recent_turns, related_logs: related.map(({ path, excerpt }) => ({ path, excerpt })) };
}

async function exclusively<T>(id: string, work: () => Promise<T>) {
  // ponytail: one writer per story in this local Bun process.
  if (busy.has(id)) throw new RequestError("Cerita ini masih memproses permintaan. Coba lagi setelah selesai.", 409, "busy");
  busy.add(id);
  try {
    return await work();
  } finally {
    busy.delete(id);
  }
}

async function storyDir(id: string) {
  if (!idPattern.test(id)) throw new RequestError("Cerita tidak ditemukan.", 404, "not_found");
  const path = join(root, id);
  if (!(await Bun.file(join(path, "world_bible.md")).exists())) {
    throw new RequestError("Cerita tidak ditemukan.", 404, "not_found");
  }
  return path;
}

async function deleteStory(id: string) {
  return exclusively(id, async () => {
    const dir = await storyDir(id).catch(async (error) => {
      if (
        error instanceof RequestError &&
        error.status === 404 &&
        idPattern.test(id) &&
        (await Bun.file(join(deletedStories, id, "world_bible.md")).exists())
      )
        return;
      throw error;
    });
    if (dir) {
      await mkdir(deletedStories, { recursive: true, mode: 0o700 });
      await atomicWrite(join(dir, deletedAtFile), new Date().toISOString());
      await rename(dir, join(deletedStories, id));
    }
    return { id };
  });
}

function missingFile(error: unknown) {
  return (error as NodeJS.ErrnoException).code === "ENOENT";
}

async function statIfPresent(path: string) {
  return lstat(path).catch((error) => {
    if (!missingFile(error)) throw error;
    return undefined;
  });
}

async function archivedStory(id: string) {
  if (!idPattern.test(id)) return;
  const dir = join(deletedStories, id);
  const stat = await statIfPresent(dir);
  if (!stat?.isDirectory()) return;
  const savedDate = await readText(join(dir, deletedAtFile)).catch((error) => {
    if (!missingFile(error)) throw error;
    return "";
  });
  const parsedDate = Date.parse(savedDate);
  // A directory moved by the previous version has no saved deletion time.
  const deletedAt = Number.isFinite(parsedDate) ? parsedDate : stat.ctimeMs;
  return { dir, deletedAt, expiresAt: deletedAt + recoveryPeriod };
}

async function restoreStory(id: string) {
  return exclusively(id, async () => {
    const archived = await archivedStory(id);
    if (!archived) throw new RequestError("Buku tidak ada di folder pemulihan.", 404, "not_found");
    if (archived.expiresAt <= Date.now()) throw new RequestError("Masa pemulihan buku ini sudah habis.", 410);
    const target = join(root, id);
    if (await statIfPresent(target)) throw new RequestError("Buku dengan ID yang sama sudah ada di rak.", 409, "stale");
    await rename(archived.dir, target);
    return storySummary(id);
  });
}

async function purgeStory(id: string, onlyExpired = false) {
  if (!idPattern.test(id)) throw new RequestError("Buku tidak ada di folder pemulihan.", 404, "not_found");
  return exclusively(id, async () => {
    const archived = await archivedStory(id);
    const staged = join(deletedStories, purgingPrefix + id);
    if (archived) {
      if (onlyExpired && archived.expiresAt > Date.now()) return;
      await rename(archived.dir, staged);
    } else if (!(await statIfPresent(staged))?.isDirectory()) {
      if (onlyExpired) return;
      throw new RequestError("Buku tidak ada di folder pemulihan.", 404, "not_found");
    }
    if (!(await statIfPresent(join(root, id)))) {
      await rm(join(root, ".agent-work", id), { recursive: true, force: true });
    }
    await rm(staged, { recursive: true, force: true });
    return { id };
  });
}

async function archivedFolders() {
  const entries = await readdir(deletedStories, { withFileTypes: true }).catch((error) => {
    if (!missingFile(error)) throw error;
    return [];
  });
  return entries.filter((entry) => entry.isDirectory()).map((entry) => entry.name);
}

async function cleanDeletedStories() {
  for (const folder of await archivedFolders()) {
    const id = folder.startsWith(purgingPrefix) ? folder.slice(purgingPrefix.length) : folder;
    if (!idPattern.test(id)) continue;
    try {
      await purgeStory(id, true);
    } catch (error) {
      if (!(error instanceof RequestError && error.status === 409)) console.error(error);
    }
  }
}

async function recoveryStories() {
  await cleanDeletedStories();
  const entries = await Promise.all(
    (await archivedFolders()).map(async (id) => {
      const archived = await archivedStory(id);
      if (!archived || archived.expiresAt <= Date.now()) return;
      const bible = await readText(join(archived.dir, "world_bible.md")).catch((error) => {
        if (!missingFile(error)) throw error;
      });
      if (!bible) return;
      return {
        id,
        title: bible.match(/^# (.+)$/m)?.[1] ?? id,
        deletedAt: new Date(archived.deletedAt).toISOString(),
        expiresAt: new Date(archived.expiresAt).toISOString()
      };
    })
  );
  return entries.filter((entry) => entry !== undefined).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

async function load(dir: string, snapshot = false) {
  if (!snapshot) await recover(dir);
  let raw = await Promise.all([readText(join(dir, files[0])), readText(join(dir, files[1]))] as const);
  const saved = fromMarkdown<SavedScene>(raw[1]!);
  const state = fromMarkdown<State>(raw[0]!);
  let [bible, savedDesign, previousTurn] = await Promise.all([
    readText(join(dir, "world_bible.md")),
    readJson<SavedDesign>(join(dir, "scene_design.json")).catch((error) => {
      if (!missingFile(error) && !(error instanceof SyntaxError)) throw error;
      return undefined;
    }),
    readJson<PreviousTurn>(join(dir, previousTurnFile)).catch((error) => {
      if (!missingFile(error) && !(error instanceof SyntaxError)) throw error;
      return undefined;
    })
  ]);
  if (!snapshot && !(await Bun.file(join(dir, logIndex)).exists())) {
    ({ raw, bible } = await initializeStoryLog(dir, state, saved, raw, bible));
  }
  const title = bible.match(/^# (.+)$/m)?.[1] ?? basename(dir);
  const revision = Bun.hash(JSON.stringify([...raw, bible, ...(previousTurn ? [previousTurn.id] : [])])).toString(16);
  const sceneKey = Bun.hash(JSON.stringify([state.turn, saved.scene])).toString(16);
  return { id: basename(dir), title, state, ...saved, bible, raw, revision, sceneKey, savedDesign, previousTurn };
}

async function readStory<T>(id: string, read: (dir: string, snapshot: boolean) => Promise<T>) {
  const dir = await storyDir(id);
  for (let attempt = 0; attempt < 2 && turning.has(id); attempt++) {
    if (!committing.has(id)) {
      try {
        // A commit may start and finish between two file reads.
        const version = snapshots.get(id) ?? Symbol();
        snapshots.set(id, version);
        const result = await read(dir, true);
        if (turning.has(id) && snapshots.get(id) === version) return result;
      } catch (error) {
        if (attempt) console.warn(error);
      }
    }
    await Bun.sleep(150);
  }
  while (turning.has(id)) await Bun.sleep(50);
  return exclusively(id, () => read(dir, false));
}

async function storySummary(id: string) {
  const dir = join(root, id);
  const bible = Bun.file(join(dir, "world_bible.md"));
  let bibleText: string;
  try {
    bibleText = await bible.text();
  } catch (error) {
    if (missingFile(error)) return;
    throw error;
  }
  const title = bibleText.match(/^# (.+)$/m)?.[1] ?? id;
  const stateFile = Bun.file(join(dir, "state.md"));
  try {
    const [stateRaw, sceneRaw, stat] = await Promise.all([
      stateFile.text(),
      readText(join(dir, "current_scene.md")),
      stateFile.stat()
    ]);
    const state = fromMarkdown<State>(stateRaw);
    const { scene } = fromMarkdown<SavedScene>(sceneRaw);
    return {
      id,
      title,
      pacing: state.settings ? (state.settings.pacing ?? "seimbang") : undefined,
      rating: state.settings?.rating,
      turn: state.turn,
      lastBeat: state.lastBeat,
      sceneTitle: scene.title,
      location: scene.location,
      updatedAt: stat.mtime.toISOString()
    };
  } catch (error) {
    console.warn(id, error);
    return { id, title };
  }
}

function publicStory(
  { bible, raw, session, recentTurns, savedDesign, previousTurn, ...story }: Awaited<ReturnType<typeof load>>,
  language: Language
) {
  return {
    ...story,
    processing: false,
    canRollback: !story.pending && previousTurn?.turn === story.state.turn - 1,
    recap: buildRecap(story.state, story.scene, language),
    design: savedDesign?.sceneKey === story.sceneKey ? savedDesign.design : undefined
  };
}

async function create(id: string, title: string, draft: Draft, session?: AgentSession, language: Language = "id") {
  const dir = join(root, id);
  const staging = await mkdtemp(join(root, ".new-"));
  try {
    await Bun.write(
      join(staging, "world_bible.md"),
      `# ${title}\n\n${draft.bible!.replace(/^# .*\n?/, "").trim()}\n\n${logLinks(undefined, language)}\n`
    );
    await commit(
      staging,
      { ...draft.state, turn: 0 },
      { scene: draft.scene, session },
      recordTurn(0, draft.state.lastBeat, draft.scene)
    );
    await rename(staging, dir);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return publicStory(await load(dir), language);
}

export {
  snapshots,
  root,
  exclusively,
  load,
  storyDir,
  type SavedDesign,
  atomicWrite,
  commit,
  publicStory,
  turning,
  sceneForPrompt,
  logName,
  contextFromLog,
  recordTurn,
  sceneDocument,
  logEntries,
  applyJournal,
  logIndexDocument,
  archivedStory,
  create,
  cleanDeletedStories,
  idPattern,
  logIndex,
  storySummary,
  recoveryStories,
  restoreStory,
  purgeStory,
  readStory,
  storyLog,
  deleteStory
};
