import { parseCommand } from "./commands";
import {
  type Language,
  buildRecap,
  storySettings,
  defaultBrief,
  pacingDirective,
  pacingProfiles,
  type Draft,
  normalizeClocks
} from "../story";
import {
  snapshots,
  exclusively,
  storyDir,
  load,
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
  logIndexDocument
} from "./storage";
import { RequestError } from "./errors";
import { normalizePacing } from "../public/story-brief.js";
import { agentFrom, modelFrom, type AgentSession } from "./agents";
import { required, runAgent } from "./prompts";
import { join } from "node:path";
import { demoTurn } from "../example";

async function turn(id: string, input: Record<string, unknown>, language: Language) {
  return exclusively(id, async () => {
    const dir = await storyDir(id);
    const current = await load(dir);
    if (input.revision !== current.revision) throw new RequestError("Adegan sudah berubah. Muat ulang cerita.", 409, "stale");
    const command = typeof input.text === "string" ? input.text.trim() : "";
    const parsed = parseCommand(command);
    const recap = buildRecap(current.state, current.scene, current.state.settings?.language ?? language);
    if (parsed?.kind === "status") return { command: "status", status: recap.state };
    if (parsed?.kind === "recap") return { command: "recap", recap };

    if (parsed?.kind === "pace") {
      if (id === "peron-nol")
        throw new RequestError("Tempo tidak bisa diganti di cerita demo.", 400, "invalid_field", "pacing");
      const pacing = normalizePacing(parsed.value);
      if (!pacing)
        throw new RequestError("Tempo tidak dikenal. Pilih seimbang, slow-burn, atau sat-set.", 400, "invalid_field", "pacing");
      const settings = current.state.settings ?? storySettings(defaultBrief, "id");
      await commit(
        dir,
        { ...current.state, settings: { ...settings, pacing } },
        { scene: current.scene, session: current.session, pending: current.pending }
      );
      return { command: "pace", pacing, story: publicStory(await load(dir), language) };
    }

    language = current.state.settings?.language ?? language;
    const pacing = current.state.settings?.pacing ?? "seimbang";
    const turn_number = current.state.turn + 1;
    const timing = {
      turn_number,
      pacing_directive: pacingDirective(language, pacing),
      clock_status: current.state.clocks.map(({ name, value, max }) => ({
        name,
        value,
        max,
        turns_until_fill_allowed: Math.max(0, pacingProfiles[pacing].noFillBeforeTurn - turn_number)
      }))
    };
    turning.add(id);
    try {
      const agent = agentFrom(input.agent);
      if (parsed?.kind === "ooc") {
        const question = required(parsed.value, 2000, "Pertanyaan OOC");
        if (agent === "demo") throw new RequestError("Pilih agent CLI untuk bertanya di luar cerita.");
        const result = await runAgent(
          agent,
          id,
          {
            mode: "ooc",
            question,
            world_bible: current.bible,
            state: current.raw[0],
            settings: current.state.settings,
            current_scene: sceneForPrompt(current.scene, language)
          },
          {
            pasted: input.freebuffResponse,
            model: modelFrom(agent, input.model),
            ooc: true,
            language,
            bible: current.bible,
            settings: current.state.settings
          }
        );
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
      if (current.pending && input.confirm !== true) throw new RequestError("Pilih teruskan atau kembali dulu.", 409, "stale");
      if (agent === "demo" && id !== "peron-nol") throw new RequestError("Pilih agent CLI untuk cerita ini.");
      if (await Bun.file(join(dir, "logs", logName(current.state.turn + 1))).exists()) {
        throw new RequestError("Giliran berikutnya sudah ada di log. Cek nomor giliran di state.md.", 409, "stale");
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
        const result = await runAgent(
          agent,
          id,
          async () => ({
            mode: "turn",
            ...timing,
            world_bible: current.bible,
            state: language === "en" ? current.state : current.raw[0],
            settings: current.state.settings,
            current_scene: currentScene,
            ...(await contextFromLog(dir, current.state.turn, action, current.state.settings?.language)),
            action,
            confirmed
          }),
          {
            pasted: input.freebuffResponse,
            model,
            previous: current.session,
            language,
            bible: current.bible,
            settings: current.state.settings,
            choice: {
              ...timing,
              action,
              ...(confirmed ? { confirmed: true } : {}),
              settings: current.state.settings,
              current_scene: currentScene
            }
          }
        );
        if ("prompt" in result) return result;
        ({ draft, session } = result);
      }
      if ((await load(dir)).revision !== current.revision) {
        throw new RequestError("Hot state diedit ketika agent berjalan. Muat ulang lalu kirim aksi lagi.", 409, "stale");
      }
      if (draft.confirmation) {
        if (input.confirm === true)
          throw new RequestError("Agent meminta konfirmasi lagi. Ganti agent untuk mencoba ulang.", 502, "agent_failed");
        await commit(dir, current.state, { scene: current.scene, pending: { action, message: draft.confirmation }, session });
      } else {
        const turn = current.state.turn + 1;
        const { clocks, notes } = normalizeClocks(current.state.clocks, draft.state.clocks, turn, pacing);
        if (notes.length) console.warn("Clock", id, notes);
        await commit(
          dir,
          { ...draft.state, clocks, turn, settings: current.state.settings },
          { scene: draft.scene, session },
          recordTurn(turn, draft.state.lastBeat, draft.scene, action),
          {
            id: crypto.randomUUID(),
            turn: current.state.turn,
            documents: [
              current.raw[0],
              sceneDocument({ scene: current.scene }, logName(current.state.turn), current.state.settings?.language)
            ]
          }
        );
      }
      return publicStory(await load(dir), language);
    } finally {
      turning.delete(id);
      snapshots.delete(id);
    }
  });
}

async function rollback(id: string, input: Record<string, unknown>, language: Language) {
  return exclusively(id, async () => {
    const dir = await storyDir(id);
    const current = await load(dir);
    if (input.revision !== current.revision) throw new RequestError("Adegan sudah berubah. Muat ulang cerita.", 409, "stale");
    const { previousTurn, pending } = current;
    const names = await logEntries(dir);
    const entry = logName(current.state.turn);
    if (pending || previousTurn?.turn !== current.state.turn - 1 || names.at(-1) !== entry) {
      throw new RequestError("Pilihan sebelumnya belum bisa dipulihkan untuk adegan ini.", 409, "stale");
    }
    await applyJournal(dir, {
      documents: previousTurn.documents,
      archivedTurn: { entry, archive: `undone-${entry.slice(0, -3)}-${crypto.randomUUID()}.md` },
      log: { "index.md": logIndexDocument(names.slice(0, -1), current.state.settings?.language) }
    });
    return publicStory(await load(dir), language);
  });
}

export { turn, rollback };
