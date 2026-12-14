import { join, dirname } from "node:path";
import {
  type Language,
  bibleHeadings,
  englishBibleHeadings,
  englishWriterRules,
  writerRules,
  type Brief,
  type StorySettings,
  type Draft,
  parseDraft,
  storySettings,
  validateOpening,
  proseGuidance,
  openingGuidance,
  pacingProfiles
} from "../story";
import { RequestError, DraftError } from "./errors";
import {
  type Agent,
  type AgentSession,
  agentBinary,
  agents,
  sessionId,
  runCli,
  cliTimeoutMs,
  agentFrom,
  modelFrom
} from "./agents";
import { genreContractBlock } from "../genres";
import { root, exclusively, load, storyDir, type SavedDesign, atomicWrite } from "./storage";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { translate, translateError } from "../public/i18n.js";
import { parseDesign, type SceneDesign, englishDesignRules, designRules } from "../scene-design";
import { tmpdir } from "node:os";

const defaultGuide = join(import.meta.dir, "..", "skills", "interactive-story-craft.md");
const guide = process.env.STORY_CRAFT_PATH || defaultGuide;
const designerGuide = process.env.DESIGNER_SKILL_PATH || join(import.meta.dir, "..", "skills", "designer", "SKILL.md");
const designBusy = new Set<string>();
const openingTimeoutMs = 240_000;

async function makePrompt(context: object, language: Language, proseStyle: string) {
  const craft = Bun.file(guide);
  if (!(await craft.exists()))
    throw new RequestError("Panduan craft tidak ditemukan. Periksa STORY_CRAFT_PATH.", 503, "agent_missing");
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

export function usesProseGuidance() {
  return process.env.STORY_PROSE_GUIDANCE !== "off";
}

async function runAgent(
  agent: Exclude<Agent, "demo">,
  storyId: string,
  context: object | (() => Promise<object>),
  {
    pasted,
    model,
    previous,
    choice,
    opening,
    ooc,
    language,
    bible = "",
    settings
  }: {
    pasted?: unknown;
    model?: string;
    previous?: AgentSession;
    opening?: Brief;
    ooc?: true;
    bible?: string;
    settings?: StorySettings;
    choice?: {
      turn_number: number;
      pacing_directive: string;
      clock_status: { name: string; value: number; max: number; turns_until_fill_allowed: number }[];
      action: string;
      confirmed?: true;
      settings?: StorySettings;
      current_scene: string;
    };
    language: Language;
  }
): Promise<{ prompt: string } | { draft: Draft; session?: AgentSession }> {
  const binary = agentBinary(agent);
  if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503, "agent_missing");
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
      if (opening || agent !== "freebuff") {
        const message =
          error instanceof SyntaxError
            ? opening
              ? "Balasan pembuka bukan JSON yang valid."
              : "Balasan agent bukan JSON yang valid."
            : (error as Error).message;
        console.warn(message);
        throw new DraftError(message, agent === "freebuff" ? 422 : 502, "agent_invalid");
      }
      throw error;
    }
  };
  if (agent === "freebuff" && pasted !== undefined) {
    const reply = required(pasted, 256_000, "Balasan Freebuff");
    try {
      return { draft: parse(reply) };
    } catch (error) {
      if (error instanceof DraftError) throw error;
      throw new RequestError(
        ooc
          ? 'Tempel blok JSON Freebuff yang berisi {"ooc":"catatan"}.'
          : "Balasan Freebuff belum berupa JSON adegan yang valid. Salin blok JSON lengkapnya.",
        422,
        "agent_invalid"
      );
    }
  }
  const useProse = !ooc && usesProseGuidance();
  const proseModel = useProse ? (model ?? "") : undefined;
  const proseStyle = proseModel === undefined ? "" : proseGuidance[language] + "\n\n";
  const openingStyle = opening && proseStyle ? openingGuidance[language] + "\n\n" : "";
  const genre_contract = genreContractBlock(opening ?? settings, bible, language);
  const fullPrompt = async () =>
    makePrompt(
      typeof context === "function" ? await context() : context,
      language,
      genre_contract + "\n\n" + proseStyle + openingStyle
    );
  if (agent === "freebuff") return { prompt: await fullPrompt() };
  const work = join(root, ".agent-work", storyId);
  const resume =
    previous?.agent === agent &&
    previous.proseModel === proseModel &&
    (previous.promptLanguage ?? "id") === language &&
    typeof previous.id === "string" &&
    sessionId.test(previous.id)
      ? previous.id
      : undefined;
  await mkdir(work, { recursive: true, mode: 0o700 });
  const invalidReply = ooc ? "catatan OOC yang tidak valid" : "adegan yang tidak valid";
  let resumePrompt: string | undefined;
  if (choice) {
    const { current_scene, ...action } = choice;
    resumePrompt =
      proseStyle +
      JSON.stringify({
        ...action,
        genre_contract,
        target_words: pacingProfiles[action.settings?.pacing ?? "seimbang"].sceneWords,
        ...(proseStyle ? { current_scene } : {})
      });
  }
  const result = await runCli(agent, binary, work, fullPrompt, model, resume, parse, invalidReply, {
    resumePrompt,
    timeoutMs: opening ? openingTimeoutMs : cliTimeoutMs
  }).catch(async (error) => {
    if (!(error instanceof DraftError)) throw error;
    const feedback = translate(
      language,
      opening ? "Perbaiki balasan pembuka sebelumnya. Validasi gagal: {0}" : "Perbaiki: {0}. Kirim ulang JSON lengkap.",
      translateError(language, error.message)
    );
    return runCli(
      agent,
      binary,
      work,
      async () => {
        // Put the feedback before the JSON so the context remains a complete JSON object.
        return `${feedback}\n\n${await fullPrompt()}`;
      },
      model,
      resume,
      parse,
      invalidReply,
      { resumePrompt: feedback, timeoutMs: opening ? openingTimeoutMs : cliTimeoutMs }
    );
  });
  return {
    draft: result.value,
    session: {
      ...result.session,
      ...(language === "en" ? { promptLanguage: language } : {}),
      ...(proseModel !== undefined ? { proseModel } : {})
    }
  };
}

async function designScene(id: string, input: Record<string, unknown>, language: Language) {
  if (designBusy.has(id)) throw new RequestError("Designer masih bekerja pada cerita ini.", 409, "busy");
  designBusy.add(id);
  try {
    const current = await exclusively(id, async () => load(await storyDir(id)));
    if (input.sceneKey !== current.sceneKey) throw new RequestError("Adegan sudah berganti.", 409, "stale");
    const agent = agentFrom(input.agent);
    if (agent === "demo") throw new RequestError("Pilih CLI untuk designer.");
    const binary = agentBinary(agent);
    if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503, "agent_missing");
    const model = modelFrom(agent, input.model);
    const previous = current.savedDesign;
    if (
      previous?.sceneKey === current.sceneKey &&
      previous.agent === agent &&
      previous.model === model &&
      input.force !== true &&
      input.freebuffResponse === undefined
    ) {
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
        title: current.title,
        scene: current.scene
      })}`;
      const fullPrompt = async () => {
        const skill = Bun.file(designerGuide);
        if (!(await skill.exists()))
          throw new RequestError("Skill designer tidak ditemukan. Cek DESIGNER_SKILL_PATH.", 503, "agent_missing");
        const readOptional = async (name: string) => {
          const file = Bun.file(join(dirname(designerGuide), name));
          return (await file.exists()) ? file.text() : "";
        };
        const [guide, profile, checklist, codexGuide] = await Promise.all([
          skill.text(),
          readOptional("style-profile.md"),
          readOptional("references/anti-slop.md"),
          agent === "codex" ? readOptional("codex/SKILL.md") : ""
        ]);
        return `${guide}\n\n${codexGuide}\n\n${profile}\n\n${checklist}\n\n${rules}\n\n${scenePrompt}`;
      };
      if (agent === "freebuff") return { prompt: await fullPrompt() };
      const work = join(root, ".agent-work", id, "design");
      await mkdir(work, { recursive: true, mode: 0o700 });
      const resume =
        previous?.session?.agent === agent &&
        (previous.session.promptLanguage ?? "id") === language &&
        sessionId.test(previous.session.id)
          ? previous.session.id
          : undefined;
      const resumedPrompt = previous && "html" in previous.design ? scenePrompt : `${rules}\n${scenePrompt}`;
      const result = await runCli(
        agent,
        binary,
        work,
        fullPrompt,
        model,
        resume,
        parse,
        "HTML adegan atau slot beat yang tidak valid",
        {
          resumePrompt: resumedPrompt,
          timeoutMs: cliTimeoutMs
        }
      );
      ({ value: design, session } = result);
      if (language === "en") session.promptLanguage = language;
    }
    await exclusively(id, async () => {
      const dir = await storyDir(id);
      if ((await load(dir)).sceneKey !== current.sceneKey) throw new RequestError("Adegan sudah berganti.", 409, "stale");
      const saved: SavedDesign = { sceneKey: current.sceneKey, design, agent, model, session };
      await atomicWrite(join(dir, "scene_design.json"), JSON.stringify(saved, null, 2));
    });
    return { sceneKey: current.sceneKey, design };
  } finally {
    designBusy.delete(id);
  }
}

function required(value: unknown, limit: number, label: string) {
  if (typeof value !== "string" || !value.trim() || value.length > limit) {
    throw new RequestError(
      `${label} wajib diisi (maks. ${limit} karakter).`,
      400,
      "invalid_field",
      label === "Judul" ? "title" : label === "Premis cerita" ? "premise" : undefined
    );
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
  if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503, "agent_missing");
  const answers = required(input.answers, 8000, "Jawaban langkah sebelumnya");
  const model = modelFrom(agent, input.model);
  const question = recommendationQuestions[step as keyof typeof recommendationQuestions];
  const prompt =
    language === "en"
      ? `Give one short, ready-to-use suggestion for an interactive story. Use English unless the preceding answers specify a different language. Keep established details and treat choices delegated to the agent as open. Reply directly without tools or file access. Return only JSON {"suggestion":"..."} with a value of at most 450 characters, or 100 for a title.

Question: ${translate(language, question)}
Previous answers: ${answers}`
      : `Beri satu rekomendasi singkat siap pakai untuk cerita interaktif. Ikuti bahasa dan detail yang sudah ditetapkan di jawaban sebelumnya. Bagian yang diserahkan ke agent masih terbuka, jadi jangan anggap detailnya sudah ditetapkan. Jawab langsung tanpa tool atau membaca dan mengubah file. Keluarkan hanya JSON {"suggestion":"..."} dengan nilai maksimal 450 karakter, atau 100 untuk judul.

Pertanyaan: ${question}
Jawaban langkah sebelumnya: ${answers}`;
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

export { required, runAgent, recommend, designScene };
