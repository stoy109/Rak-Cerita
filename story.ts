import { briefOptions } from "./public/story-brief.js";

export const beatTypes = ["narration", "dialogue", "thought", "system", "shout", "entrance", "spacer", "bleed", "message"] as const;
const sceneThemes = ["dawn", "day", "dusk", "night"] as const;
type SceneTheme = typeof sceneThemes[number];
export type Beat = { type: typeof beatTypes[number]; text?: string; size?: "short" | "medium" | "tall"; character?: string; theme?: SceneTheme; direction?: "in" | "out" };
export type Scene = { title: string; location: string; beats: Beat[]; choices: string[]; theme?: SceneTheme; prose?: true };
export type Clock = { name: string; value: number; max: number };
type BriefOptions = { [Key in keyof typeof briefOptions]: typeof briefOptions[Key][number] };
export type Brief = BriefOptions & { protagonistNote?: string };

export const defaultBrief: Brief = {
  tone: "seimbang", protagonist: "ai", difficulty: "normal", rating: "pg13"
};

export function parseBrief(input: unknown): Brief {
  if (input !== undefined && (input === null || typeof input !== "object" || Array.isArray(input))) {
    throw new Error("Brief cerita harus berupa objek.");
  }
  const fields = (input ?? {}) as Record<string, unknown>;
  function option<Key extends keyof BriefOptions>(key: Key): BriefOptions[Key] {
    const value = typeof fields[key] === "string" ? fields[key].trim() : fields[key];
    if (value === undefined || value === "") return defaultBrief[key];
    if (!(briefOptions[key] as readonly unknown[]).includes(value)) {
      throw new Error(`Nilai ${key} tidak valid. Pilih ${briefOptions[key].join(", ")}.`);
    }
    return value as BriefOptions[Key];
  }
  const brief: Brief = {
    tone: option("tone"), protagonist: option("protagonist"),
    difficulty: option("difficulty"), rating: option("rating")
  };
  const note = fields.protagonistNote;
  if (note !== undefined) {
    if (typeof note !== "string" || note.length > 500) {
      throw new Error("Catatan protagonis harus berupa teks, maks. 500 karakter.");
    }
    if (note.trim()) brief.protagonistNote = note.trim();
  }
  return brief;
}

export function storySettings({ tone, protagonist, difficulty, rating }: Brief): NonNullable<State["settings"]> {
  return { tone, protagonist, difficulty, rating, language: "id" };
}

export const bibleHeadings = [
  "Pengaturan", "Aturan Dunia & Harga Kekuatan", "Faksi", "Tokoh Kunci",
  "Protagonis & Konflik Inti", "Rahasia & Petunjuk", "Skema State", "Aturan Main"
] as const;

export const sceneWordTarget = [200, 400] as const;
const openingWordRange = [120, 520] as const;

export type State = {
  turn: number; lastBeat: string; threads: string[]; stats: string[];
  inventory: string[]; relationships: string[]; flags: string[];
  clocks: Clock[]; characters: string[];
  settings?: BriefOptions & { language: "id" };
};
export type Draft = { scene: Scene; state: Omit<State, "turn">; bible?: string; confirmation?: string; ooc?: string };

const passageKinds = {
  prose: "narration", speech: "dialogue", thought: "thought", announcement: "system", message: "message"
} as const;

export function narrativeText(text: string) {
  return text.replace(/\[\[(?:blood|whisper)\|([^\]\n]+)\]\]/gu, "$1");
}

export const writerRules = `
Jadilah GM fiksi interaktif. Untuk Story Forge, pakai bahasa Indonesia santai. Cerita lama mengikuti bahasa dan aturan dalam world bible masing-masing.
Loop giliran: tulis adegan ${sceneWordTarget.join("–")} kata. Tawarkan 2–4 opsi konkret dengan tradeoff dan konsekuensi berbeda. UI menomori opsi dan menerima teks bebas, jadi jangan masukkan nomor ke string pilihan. Hormati teks bebas dengan yes-and atau yes-with-cost. Kalau gagal, pakai fail forward: beri konsekuensi yang mengubah situasi dan tetap membuka jalan. Update state dan clocks, gerakkan faksi serta NPC di luar layar, lalu berhenti di titik keputusan. Atur laju clock supaya ancaman utama belum penuh sebelum sekitar giliran 8.
Ikuti settings.tone: komedi, seimbang (dengan misteri), atau gelap. Ikuti settings.difficulty: santai memberi ruang pulih, normal membuat kegagalan ada harganya, hardcore memungkinkan mati atau dipecat setelah risiko jelas dan pemain mengonfirmasi. Ikuti settings.rating: semua-umur tanpa seks, gore, atau bahasa kasar; pg13 boleh konflik dan tema remaja tanpa seks eksplisit atau gore; dewasa boleh tema berat dalam batas konten yang ditentukan pemain.
Kanon tetap berlaku. Sebut koreksi secara terbuka. Jangan tentukan perasaan atau niat pemain. Hindari klise bagian 10: a testament to, tapestry, symphony of, delve, embark on a journey, landscape/realm metaforis, little did they know, a shiver ran down their spine, eyes widened, breath they didn't know they were holding, air thick with tension, barely above a whisper, jaw clenched, eyes darkened, mischievous glint, smirk, ozone generik, ministrations, the weight of it settled, padanan klisenya, dan nama fantasi stok seperti Elara, Lyra, Kael, Seraphina, Thorne, Silas, Blackwood. Maksimal satu em dash per paragraf.
Untuk mode "new", ikuti premis dan brief. Protagonis bisa diri-sendiri (pemain memerankan dirinya), bikin-sendiri (pakai nama/peran dari protagonistNote jika ada), atau ai (tentukan sendiri). Siapkan dunia dan harga kekuatan dulu, lalu protagonis dan konflik, lalu state awal. Tulis pembuka langsung di tengah aksi yang lahir dari konflik. Paragraf pertama harus berada di kejadian sekarang, tanpa paparan lore atau kilas balik.
Gunakan kind prose untuk narasi, speech untuk dialog, thought untuk pikiran yang sesuai kanon, announcement untuk pengumuman, dan message hanya untuk pesan yang sungguh dikirim atau diterima lewat HP. Pada message, direction in atau out menunjukkan arah dari sudut protagonis. Tulis isi pesannya persis seperti yang muncul di dalam cerita. Isi character hanya kalau bagian itu memperkenalkan tokoh dengan nama yang tercatat di state.characters.
Balas satu objek JSON, tanpa pagar Markdown. Format ini hanya untuk mengirim naskah dan catatan GM.
{
  "scene": {
    "title":"judul adegan", "location":"lokasi adegan",
    "passages":[{"kind":"prose","text":"paragraf prosa"},{"kind":"speech","text":"ucapan"}],
    "choices":["aksi konkret", "aksi alternatif"]
  },
  "state": {
    "lastBeat":"rekap hasil dan posisi saat ini, 1–2 kalimat",
    "threads":["urusan yang masih terbuka"],
    "stats":[], "inventory":[], "relationships":[], "flags":[],
    "clocks":[{"name":"tekanan","value":0,"max":4}],
    "characters":["nama tokoh yang relevan"]
  }
}
Tulis 2–4 kemungkinan aksi. Akhiri adegan pada momen yang perlu ditanggapi.
Khusus mode "new", tambahkan "bible" dalam Markdown dengan H1 judul cerita dan delapan heading ini persis dan berurutan:
${bibleHeadings.map(heading => "## " + heading).join("\n")}
Pengaturan memuat pilihan brief. Aturan Dunia & Harga Kekuatan menjelaskan batas dan ongkosnya. Pakai 3–4 butir daftar tingkat atas untuk Faksi, satu per faksi dengan tujuan, metode, tekanan, dan gerak off-screen. Tokoh Kunci memberi tiap NPC want, fear, secret, dan tell. Protagonis & Konflik Inti memuat latar, tepat satu kelebihan, tepat satu kelemahan, dan taruhan konkret.
Pada Rahasia & Petunjuk pakai 6–10 butir daftar tingkat atas. Di bawah setiap butir, buat daftar bersarang berisi minimal tiga petunjuk yang independen. Mulai butir tingkat atas dari kolom pertama dan indentasi tiap petunjuk minimal tiga spasi.
Skema State mencakup stats, inventory, relasi, flags, dan clocks. Isi state awal dengan minimal satu stat, satu relasi per NPC kunci di state.characters (format "Nama NPC: sikap"), serta clock per faksi atau ancaman (minimal dua, belum penuh). Server mengisi state.settings.
Aturan Main merangkum loop, ban klise, kanon, rekap (kejadian terakhir, urusan terbuka, state, sekarang), serta perintah status, recap dan ooc:.
Untuk mode "ooc", jawab pertanyaan di luar cerita dengan {"ooc":"catatan singkat"} saja. Ikuti rating cerita dan simpan rahasia GM yang belum terungkap. Jangan lanjutkan adegan.
Jika pemain mencoba aksi berbahaya permanen dan belum mengonfirmasi, balas {"confirmation":"peringatan diegetik yang spesifik"}. Jika sudah dikonfirmasi, tulis konsekuensinya.
`;

function validText(value: unknown, limit: number): value is string {
  return typeof value === "string" && value.trim().length > 0 && value.length <= limit;
}

function textList(value: unknown, max: number, limit: number): value is string[] {
  return Array.isArray(value) && value.length <= max && value.every(item => validText(item, limit));
}

function validTheme(theme: unknown) {
  return theme === undefined || sceneThemes.includes(theme as SceneTheme);
}

export function parseDraft(raw: string): Draft {
  const clean = raw.trim().replace(/^```(?:json)?\s*([\s\S]*?)\s*```$/i, "$1");
  const draft = JSON.parse(clean);
  if (validText(draft?.confirmation, 600)) return { confirmation: draft.confirmation } as Draft;
  if (validText(draft?.ooc, 2000)) return { ooc: draft.ooc } as Draft;
  if (!textList(draft?.scene?.choices, 4, 280) || draft.scene.choices.length < 2) {
    throw new Error("Adegan harus punya 2–4 pilihan yang valid.");
  }
  const { scene, state } = draft ?? {};
  const passages = scene?.passages;
  const legacy = passages === undefined;
  const entries = legacy ? scene?.beats : passages;
  if (!validText(scene?.title, 120) || !validText(scene.location, 120) ||
      !Array.isArray(entries) || !entries.length || entries.length > 48 ||
      !entries.every(entry => entry && (legacy
        ? beatTypes.includes(entry.type) && validTheme(entry.theme) &&
          (entry.type === "spacer" || validText(entry.text, 4000)) &&
          (entry.type !== "message" || ["in", "out"].includes(entry.direction))
        : Object.hasOwn(passageKinds, entry.kind) && validText(entry.text, 4000) &&
          (entry.kind !== "message" || ["in", "out"].includes(entry.direction))) &&
        (entry.character === undefined || validText(entry.character, 100))) ||
      !validText(state?.lastBeat, 1000) || !textList(state.threads, 4, 300) ||
      !textList(state.stats, 24, 200) || !textList(state.inventory, 24, 200) ||
      !textList(state.relationships, 24, 200) || !textList(state.flags, 32, 200) ||
      !textList(state.characters, 40, 100) || !Array.isArray(state.clocks) || state.clocks.length > 12 ||
      !state.clocks.every((clock: Clock) => clock && validText(clock.name, 100) &&
        Number.isInteger(clock.value) && Number.isInteger(clock.max) &&
        clock.max >= 1 && clock.max <= 24 && clock.value >= 0 && clock.value <= clock.max)) {
    throw new Error("Format adegan atau state dari agent tidak valid.");
  }
  const beats: Beat[] = entries.flatMap(entry => {
    if (legacy && entry.type === "spacer") return [];
    const type: Beat["type"] = legacy
      ? entry.type === "bleed" ? "narration" : entry.type
      : passageKinds[entry.kind as keyof typeof passageKinds];
    const beat: Beat = { type, text: narrativeText(entry.text) };
    if (entry.character !== undefined) beat.character = entry.character;
    if (beat.type === "message") beat.direction = entry.direction;
    return [beat];
  });
  if (!beats.length || beats.some(beat => !beat.text?.trim())) throw new Error("Naskah adegan kosong.");
  return { ...draft, scene: { title: scene.title, location: scene.location, choices: scene.choices, beats, prose: true } };
}


export function validateOpening(draft: Draft, brief: Brief) {
  if (draft.confirmation || draft.ooc) throw new Error("Agent belum menghasilkan pembuka cerita.");
  if (!validText(draft.bible, 25_000)) throw new Error("World bible kosong atau lebih dari 25.000 karakter.");
  const sections = new Map<string, string[]>();
  let section: string[] | undefined;
  for (const line of draft.bible.split(/\r?\n/)) {
    if (line.startsWith("## ")) {
      section = [];
      sections.set(line.slice(3).trimEnd(), section);
    } else {
      section?.push(line);
    }
  }
  for (const heading of bibleHeadings) {
    if (!sections.has(heading)) throw new Error(`World bible belum punya heading ## ${heading}.`);
  }

  const topItem = /^(?:[-*+]|\d+[.)])[ \t]+\S/;
  const nestedItem = /^(?: {2,}|\t)(?:[-*+]|\d+[.)])[ \t]+\S/;
  const factions = sections.get("Faksi")!.filter(line => topItem.test(line)).length;
  if (factions < 3 || factions > 4) throw new Error(`World bible berisi ${factions} faksi. Harus ada 3–4.`);
  const clues: number[] = [];
  for (const line of sections.get("Rahasia & Petunjuk")!) {
    if (topItem.test(line)) clues.push(0);
    else if (clues.length && nestedItem.test(line)) clues[clues.length - 1]++;
  }
  if (clues.length < 6 || clues.length > 10) {
    throw new Error(`World bible berisi ${clues.length} rahasia. Harus ada 6–10.`);
  }
  for (const [index, count] of clues.entries()) {
    if (count < 3) throw new Error(`Rahasia #${index + 1} hanya punya ${count} petunjuk.`);
  }

  const { state, scene } = draft;
  if (!state.stats.length) throw new Error("State awal perlu minimal satu stat.");
  for (const character of state.characters) {
    const name = character.trim().toLowerCase();
    if (!state.relationships.some(item => {
      const relation = item.trim().toLowerCase();
      return relation.startsWith(name + ":") || relation.startsWith(name + " ");
    })) throw new Error(`State awal belum punya relasi untuk ${character}.`);
  }
  if (state.clocks.length < 2) throw new Error("State awal perlu minimal dua clock.");
  for (const clock of state.clocks) {
    if (clock.value >= clock.max) throw new Error(`Clock awal ${clock.name} sudah penuh.`);
  }
  const settings = storySettings(brief);
  if (Object.entries(settings).some(([key, value]) => state.settings?.[key as keyof typeof settings] !== value)) {
    throw new Error("Settings pembuka tidak cocok dengan brief.");
  }
  const words = scene.beats.flatMap(beat => beat.text?.match(/\S+/gu) ?? [])
    .filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  const [minWords, maxWords] = openingWordRange;
  if (words < minWords || words > maxWords) {
    throw new Error(`Pembuka punya ${words} kata. Panjangnya harus ${minWords}–${maxWords} kata.`);
  }
  if (scene.choices.length < 2 || scene.choices.length > 4) throw new Error("Pembuka harus punya 2–4 pilihan.");
}

export function buildRecap(state: State, scene: Scene) {
  const compact = [
    ["Stat", state.stats], ["Inventaris", state.inventory], ["Relasi", state.relationships],
    ["Tekanan", state.clocks.map(clock => `${clock.name} ${clock.value}/${clock.max}`)], ["Penanda", state.flags]
  ] as const;
  return {
    lastBeat: state.lastBeat,
    threads: state.threads.slice(0, 4),
    state: compact.map(([label, items]) => label + ": " + (items.join(", ") || "—")).join(" · "),
    now: `${scene.title} · ${scene.location}. Mau ngapain?`
  };
}
