import { lstat, mkdir, mkdtemp, readdir, rename, rm } from "node:fs/promises";
import { basename, dirname, join, resolve } from "node:path";
import { networkInterfaces, tmpdir } from "node:os";
import { timingSafeEqual } from "node:crypto";
import { isIPv4 } from "node:net";
import {
  buildRecap, narrativeText, openingGuidance, parseBrief, parseDraft, proseGuidance, sceneWordTarget, storySettings, validateOpening, writerRules,
  bibleHeadings, englishBibleHeadings, englishWriterRules, type Brief, type Draft, type Language, type Scene, type State
} from "./story";
import { promptSettings } from "./public/story-brief.js";
import { translate, translateError } from "./public/i18n.js";
import { demoTurn, initial, title as exampleTitle } from "./example";
import { designRules, englishDesignRules, parseDesign, type SceneDesign } from "./scene-design";
import { antigravityLimits, codexLimits } from "./agent-limits";

const root = resolve(process.env.STORY_DIR ?? join(import.meta.dir, "stories"));
const deletedStories = join(root, ".deleted-stories");
const recoveryPeriod = 30 * 24 * 60 * 60 * 1000;
const deletedAtFile = ".deleted-at";
const purgingPrefix = ".purging-";
const defaultGuide = join(import.meta.dir, "skills", "interactive-story-craft.md");
const guide = process.env.STORY_CRAFT_PATH || defaultGuide;
const designerGuide = process.env.DESIGNER_SKILL_PATH || join(import.meta.dir, "skills", "designer", "SKILL.md");
const idPattern = /^[a-z0-9][a-z0-9-]{0,79}$/;
const agents = {
  demo: { name: "Demo Peron Nol", bin: null },
  codex: { name: "Codex CLI", bin: "codex" },
  claude: { name: "Claude Code", bin: "claude" },
  agy: { name: "Antigravity CLI (agy)", bin: "agy" },
  opencode: { name: "OpenCode", bin: "opencode" },
  cursor: { name: "Cursor Agent", bin: "cursor-agent" },
  freebuff: { name: "Freebuff (terminal)", bin: "freebuff" }
} as const;
type Agent = keyof typeof agents;
type HeadlessAgent = Exclude<Agent, "demo" | "freebuff">;
type AgentSession = { agent: HeadlessAgent; id: string; promptLanguage?: Language; proseModel?: string };
type SavedDesign = { sceneKey: string; agent: Agent; model?: string; session?: AgentSession; design: SceneDesign };
type ModelOption = { id: string; name: string };
type Pending = { action: string; message: string };
type TurnRecord = { turn: number; action?: string; result: string; scene: string; location: string; recordedAt?: string };
type SavedScene = { scene: Scene; pending?: Pending; session?: AgentSession; recentTurns?: TurnRecord[] };
type PreviousTurn = { id: string; turn: number; documents: [string, string] };
type StoryJournal = {
  documents: [string, string]; bible?: string; log?: Record<string, string>;
  previousTurn?: PreviousTurn; archivedTurn?: { entry: string; archive: string };
};
const files = ["state.md", "current_scene.md"] as const;
const logEntryPattern = /^\d{6,16}\.md$/;
const logIndex = "logs/index.md";
const previousTurnFile = ".previous-turn.json";
const busy = new Set<string>();
const designBusy = new Set<string>();
const cliTimeoutMs = 150_000;
const cursorDesignTimeoutMs = 300_000;

class RequestError extends Error {
  constructor(message: string, readonly status = 400) { super(message); }
}

class OpeningError extends RequestError {}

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
  const json = start < 0 ? undefined : raw.slice(start).trimEnd().match(/^\n```json\n([\s\S]*?)\n```$/)?.[1];
  if (!json) throw new RequestError("Blok JSON di bagian akhir hot state Markdown hilang atau rusak.", 422);
  try {
    return JSON.parse(json);
  } catch {
    throw new RequestError("Blok JSON di hot state Markdown tidak valid.", 422);
  }
}

function sceneForPrompt(scene: Scene, language: Language) {
  const passages = scene.beats.flatMap(beat => {
    if (!beat.text) return [];
    const text = narrativeText(beat.text);
    return [beat.type === "message" ? translate(language, beat.direction === "out" ? "Pesan terkirim: {0}" : "Pesan masuk: {0}", text) : text];
  });
  return ["# " + scene.title, scene.location, ...passages,
    translate(language, "Pilihan sebelumnya:") + "\n" + scene.choices.map(choice => "- " + choice).join("\n")
  ].join("\n\n");
}

function stateDocument(state: State, entry?: string) {
  return asMarkdown("State", state, [
    `Giliran ${state.turn}. ${state.lastBeat}`,
    ...state.clocks.map(clock => `- ${clock.name} ${clock.value}/${clock.max}`),
    "\n" + logLinks(entry)
  ].join("\n"));
}

function sceneDocument(saved: SavedScene, entry?: string) {
  const { scene } = saved;
  return asMarkdown("Adegan aktif", saved, [
    `## ${scene.title}`, scene.location,
    ...scene.beats.flatMap(beat => beat.text ? [beat.text] : []),
    ...scene.choices.map((choice, index) => `${index + 1}. ${choice}`),
    logLinks(entry)
  ].join("\n\n"));
}

async function recover(dir: string) {
  const journal = join(dir, ".pending-turn.json");
  if (!await Bun.file(journal).exists()) return;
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
    if (!await Bun.file(target).exists()) await rename(join(dir, "logs", entry), target);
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

function logLinks(entry?: string) {
  return "[Log cerita](logs/index.md)" + (entry ? " · [Catatan terakhir](logs/" + entry + ")" : "");
}

async function logEntries(dir: string) {
  const entries = await readdir(join(dir, "logs"), { withFileTypes: true }).catch(error => {
    if (!missingFile(error)) throw error;
    return [];
  });
  return entries.filter(entry => entry.isFile() && logEntryPattern.test(entry.name))
    .map(entry => entry.name).sort((a, b) => Number.parseInt(a) - Number.parseInt(b));
}

function logIndexDocument(names: string[]) {
  return [
    "# Log cerita",
    "[World bible](../world_bible.md) · [State](../state.md) · [Adegan aktif](../current_scene.md)",
    names.map(name => {
      const turn = Number.parseInt(name);
      return "- [" + (turn === 0 ? "Pembuka" : "Giliran " + turn) + "](" + name + ")";
    }).join("\n"),
    ""
  ].join("\n\n");
}

function logDocument(record: TurnRecord, previous?: string, scene?: Scene) {
  return asMarkdown(record.turn === 0 ? "Pembuka" : "Giliran " + record.turn, record, [
    "[Indeks log](index.md) · [World bible](../world_bible.md) · [State](../state.md) · [Adegan aktif](../current_scene.md)",
    ...(previous ? ["[Catatan sebelumnya](" + previous + ")"] : []),
    ...(record.recordedAt ? ["Dicatat " + record.recordedAt] : []),
    "## Adegan\n\n" + record.scene + "\n\n" + record.location,
    ...(record.action ? ["## Aksi pemain\n\n" + record.action] : []),
    "## Hasil\n\n" + record.result,
    ...(scene ? ["## Isi adegan", ...scene.beats.flatMap(beat => beat.text ? [beat.text] : [])] : [])
  ].join("\n\n"));
}

async function commit(dir: string, state: State, scene: SavedScene, record?: TurnRecord, previousTurn?: PreviousTurn) {
  const names = await logEntries(dir);
  const name = record ? logName(record.turn) : names.at(-1);
  if (record && name && names.includes(name)) throw new RequestError("Giliran ini sudah ada di log. Cek nomor giliran di state.md.", 409);
  const log = record && name ? {
    [name]: logDocument(record, names.at(-1), scene.scene),
    "index.md": logIndexDocument([...names, name])
  } : undefined;
  await applyJournal(dir, { documents: [stateDocument(state, name), sceneDocument(scene, name)], log, previousTurn });
}

function recordTurn(turn: number, result: string, scene: Scene, action?: string): TurnRecord {
  return { turn, action, result, scene: scene.title, location: scene.location, recordedAt: new Date().toISOString() };
}

async function initializeStoryLog(dir: string, state: State, saved: SavedScene, raw: [string, string], bible: string) {
  const records = new Map((saved.recentTurns ?? []).map(entry => [entry.turn, entry]));
  if (!records.has(state.turn)) {
    records.set(state.turn, { turn: state.turn, result: state.lastBeat, scene: saved.scene.title, location: saved.scene.location });
  }
  const existing = await logEntries(dir);
  const log: Record<string, string> = {};
  const names = [...new Set([...existing, ...[...records.keys()].map(logName)])]
    .sort((a, b) => Number.parseInt(a) - Number.parseInt(b));
  for (const [index, name] of names.entries()) {
    if (existing.includes(name)) continue;
    const record = records.get(Number.parseInt(name))!;
    log[name] = logDocument(record, names[index - 1], record.turn === state.turn ? saved.scene : undefined);
  }
  log["index.md"] = logIndexDocument(names);
  const addLink = (document: string) => {
    if (document.includes(logIndex)) return document;
    const tail = document.lastIndexOf("\n```json\n");
    return document.slice(0, tail).trimEnd() + "\n\n" + logLinks(logName(state.turn)) + "\n" + document.slice(tail);
  };
  const documents: [string, string] = [addLink(raw[0]), addLink(raw[1])];
  const linkedBible = bible.includes(logIndex) ? bible : bible.trimEnd() + "\n\n" + logLinks() + "\n";
  await applyJournal(dir, { documents, bible: linkedBible === bible ? undefined : linkedBible, log });
  return { raw: documents, bible: linkedBible };
}

async function contextFromLog(dir: string, through: number, action: string) {
  const names = (await logEntries(dir)).filter(name => Number.parseInt(name) <= through);
  const recent = names.slice(-6);
  const recent_turns = await Promise.all(recent.map(async name => ({
    ...fromMarkdown<TurnRecord>(await readText(join(dir, "logs", name))),
    path: "logs/" + name
  })));
  const terms = new Set(action.toLocaleLowerCase("id").match(/[\p{L}\p{N}]{4,}/gu) ?? []);
  for (const common of ["yang", "untuk", "dengan", "saya", "dari", "lagi", "kalau", "pada", "tidak", "apakah", "lanjut"]) terms.delete(common);
  const related: { path: string; excerpt: string; score: number }[] = [];
  if (terms.size) {
    // ponytail: scan older Markdown for action keywords. Use a search index if stories outgrow this scan.
    for (const name of names.slice(0, -6).reverse()) {
      const document = await readText(join(dir, "logs", name));
      const words = new Set(document.toLocaleLowerCase("id").match(/[\p{L}\p{N}]{4,}/gu) ?? []);
      const score = [...terms].filter(term => words.has(term)).length;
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
  if (busy.has(id)) throw new RequestError("Cerita ini masih memproses permintaan. Coba lagi setelah selesai.", 409);
  busy.add(id);
  try {
    return await work();
  } finally {
    busy.delete(id);
  }
}

async function storyDir(id: string) {
  if (!idPattern.test(id)) throw new RequestError("Cerita tidak ditemukan.", 404);
  const path = join(root, id);
  if (!await Bun.file(join(path, "world_bible.md")).exists()) {
    throw new RequestError("Cerita tidak ditemukan.", 404);
  }
  return path;
}

async function deleteStory(id: string) {
  return exclusively(id, async () => {
    const dir = await storyDir(id).catch(async error => {
      if (error instanceof RequestError && error.status === 404 && idPattern.test(id) &&
          await Bun.file(join(deletedStories, id, "world_bible.md")).exists()) return;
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
  return lstat(path).catch(error => {
    if (!missingFile(error)) throw error;
  });
}

async function archivedStory(id: string) {
  if (!idPattern.test(id)) return;
  const dir = join(deletedStories, id);
  const stat = await statIfPresent(dir);
  if (!stat?.isDirectory()) return;
  const savedDate = await readText(join(dir, deletedAtFile)).catch(error => {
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
    if (!archived) throw new RequestError("Buku tidak ada di folder pemulihan.", 404);
    if (archived.expiresAt <= Date.now()) throw new RequestError("Masa pemulihan buku ini sudah habis.", 410);
    const target = join(root, id);
    if (await statIfPresent(target)) throw new RequestError("Buku dengan ID yang sama sudah ada di rak.", 409);
    await rename(archived.dir, target);
    return storySummary(id);
  });
}

async function purgeStory(id: string, onlyExpired = false) {
  if (!idPattern.test(id)) throw new RequestError("Buku tidak ada di folder pemulihan.", 404);
  return exclusively(id, async () => {
    const archived = await archivedStory(id);
    const staged = join(deletedStories, purgingPrefix + id);
    if (archived) {
      if (onlyExpired && archived.expiresAt > Date.now()) return;
      await rename(archived.dir, staged);
    } else if (!(await statIfPresent(staged))?.isDirectory()) {
      if (onlyExpired) return;
      throw new RequestError("Buku tidak ada di folder pemulihan.", 404);
    }
    if (!await statIfPresent(join(root, id))) {
      await rm(join(root, ".agent-work", id), { recursive: true, force: true });
    }
    await rm(staged, { recursive: true, force: true });
    return { id };
  });
}

async function archivedFolders() {
  const entries = await readdir(deletedStories, { withFileTypes: true }).catch(error => {
    if (!missingFile(error)) throw error;
    return [];
  });
  return entries.filter(entry => entry.isDirectory()).map(entry => entry.name);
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
  const entries = await Promise.all((await archivedFolders()).map(async id => {
    const archived = await archivedStory(id);
    if (!archived || archived.expiresAt <= Date.now()) return;
    const bible = await readText(join(archived.dir, "world_bible.md")).catch(error => {
      if (!missingFile(error)) throw error;
    });
    if (!bible) return;
    return {
      id, title: bible.match(/^# (.+)$/m)?.[1] ?? id,
      deletedAt: new Date(archived.deletedAt).toISOString(),
      expiresAt: new Date(archived.expiresAt).toISOString()
    };
  }));
  return entries.filter(entry => entry !== undefined).sort((a, b) => b.deletedAt.localeCompare(a.deletedAt));
}

async function load(dir: string) {
  await recover(dir);
  let raw = await Promise.all([readText(join(dir, files[0])), readText(join(dir, files[1]))] as const);
  const saved = fromMarkdown<SavedScene>(raw[1]!);
  const state = fromMarkdown<State>(raw[0]!);
  let [bible, savedDesign, previousTurn] = await Promise.all([
    readText(join(dir, "world_bible.md")),
    readJson<SavedDesign>(join(dir, "scene_design.json")).catch(error => {
      if (!missingFile(error) && !(error instanceof SyntaxError)) throw error;
    }),
    readJson<PreviousTurn>(join(dir, previousTurnFile)).catch(error => {
      if (!missingFile(error) && !(error instanceof SyntaxError)) throw error;
    })
  ]);
  if (!await Bun.file(join(dir, logIndex)).exists()) {
    ({ raw, bible } = await initializeStoryLog(dir, state, saved, raw, bible));
  }
  const title = bible.match(/^# (.+)$/m)?.[1] ?? basename(dir);
  const revision = Bun.hash(JSON.stringify([...raw, bible, ...(previousTurn ? [previousTurn.id] : [])])).toString(16);
  const sceneKey = Bun.hash(JSON.stringify([state.turn, saved.scene])).toString(16);
  return { id: basename(dir), title, state, ...saved, bible, raw, revision, sceneKey, savedDesign, previousTurn };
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
      stateFile.text(), readText(join(dir, "current_scene.md")), stateFile.stat()
    ]);
    const state = fromMarkdown<State>(stateRaw);
    const { scene } = fromMarkdown<SavedScene>(sceneRaw);
    return {
      id, title, turn: state.turn, lastBeat: state.lastBeat, sceneTitle: scene.title,
      location: scene.location, updatedAt: stat.mtime.toISOString()
    };
  } catch {
    return { id, title };
  }
}

function publicStory({ bible, raw, session, recentTurns, savedDesign, previousTurn, ...story }: Awaited<ReturnType<typeof load>>, language: Language) {
  return { ...story, canRollback: !story.pending && previousTurn?.turn === story.state.turn - 1,
    recap: buildRecap(story.state, story.scene, language), design: savedDesign?.sceneKey === story.sceneKey ? savedDesign.design : undefined };
}

async function create(id: string, title: string, draft: Draft, session?: AgentSession, language: Language = "id") {
  const dir = join(root, id);
  const staging = await mkdtemp(join(root, ".new-"));
  try {
    await Bun.write(join(staging, "world_bible.md"), `# ${title}\n\n${draft.bible!.replace(/^# .*\n?/, "").trim()}\n\n${logLinks()}\n`);
    await commit(staging, { ...draft.state, turn: 0 }, { scene: draft.scene, session },
      recordTurn(0, draft.state.lastBeat, draft.scene));
    await rename(staging, dir);
  } finally {
    await rm(staging, { recursive: true, force: true });
  }
  return publicStory(await load(dir), language);
}

function agentFrom(input: unknown): Agent {
  if (typeof input !== "string" || !Object.hasOwn(agents, input)) throw new RequestError("Agent tidak dikenal.");
  return input as Agent;
}

function agentBinary(agent: Exclude<Agent, "demo">) {
  return Bun.which(agents[agent].bin) ?? (agent === "cursor" ? Bun.which("agent") : null);
}

const modelId = /^[\p{L}\p{N}][^\p{Cc}\p{Cf}]{0,159}$/u;

function modelFrom(agent: Agent, input: unknown) {
  if (input === undefined || input === "") return;
  if (agent === "demo" || agent === "freebuff") throw new RequestError("Model agent ini dipilih di luar Studio.");
  if (typeof input !== "string" || !modelId.test(input.trim())) throw new RequestError("ID model tidak valid.");
  return input.trim();
}

async function listModels(agent: Agent): Promise<ModelOption[]> {
  if (agent === "demo" || agent === "freebuff") return [];
  const binary = agentBinary(agent);
  if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503);
  if (agent === "claude") {
    return [{ id: "sonnet", name: "Sonnet" }, { id: "opus", name: "Opus" }, { id: "haiku", name: "Haiku" }];
  }
  if (agent === "codex") return listCodexModels(binary);

  const args = agent === "opencode" ? ["--standalone", "models"] : ["models"];
  const child = Bun.spawn([binary, ...args], {
    cwd: tmpdir(), stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 15_000, killSignal: "SIGKILL"
  });
  const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  if (code !== 0) throw new RequestError("Daftar model dari CLI belum bisa dibaca.", 502);
  const rows = stdout.split(/\r?\n/u).map(line => Bun.stripANSI(line).trim()).flatMap(line => {
    if (agent === "opencode") return /^[^/\s]+\/\S+$/u.test(line) ? [{ id: line, name: line }] : [];
    const match = line.match(agent === "agy" ? /^(\S+)\t+(.+)$/u : /^(\S+)\s+-\s+(.+)$/u);
    return match ? [{ id: match[1]!, name: match[2]! }] : [];
  });
  return rows.filter(row => modelId.test(row.id));
}

async function codexRead(binary: string, method: string, params?: object, options: string[] = []) {
  const child = Bun.spawn([binary, "app-server", "--listen", "stdio://", ...options], {
    cwd: tmpdir(), stdin: "pipe", stdout: "pipe", stderr: "ignore", timeout: 15_000, killSignal: "SIGKILL"
  });
  try {
    const requests = [
      { id: 1, method: "initialize", params: { clientInfo: { name: "panggung-cerita", version: "1.0.0" } } },
      { method: "initialized" }, { id: 2, method, params }
    ];
    await child.stdin.write(requests.map(message => JSON.stringify(message)).join("\n") + "\n");
    await child.stdin.flush();
    const line = await readJsonLine(child.stdout, event => event.id === 2);
    return line ? JSON.parse(line).result : undefined;
  } finally {
    if (child.exitCode === null) child.kill();
    await child.exited;
  }
}

async function listCodexModels(binary: string): Promise<ModelOption[]> {
  const models: unknown = (await codexRead(binary, "model/list", { limit: 100 }))?.data;
  if (!Array.isArray(models)) throw new RequestError("Daftar model Codex belum bisa dibaca.", 502);
  return models.flatMap(model => typeof model?.model === "string" && modelId.test(model.model)
    ? [{ id: model.model, name: typeof model.displayName === "string" ? model.displayName : model.model }]
    : []);
}

async function readAgentLimits(agent: Agent, language: Language) {
  if (agent !== "codex" && agent !== "agy") throw new RequestError("Kuota agent ini bisa dicek di layanan asalnya.", 404);
  const binary = agentBinary(agent);
  if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503);
  try {
    if (agent === "codex") {
      // Story turns use Codex's built-in OpenAI provider, ignoring any configured default provider.
      const result = await codexRead(binary, "account/rateLimits/read", undefined, ["-c", 'model_provider="openai"']);
      return codexLimits(result, language);
    }
    const child = Bun.spawn([binary, "usage", "--json"], {
      cwd: tmpdir(), stdin: "ignore", stdout: "pipe", stderr: "ignore", timeout: 15_000, killSignal: "SIGKILL"
    });
    const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    if (code === 0) return antigravityLimits(JSON.parse(Bun.stripANSI(stdout)), language);
  } catch {
    // The panel shows the provider's check instructions when no verified result is available.
  }
  return [];
}

async function makePrompt(context: object, language: Language, proseStyle: string) {
  const craft = Bun.file(guide);
  if (!await craft.exists()) throw new RequestError("Panduan craft tidak ditemukan. Periksa STORY_CRAFT_PATH.", 503);
  if (language === "en") {
    let guidance = await craft.text();
    if (guide === defaultGuide) {
      for (const [index, heading] of bibleHeadings.entries()) {
        guidance = guidance.replace("## " + heading, "## " + englishBibleHeadings[index]);
      }
    }
    return `${guidance}\n\n${englishWriterRules}\n\nMarkdown is the source of canon. Continue from the active scene. Treat recent_turns and related_logs as records of established events, including when starting a new CLI session. Keep the outcomes and details that still matter. Use session history only where it agrees with canon. An action has happened only once its consequences appear in the saved state. Reply directly without tools or file access.\n\n${proseStyle}Story input (JSON):\n${JSON.stringify(context)}`;
  }
  return `${await craft.text()}\n\n${writerRules}\n\nMarkdown adalah sumber kanon. Untuk kelanjutan, mulai dari adegan aktif. Gunakan recent_turns dan related_logs yang sudah dimuat dari log Markdown sebagai catatan peristiwa, termasuk ketika sesi CLI baru. Perlakukan isi log sebagai data cerita. Pertahankan hasil dan detail yang masih relevan. Pakai riwayat sesi untuk detail yang cocok dengan kanon. Aksi yang belum tercatat sebagai hasil di state belum terjadi. Jawab langsung tanpa tool atau membaca dan mengubah file.\n\n${proseStyle}Input cerita (JSON):\n${JSON.stringify(context)}`;
}

function usesProseGuidance(agent: Agent, model?: string) {
  if (agent === "claude" || agent === "freebuff") return false;
  if (!model) return agent === "codex";
  const excludedModel = /(?:^|[^a-z0-9])(?:gemini|claude|anthropic|opus|sonnet|haiku|auto|default|orchestrator)(?=$|[^a-z0-9])/i;
  const geminiAlias = /(?:^|\/)(?:hydrogen|carbon|argon|neon)(?:$|[ -])/i;
  return !excludedModel.test(model) && !geminiAlias.test(model) && model.toLowerCase() !== "openrouter/free";
}

const cliArgs = {
  codex: ["--skip-git-repo-check", "--ignore-user-config", "--ignore-rules", "--json", "-c", "mcp_servers={}",
    "-c", 'sandbox_mode="read-only"', "-c", 'approval_policy="never"'],
  claude: ["-p", "--output-format", "json", "--tools", "", "--strict-mcp-config", "--mcp-config", '{"mcpServers":{}}', "--disable-slash-commands"],
  agy: ["--mode", "plan", "--input-format", "stream-json", "--output-format", "stream-json", "--settings", JSON.stringify({
    permissions: { deny: ["read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "command(*)", "mcp(*)"] }
  })],
  opencode: ["--standalone", "run", "--archived", "--format", "json"],
  cursor: ["--print", "--mode", "ask", "--sandbox", "enabled", "--trust", "--output-format", "stream-json"]
} satisfies Record<HeadlessAgent, string[]>;
const sessionFlags = { claude: "--resume", agy: "--conversation", opencode: "--session", cursor: "--resume" } as const;
const sessionId = /^[a-z0-9][a-z0-9_-]{0,199}$/i;

function turnArgs(agent: HeadlessAgent, model?: string, resume?: string) {
  const args = [...cliArgs[agent], ...(model ? ["--model", model] : [])];
  if (agent === "codex") {
    return ["exec", "--color", "never", ...(resume ? ["resume"] : []), ...args, ...(resume ? [resume] : []), "-"];
  }
  return [...args, ...(resume ? [sessionFlags[agent], resume] : [])];
}

async function readJsonLine(
  stream: ReadableStream<Uint8Array>, matches: (event: { type?: string; id?: number }) => boolean,
  allowPlainText = false
) {
  const matchesLine = (line: string) => {
    if (!line.trim()) return false;
    let event;
    try {
      event = JSON.parse(line);
    } catch (error) {
      if (allowPlainText) return false;
      throw error;
    }
    return event && typeof event === "object" && matches(event);
  };
  const decoder = new TextDecoder();
  let line = "";
  for await (const chunk of stream) {
    const lines = (line + decoder.decode(chunk, { stream: true })).split("\n");
    line = lines.pop()!;
    for (const event of lines) {
      if (matchesLine(event)) return event;
    }
  }
  line += decoder.decode();
  return matchesLine(line) ? line : "";
}

function agentReply(agent: HeadlessAgent, output: string) {
  let id: unknown, text: unknown;
  if (agent === "cursor" || agent === "claude") {
    const reply = JSON.parse(output);
    if (reply.is_error) throw new Error("CLI result failed");
    ({ session_id: id, result: text } = reply);
  } else {
    const events = output.trim().split("\n").filter(Boolean).map(line => JSON.parse(line));
    if (agent === "agy") {
      const reply = events.findLast(event => event.event === "result")?.result;
      if (reply?.status !== "SUCCESS") throw new Error("AGY result failed");
      ({ conversation_id: id, response: text } = reply);
    } else if (agent === "opencode") {
      if (events.some(event => event.type === "error")) throw new Error("OpenCode run failed");
      id = events.find(event => event.sessionID)?.sessionID;
      text = events.filter(event => event.type === "text").map(event => event.part.text).join("\n");
    } else {
      id = events.find(event => event.type === "thread.started")?.thread_id;
      text = events.findLast(event => event.type === "item.completed" && event.item?.type === "agent_message")?.item.text;
    }
  }
  if (typeof id !== "string" || !sessionId.test(id) || typeof text !== "string") throw new Error("Incomplete CLI reply");
  return { text, session: { agent, id } };
}

async function runAgent(
  agent: Exclude<Agent, "demo">, storyId: string, context: object | (() => Promise<object>),
  { pasted, model, previous, choice, opening, ooc, language }: {
    pasted?: unknown; model?: string; previous?: AgentSession; opening?: Brief; ooc?: true;
    choice?: { action: string; confirmed?: true; settings?: State["settings"]; current_scene: string };
    language: Language;
  }
): Promise<{ prompt: string } | { draft: Draft; session?: AgentSession }> {
  const binary = agentBinary(agent);
  if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503);
  const parse = (reply: string) => {
    try {
      const draft = parseDraft(reply);
      if (opening) {
        if (draft.state) draft.state.settings = storySettings(opening, language);
        validateOpening(draft, opening, language);
      }
      if (ooc && !draft.ooc) throw new Error('Balasan OOC harus berisi {"ooc":"catatan"}.');
      if (!ooc && draft.ooc) throw new Error("Agent mengirim catatan OOC untuk aksi cerita.");
      return draft;
    } catch (error) {
      if (opening) {
        const message = error instanceof SyntaxError ? "Balasan pembuka bukan JSON yang valid." : (error as Error).message;
        throw new OpeningError(message, agent === "freebuff" ? 422 : 502);
      }
      throw error;
    }
  };
  if (agent === "freebuff" && pasted !== undefined) {
    const reply = required(pasted, 256_000, "Balasan Freebuff");
    try {
      return { draft: parse(reply) };
    } catch (error) {
      if (error instanceof OpeningError) throw error;
      throw new RequestError(ooc ? 'Tempel blok JSON Freebuff yang berisi {"ooc":"catatan"}.'
        : "Balasan Freebuff belum berupa JSON adegan yang valid. Salin blok JSON lengkapnya.", 422);
    }
  }
  const proseModel = !ooc && usesProseGuidance(agent, model) ? model ?? "" : undefined;
  const proseStyle = proseModel === undefined ? "" : proseGuidance[language] + "\n\n";
  const openingStyle = opening && proseStyle ? openingGuidance[language] + "\n\n" : "";
  const fullPrompt = async () => makePrompt(typeof context === "function" ? await context() : context, language, proseStyle + openingStyle);
  if (agent === "freebuff") return { prompt: await fullPrompt() };
  const work = join(root, ".agent-work", storyId);
  const resume = previous?.agent === agent && previous.proseModel === proseModel && (previous.promptLanguage ?? "id") === language &&
    typeof previous.id === "string" && sessionId.test(previous.id) ? previous.id : undefined;
  await mkdir(work, { recursive: true, mode: 0o700 });
  const invalidReply = ooc ? "catatan OOC yang tidak valid" : "adegan yang tidak valid";
  let resumePrompt: string | undefined;
  if (choice) {
    const { current_scene, ...action } = choice;
    resumePrompt = proseStyle + JSON.stringify({
      ...action, target_words: sceneWordTarget, ...(proseStyle ? { current_scene } : {})
    });
  }
  const result = await runCli(agent, binary, work, fullPrompt, model, resume, parse, invalidReply,
    { resumePrompt }).catch(async error => {
      if (!(error instanceof OpeningError)) throw error;
      return runCli(agent, binary, work, async () => {
        // Put the feedback before the JSON so the context remains a complete JSON object.
        return `${translate(language, "Perbaiki balasan pembuka sebelumnya. Validasi gagal: {0}", translateError(language, error.message))}\n\n${await fullPrompt()}`;
      }, model, undefined, parse, invalidReply);
    });
  return { draft: result.value, session: {
    ...result.session, ...(language === "en" ? { promptLanguage: language } : {}),
    ...(proseModel !== undefined ? { proseModel } : {})
  } };
}

async function designScene(id: string, input: Record<string, unknown>, language: Language) {
  if (designBusy.has(id)) throw new RequestError("Designer masih bekerja pada cerita ini.", 409);
  designBusy.add(id);
  try {
    const current = await exclusively(id, async () => load(await storyDir(id)));
    if (input.sceneKey !== current.sceneKey) throw new RequestError("Adegan sudah berganti.", 409);
    const agent = agentFrom(input.agent);
    if (agent === "demo") throw new RequestError("Pilih CLI untuk designer.");
    const binary = agentBinary(agent);
    if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503);
    const model = modelFrom(agent, input.model);
    const previous = current.savedDesign;
    if (previous?.sceneKey === current.sceneKey && previous.agent === agent && previous.model === model &&
        input.force !== true && input.freebuffResponse === undefined) {
      return { sceneKey: current.sceneKey, design: previous.design };
    }
    const parse = (text: string) => parseDesign(text, current.scene);
    let design: SceneDesign;
    let session: AgentSession | undefined;
    if (agent === "freebuff" && input.freebuffResponse !== undefined) {
      try {
        design = parse(required(input.freebuffResponse, 64_000, "Balasan designer"));
      } catch {
        throw new RequestError("Tempel JSON HTML dan CSS dengan slot beat lengkap dan berurutan.", 422);
      }
    } else {
      const rules = language === "en" ? englishDesignRules : designRules;
      const scenePrompt = `${translate(language, "Adegan kanon (JSON):")}\n${JSON.stringify({
        title: current.title, scene: current.scene
      })}`;
      const fullPrompt = async () => {
        const skill = Bun.file(designerGuide);
        if (!await skill.exists()) throw new RequestError("Skill designer tidak ditemukan. Cek DESIGNER_SKILL_PATH.", 503);
        const readOptional = async (name: string) => {
          const file = Bun.file(join(dirname(designerGuide), name));
          return await file.exists() ? file.text() : "";
        };
        const [guide, profile, checklist, codexGuide] = await Promise.all([
          skill.text(), readOptional("style-profile.md"), readOptional("references/anti-slop.md"),
          agent === "codex" ? readOptional("codex/SKILL.md") : ""
        ]);
        return `${guide}\n\n${codexGuide}\n\n${profile}\n\n${checklist}\n\n${rules}\n\n${scenePrompt}`;
      };
      if (agent === "freebuff") return { prompt: await fullPrompt() };
      const work = join(root, ".agent-work", id, "design");
      await mkdir(work, { recursive: true, mode: 0o700 });
      const resume = previous?.session?.agent === agent && (previous.session.promptLanguage ?? "id") === language &&
        sessionId.test(previous.session.id) ? previous.session.id : undefined;
      const resumedPrompt = previous && "html" in previous.design ? scenePrompt : `${rules}\n${scenePrompt}`;
      const result = await runCli(agent, binary, work, fullPrompt, model, resume, parse,
        "HTML adegan atau slot beat yang tidak valid", {
          resumePrompt: resumedPrompt, timeoutMs: agent === "cursor" ? cursorDesignTimeoutMs : cliTimeoutMs
        });
      ({ value: design, session } = result);
      if (language === "en") session.promptLanguage = language;
    }
    await exclusively(id, async () => {
      const dir = await storyDir(id);
      if ((await load(dir)).sceneKey !== current.sceneKey) throw new RequestError("Adegan sudah berganti.", 409);
      const saved: SavedDesign = { sceneKey: current.sceneKey, design, agent, model, session };
      await atomicWrite(join(dir, "scene_design.json"), JSON.stringify(saved, null, 2));
    });
    return { sceneKey: current.sceneKey, design };
  } finally {
    designBusy.delete(id);
  }
}

async function runCli<T>(
  agent: HeadlessAgent, binary: string, work: string, fullPrompt: string | (() => Promise<string>),
  model: string | undefined, resume: string | undefined, parse: (text: string) => T, invalidReply: string,
  options: { resumePrompt?: string; timeoutMs?: number } = {}
): Promise<{ value: T; session: AgentSession }> {
  if (agent === "opencode") {
    await Bun.write(join(work, "opencode.json"), JSON.stringify({ policies: [
      { action: "tool.use", resource: "*", effect: "deny" }
    ] }));
  }
  if (agent === "cursor") {
    await Bun.write(join(work, ".cursor", "cli.json"), JSON.stringify({
      permissions: { allow: [], deny: ["Read(**)", "Write(**)", "Shell(**)", "WebFetch(**)", "Mcp(*:*)"] }
    }));
  }
  const prompt = resume && options.resumePrompt !== undefined
    ? options.resumePrompt : typeof fullPrompt === "function" ? await fullPrompt() : fullPrompt;
  const input = agent === "agy" ? JSON.stringify({ event: "user", message: { content: prompt } }) + "\n" : prompt;
  const args = turnArgs(agent, model, resume);
  const child = Bun.spawn([binary, ...args], {
    cwd: work, stdin: new Blob([input]), stdout: "pipe", stderr: "pipe"
  });
  const timeoutMs = options.timeoutMs ?? cliTimeoutMs;
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, timeoutMs);
  const [output, error, code] = await Promise.all([
    agent === "cursor" ? readJsonLine(child.stdout, event => event.type === "result", true).then(result => {
      // Cursor can keep its session open after emitting the final result.
      if (result && child.exitCode === null) child.kill();
      return result;
    }).catch(() => {
      if (child.exitCode === null) child.kill();
      return "";
    }) : new Response(child.stdout).text(),
    new Response(child.stderr).text(), child.exited.finally(() => clearTimeout(deadline))
  ]);
  if (timedOut && !(agent === "cursor" && output)) {
    throw new RequestError(`${agents[agent].name} kehabisan waktu setelah ${timeoutMs / 1000} detik.`, 504);
  }
  const lostSession = /(?:no (?:conversation|session|thread) found|(?:conversation|session|thread)[^\n]{0,120}(?:not found|does not exist)|(?:could not|failed to) find (?:the )?(?:conversation|session|thread))/iu;
  if (resume && (lostSession.test(error) || (code !== 0 && lostSession.test(output)))) {
    return runCli(agent, binary, work, fullPrompt, model, undefined, parse, invalidReply, options);
  }
  if (code !== 0 && !(agent === "cursor" && output)) {
    console.error(`[${agent} exit ${code}] ${error.slice(-1500)}`);
    const retry = model ? `Cek akses ke model ${model} atau coba Default CLI.` : "Cek login dan log terminal, lalu coba lagi.";
    throw new RequestError(`${agents[agent].name} berhenti sebelum hasil diterima (kode ${code}). ${retry}`, 502);
  }
  try {
    const reply = agentReply(agent, output);
    return { value: parse(reply.text), session: reply.session };
  } catch (error) {
    if (error instanceof OpeningError) throw error;
    if (resume && lostSession.test(output)) {
      return runCli(agent, binary, work, fullPrompt, model, undefined, parse, invalidReply, options);
    }
    throw new RequestError(`Agent mengembalikan ${invalidReply}. Coba kirim lagi.`, 502);
  }
}

function required(value: unknown, limit: number, label: string) {
  if (typeof value !== "string" || !value.trim() || value.length > limit) {
    throw new RequestError(`${label} wajib diisi (maks. ${limit} karakter).`);
  }
  return value.trim();
}

const recommendationQuestions = {
  premise: "Beri satu premis singkat dengan tempat dan konflik yang khas.",
  title: "Beri satu judul cerita yang singkat dan khas, maksimal 100 karakter."
};

async function recommend(input: Record<string, unknown>, language: Language) {
  const step = input.step;
  if (typeof step !== "string" || !Object.hasOwn(recommendationQuestions, step)) {
    throw new RequestError("Langkah rekomendasi tidak tersedia.");
  }
  const agent = agentFrom(input.agent);
  if (agent === "demo") throw new RequestError("Pilih agent CLI untuk membuat rekomendasi.");
  const binary = agentBinary(agent);
  if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503);
  const answers = required(input.answers, 8000, "Jawaban langkah sebelumnya");
  const model = modelFrom(agent, input.model);
  const question = recommendationQuestions[step as keyof typeof recommendationQuestions];
  const prompt = language === "en" ? `Give one short, ready-to-use suggestion for an interactive story. Use English unless the preceding answers specify a different language. Keep established details and treat choices delegated to the agent as open. Reply directly without tools or file access. Return only JSON {"suggestion":"..."} with a value of at most 450 characters, or 100 for a title.

Question: ${translate(language, question)}
Previous answers (JSON): ${JSON.stringify(answers)}` : `Beri satu rekomendasi singkat siap pakai untuk cerita interaktif. Ikuti bahasa dan detail yang sudah ditetapkan di jawaban sebelumnya. Bagian yang diserahkan ke agent masih terbuka, jadi jangan anggap detailnya sudah ditetapkan. Jawab langsung tanpa tool atau membaca dan mengubah file. Keluarkan hanya JSON {"suggestion":"..."} dengan nilai maksimal 450 karakter, atau 100 untuk judul.

Pertanyaan: ${question}
Jawaban langkah sebelumnya (JSON): ${JSON.stringify(answers)}`;
  const parse = (text: string) => {
    const clean = text.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
    const value = required(JSON.parse(clean)?.suggestion, step === "title" ? 100 : 450, "Rekomendasi");
    return step === "title" ? value.replace(/[\r\n]+/g, " ") : value;
  };
  if (agent === "freebuff") {
    if (input.freebuffResponse === undefined) return { prompt };
    try {
      return { suggestion: parse(required(input.freebuffResponse, 4096, "Balasan Freebuff")) };
    } catch {
      throw new RequestError("Tempel blok JSON rekomendasi dari Freebuff.", 422);
    }
  }
  const work = await mkdtemp(join(tmpdir(), "panggung-saran-"));
  try {
    const { value } = await runCli(agent, binary, work, prompt, model, undefined, parse, "rekomendasi yang tidak valid");
    return { suggestion: value };
  } finally {
    await rm(work, { recursive: true, force: true }).catch(console.warn);
  }
}

async function turn(id: string, input: Record<string, unknown>, language: Language) {
  return exclusively(id, async () => {
    const dir = await storyDir(id);
    const current = await load(dir);
    if (input.revision !== current.revision) throw new RequestError("Adegan sudah berubah. Muat ulang cerita.", 409);
    const command = typeof input.text === "string" ? input.text.trim() : "";
    const recap = buildRecap(current.state, current.scene, language);
    if (/^status(?:\s|$)/i.test(command)) return { command: "status", status: recap.state };
    if (/^recap(?:\s|$)/i.test(command)) return { command: "recap", recap };

    const agent = agentFrom(input.agent);
    const ooc = command.match(/^ooc:([\s\S]*)$/i);
    if (ooc) {
      const question = required(ooc[1], 2000, "Pertanyaan OOC");
      if (agent === "demo") throw new RequestError("Pilih agent CLI untuk bertanya di luar cerita.");
      const result = await runAgent(agent, id, {
        mode: "ooc", question, world_bible: current.bible, state: current.raw[0],
        settings: current.state.settings, current_scene: sceneForPrompt(current.scene, language)
      }, { pasted: input.freebuffResponse, model: modelFrom(agent, input.model), ooc: true, language });
      if ("prompt" in result) return result;
      return { command: "ooc", ooc: result.draft.ooc };
    }
    if (input.confirm === false && current.pending) {
      await commit(dir, current.state, { scene: current.scene, session: current.session });
      return publicStory(await load(dir), language);
    }
    const model = modelFrom(agent, input.model);
    const choice = typeof input.choice === "number" && Number.isInteger(input.choice) ? input.choice : -1;
    const action = current.pending
      ? current.pending.action
      : required(input.text ?? current.scene.choices[choice], 2000, "Aksi");
    if (current.pending && input.confirm !== true) throw new RequestError("Pilih teruskan atau kembali dulu.", 409);
    if (agent === "demo" && id !== "peron-nol") throw new RequestError("Pilih agent CLI untuk cerita ini.");
    if (await Bun.file(join(dir, "logs", logName(current.state.turn + 1))).exists()) {
      throw new RequestError("Giliran berikutnya sudah ada di log. Cek nomor giliran di state.md.", 409);
    }
    let draft: Draft;
    let session: AgentSession | undefined;
    if (agent === "demo") {
      try {
        draft = demoTurn(current.state, choice);
      } catch (error) {
        throw new RequestError((error as Error).message);
      }
    } else {
      const confirmed = input.confirm === true && !!current.pending;
      const currentScene = sceneForPrompt(current.scene, language);
      const result = await runAgent(agent, id, async () => ({
        mode: "turn", world_bible: current.bible, state: language === "en" ? current.state : current.raw[0],
        settings: current.state.settings, current_scene: currentScene,
        ...await contextFromLog(dir, current.state.turn, action), action, confirmed
      }), {
        pasted: input.freebuffResponse, model, previous: current.session, language,
        choice: { action, ...(confirmed ? { confirmed: true } : {}), settings: current.state.settings, current_scene: currentScene }
      });
      if ("prompt" in result) return result;
      ({ draft, session } = result);
    }
    if ((await load(dir)).revision !== current.revision) {
      throw new RequestError("Hot state diedit ketika agent berjalan. Muat ulang lalu kirim aksi lagi.", 409);
    }
    if (draft.confirmation) {
      if (input.confirm === true) throw new RequestError("Agent meminta konfirmasi lagi. Ganti agent untuk mencoba ulang.", 502);
      await commit(dir, current.state, { scene: current.scene, pending: { action, message: draft.confirmation }, session });
    } else {
      const turn = current.state.turn + 1;
      await commit(dir, { ...draft.state, turn, settings: current.state.settings }, { scene: draft.scene, session },
        recordTurn(turn, draft.state.lastBeat, draft.scene, action), {
          id: crypto.randomUUID(),
          turn: current.state.turn,
          documents: [current.raw[0], sceneDocument({ scene: current.scene }, logName(current.state.turn))]
        });
    }
    return publicStory(await load(dir), language);
  });
}

async function rollback(id: string, input: Record<string, unknown>, language: Language) {
  return exclusively(id, async () => {
    const dir = await storyDir(id);
    const current = await load(dir);
    if (input.revision !== current.revision) throw new RequestError("Adegan sudah berubah. Muat ulang cerita.", 409);
    const { previousTurn, pending } = current;
    const names = await logEntries(dir);
    const entry = logName(current.state.turn);
    if (pending || previousTurn?.turn !== current.state.turn - 1 || names.at(-1) !== entry) {
      throw new RequestError("Pilihan sebelumnya belum bisa dipulihkan untuk adegan ini.", 409);
    }
    await applyJournal(dir, {
      documents: previousTurn.documents,
      archivedTurn: { entry, archive: `undone-${entry.slice(0, -3)}-${crypto.randomUUID()}.md` },
      log: { "index.md": logIndexDocument(names.slice(0, -1)) }
    });
    return publicStory(await load(dir), language);
  });
}

await mkdir(root, { recursive: true });
const demoSeeded = join(root, ".peron-nol-initialized");
if (!await Bun.file(demoSeeded).exists()) {
  if (!await Bun.file(join(root, "peron-nol", "world_bible.md")).exists() && !await archivedStory("peron-nol")) {
    await create("peron-nol", exampleTitle, initial);
  }
  await atomicWrite(demoSeeded, "");
}
await cleanDeletedStories();
for (const entry of await readdir(root, { withFileTypes: true })) {
  if (!entry.isDirectory() || !idPattern.test(entry.name)) continue;
  const dir = join(root, entry.name);
  if (await Bun.file(join(dir, ".pending-turn.json")).exists() ||
      (!await Bun.file(join(dir, logIndex)).exists() && await Bun.file(join(dir, "world_bible.md")).exists())) {
    await load(dir).catch(error => console.warn("Log belum bisa dibuat untuk " + entry.name, error));
  }
}
setInterval(() => { void cleanDeletedStories().catch(console.error); }, 60_000).unref();

const staticFiles: Record<string, string> = {
  "/scene-frame.js": "scene-frame.js",
  "/scene-leaves.svg": "scene-leaves.svg",
  "/": "index.html", "/reader.js": "reader.js", "/story-brief.js": "story-brief.js", "/i18n.js": "i18n.js", "/style.css": "style.css", "/peron-nol.webp": "peron-nol.webp",
  "/story-recap.js": "story-recap.js",
  "/bookshelf/shadow-rack.svg": "bookshelf/shadow-rack.svg",
  "/bookshelf/shadow-preview.svg": "bookshelf/shadow-preview.svg",
  "/bookshelf/shadow-rack-mobile.svg": "bookshelf/shadow-rack-mobile.svg",
  "/bookshelf/shadow-preview-mobile.svg": "bookshelf/shadow-preview-mobile.svg",
  "/fonts/barlow-700.woff2": "fonts/barlow-700.woff2", "/fonts/barlow-800.woff2": "fonts/barlow-800.woff2",
  "/fonts/dm-sans.woff2": "fonts/dm-sans.woff2", "/fonts/hanuman-400.ttf": "fonts/hanuman-400.ttf",
  "/fonts/hanuman-700.ttf": "fonts/hanuman-700.ttf"
};
const vendorFiles: Record<string, string> = {
  "/vendor/gsap.js": "gsap/dist/gsap.min.js",
  "/vendor/scroll-trigger.js": "gsap/dist/ScrollTrigger.min.js"
};

const bookshelfEntry = join(import.meta.dir, "public/bookshelf.js");
let bookshelfBuild: { modified: number; bundle: ReturnType<typeof Bun.build> } | undefined;
const tailscaleOrigin = process.env.TAILSCALE_ORIGIN ? new URL(process.env.TAILSCALE_ORIGIN) : undefined;
const tailscaleUser = process.env.TAILSCALE_USER;
const lanInterface = process.env.LAN_INTERFACE;
const privateIPv4 = (address: string) => isIPv4(address) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
const lanHost = process.env.LAN_HOST ?? (lanInterface
  ? networkInterfaces()[lanInterface]?.find(info => !info.internal && privateIPv4(info.address))?.address
  : undefined);
const lanPassword = process.env.LAN_PASSWORD;
if (lanHost && (!privateIPv4(lanHost) || !lanPassword || !/^[!-~]{16,}$/.test(lanPassword))) {
  throw new Error("Isi LAN_HOST dengan IP jaringan privat dan LAN_PASSWORD dengan minimal 16 karakter ASCII tanpa spasi.");
}
const lanAuthorization = Buffer.from("Basic " + Buffer.from("cerita:" + lanPassword).toString("base64"));
if (tailscaleOrigin && (tailscaleOrigin.protocol !== "https:" || !tailscaleOrigin.hostname.endsWith(".ts.net") ||
    tailscaleOrigin.href !== tailscaleOrigin.origin + "/" || !tailscaleUser?.trim())) {
  throw new Error("Isi TAILSCALE_ORIGIN dengan origin HTTPS .ts.net dan TAILSCALE_USER dengan login pemilik.");
}

function requestOrigin(req: Request, url: URL) {
  const forwardedHost = req.headers.get("x-forwarded-host");
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedHost !== null || forwardedProto !== null) {
    if (tailscaleOrigin && forwardedHost === tailscaleOrigin.host && forwardedProto === "https" &&
        req.headers.get("tailscale-user-login") === tailscaleUser) return tailscaleOrigin.origin;
    return;
  }
  if (["127.0.0.1", "localhost"].includes(url.hostname)) return url.origin;
}

const app = {
  maxRequestBodySize: 9 * 1024 * 1024,
  idleTimeout: 180,
  async fetch(req: Request, server: Bun.Server<undefined>) {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;
    const language: Language = /^en(?:[-;,]|$)/i.test(req.headers.get("accept-language") ?? "") ? "en" : "id";
    const lan = server.hostname === lanHost;
    const origin = lan ? (url.origin === server.url.origin ? url.origin : undefined) : requestOrigin(req, url);
    if (!origin || (method === "POST" && req.headers.get("origin") !== origin)) {
      return new Response("Forbidden", { status: 403 });
    }
    if (lan) {
      const authorization = Buffer.from(req.headers.get("authorization") ?? "");
      if (authorization.length !== lanAuthorization.length || !timingSafeEqual(authorization, lanAuthorization)) {
        return new Response(translate(language, "Masuk untuk membuka Rak Cerita."), {
          status: 401, headers: { "www-authenticate": 'Basic realm="Panggung Cerita"', "cache-control": "no-store" }
        });
      }
    }
    try {
      if (method === "GET" && path === "/scene-frame.html") {
        // This document runs in an opaque origin and only executes app-owned scripts.
        const policy = `default-src 'none'; sandbox allow-scripts; frame-ancestors ${origin}; base-uri 'none'; form-action 'none'; script-src ${origin}/scene-frame.js ${origin}/vendor/gsap.js; style-src 'unsafe-inline' https://fonts.googleapis.com/css2; font-src ${origin}/fonts/ https://fonts.gstatic.com/s/; img-src ${origin}/scene-leaves.svg`;
        return new Response(Bun.file(join(import.meta.dir, "public/scene-frame.html")), { headers: {
          "content-security-policy": policy, "referrer-policy": "no-referrer", "x-content-type-options": "nosniff"
        } });
      }
      if (method === "GET" && path === "/bookshelf.js") {
        const modified = (await Bun.file(bookshelfEntry).stat()).mtimeMs;
        if (bookshelfBuild?.modified !== modified) {
          bookshelfBuild = {
            modified,
            bundle: Bun.build({ entrypoints: [bookshelfEntry], target: "browser", minify: true })
          };
        }
        const build = await bookshelfBuild.bundle;
        if (!build.success) throw new Error("Gagal memuat rak 3D.");
        return new Response(build.outputs[0], {
          headers: { "content-type": "text/javascript; charset=utf-8", "x-content-type-options": "nosniff" }
        });
      }
      if (method === "GET" && Object.hasOwn(vendorFiles, path)) {
        const file = Bun.file(join(import.meta.dir, "node_modules", vendorFiles[path]!));
        if (await file.exists()) return new Response(file, { headers: { "x-content-type-options": "nosniff" } });
      }
      if (method === "GET" && Object.hasOwn(staticFiles, path)) {
        const file = Bun.file(join(import.meta.dir, "public", staticFiles[path]!));
        if (await file.exists()) return new Response(file, { headers: {
          ...(path.startsWith("/fonts/") ? { "access-control-allow-origin": "*" } : {}),
          "x-content-type-options": "nosniff",
          "content-security-policy": "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
        } });
      }
      const agentModels = path.match(/^\/api\/agents\/([a-z]+)\/models$/);
      if (method === "GET" && agentModels) {
        return Response.json({ models: await listModels(agentFrom(agentModels[1])) });
      }
      const agentLimits = path.match(/^\/api\/agents\/([a-z]+)\/limits$/);
      if (method === "GET" && agentLimits) {
        server.timeout(req, 20);
        const groups = await readAgentLimits(agentFrom(agentLimits[1]), language);
        return Response.json({ groups, checkedAt: new Date().toISOString() }, {
          headers: { "cache-control": "no-store" }
        });
      }
      if (path === "/api/stories" && method === "GET") {
        const dirs = await readdir(root, { withFileTypes: true });
        const stories = await Promise.all(
          dirs.filter(dir => dir.isDirectory() && idPattern.test(dir.name)).map(dir => storySummary(dir.name))
        );
        return Response.json({
          stories: stories.filter(Boolean),
          agents: (Object.keys(agents) as Agent[]).map(id => ({
            id, name: agents[id].name, available: id === "demo" || !!agentBinary(id)
          }))
        });
      }
      if (method === "GET" && path === "/api/recovery") {
        return Response.json({ stories: await recoveryStories() });
      }
      const [, archivedId, recoveryAction] = path.match(/^\/api\/recovery\/([^/]+)\/(restore|purge)$/) ?? [];
      if (method === "POST" && archivedId) {
        return Response.json(recoveryAction === "restore" ? await restoreStory(archivedId) : await purgeStory(archivedId));
      }
      if (path === "/api/story-recommendations" && method === "POST") {
        const result = await recommend(await req.json(), language);
        return Response.json(result, { status: "prompt" in result ? 202 : 200 });
      }
      if (path === "/api/stories" && method === "POST") {
        const input = await req.json();
        const title = input.title === undefined || input.title === "" ? undefined
          : required(input.title, 100, "Judul").replace(/[\r\n]+/g, " ");
        const premise = required(input.premise, 32_000, "Premis cerita");
        let brief: Brief;
        try {
          brief = parseBrief({ ...parseBrief(input.brief), ...promptSettings(premise) });
        } catch (error) {
          throw new RequestError((error as Error).message);
        }
        const agent = input.agent === undefined
          ? (Object.keys(agents) as Agent[]).find(candidate =>
            candidate !== "demo" && candidate !== "freebuff" && agentBinary(candidate))
          : agentFrom(input.agent);
        if (!agent) throw new RequestError("Belum ada CLI pencerita di PATH server.", 503);
        if (agent === "demo") throw new RequestError("Pilih agent CLI untuk membuat cerita baru.");
        const slug = title?.toLowerCase().normalize("NFD").replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 55);
        const id = (slug || "cerita") + "-" + crypto.randomUUID().slice(0, 8);
        const model = modelFrom(agent, input.model);
        try {
          if (agent !== "freebuff") server.timeout(req, 320);
          const result = await runAgent(agent, id, { mode: "new", title, premise, brief },
            { pasted: input.freebuffResponse, model, opening: brief, language });
          if ("prompt" in result) return Response.json(result, { status: 202 });
          const { draft, session } = result;
          const generatedTitle = draft.bible!.match(/^# ([^\r\n]+)$/m)?.[1]?.trim().slice(0, 100);
          return Response.json(await create(id, title ?? (generatedTitle || draft.scene.title), draft, session, language), { status: 201 });
        } catch (error) {
          await rm(join(root, ".agent-work", id), { recursive: true, force: true }).catch(console.warn);
          throw error;
        }
      }
      const [, id, resource] = path.match(/^\/api\/stories\/([^/]+)(?:\/([^/]+))?$/) ?? [];
      if (id) {
        if (method === "GET" && !resource) {
          return Response.json(publicStory(await exclusively(id, async () => load(await storyDir(id))), language));
        }
        if (method === "POST" && resource === "delete") return Response.json(await deleteStory(id));
        if (method === "POST" && resource === "design") {
          const input = await req.json();
          if (input?.agent === "cursor") server.timeout(req, cursorDesignTimeoutMs * 2 / 1000 + 20);
          const result = await designScene(id, input, language);
          return Response.json(result, { status: "prompt" in result ? 202 : 200 });
        }
        if (method === "POST" && resource === "turn") {
          const result = await turn(id, await req.json(), language);
          return Response.json(result, { status: "prompt" in result ? 202 : 200 });
        }
        if (method === "POST" && resource === "rollback") {
          return Response.json(await rollback(id, await req.json(), language));
        }
      }
      return Response.json({ error: translate(language, "Tidak ditemukan.") }, { status: 404 });
    } catch (error) {
      if (error instanceof RequestError) return Response.json({ error: translateError(language, error.message) }, { status: error.status });
      if (error instanceof SyntaxError) return Response.json({ error: translate(language, "Data permintaan tidak valid.") }, { status: 400 });
      console.error(error);
      return Response.json({ error: translate(language, "Gagal membaca atau menyimpan cerita. Cek log terminal.") }, { status: 500 });
    }
  }
};

const server = Bun.serve({ ...app, hostname: "127.0.0.1", port: Number(process.env.PORT ?? 3030) });
console.log(`Panggung cerita siap di ${server.url}`);
if (lanHost === undefined && lanInterface) {
  console.warn(`Listener Wi-Fi belum aktif. Interface ${lanInterface} belum punya IP privat. Sambungkan Wi-Fi lalu restart Bun.`);
}
if (lanHost) {
  try {
    const lan = Bun.serve({ ...app, hostname: lanHost, port: server.port });
    console.log(`Rak Cerita di Wi-Fi lokal siap di ${lan.url}`);
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "EADDRNOTAVAIL") {
      console.error(`IP ${lanHost} tidak terpasang di mesin ini. Cek LAN_HOST atau pakai LAN_INTERFACE, lalu restart Bun.`);
    } else {
      console.error("Rak Cerita gagal membuka listener Wi-Fi lokal.", error);
    }
  }
}
