export { characterLimits } from "./public/story-brief.js";
import { characterLimits, normalizePacing, briefOptions, briefTextMaxLength } from "./public/story-brief.js";
import { translate } from "./public/i18n.js";

export const beatTypes = ["narration", "dialogue", "thought", "system", "shout", "entrance", "spacer", "bleed", "message"] as const;
const sceneThemes = ["dawn", "day", "dusk", "night"] as const;
type SceneTheme = typeof sceneThemes[number];
export type Beat = { type: typeof beatTypes[number]; text?: string; size?: "short" | "medium" | "tall"; character?: string; theme?: SceneTheme; direction?: "in" | "out" };
export type Scene = { title: string; location: string; beats: Beat[]; choices: string[]; theme?: SceneTheme; prose?: true };
export type Clock = { name: string; value: number; max: number };
type BriefTextKey = "genre" | "tone";
type BriefOptions = { [Key in Exclude<keyof typeof briefOptions, BriefTextKey>]: typeof briefOptions[Key][number] };
export type Pacing = BriefOptions["pacing"];
export type CharacterSheet = Partial<Record<keyof typeof characterLimits,string>>;
export type StorySettings = Omit<BriefOptions,"pacing"> & {
  genre?: string; tone: string; language: Language; pacing?: Pacing; character?: CharacterSheet;
};
export type Brief = Omit<StorySettings,"language"> & { genre: string; pacing: Pacing };
export type Language = "id" | "en";

export const defaultBrief: Brief = {
  pacing: "seimbang", genre: "auto", tone: "seimbang", protagonist: "ai", difficulty: "normal", rating: "pg13"
};

export class BriefFieldError extends Error {
  constructor(message: string, readonly field: string) { super(message); }
}

export function parseBrief(input: unknown): Brief {
  if (input !== undefined && (input === null || typeof input !== "object" || Array.isArray(input))) {
    throw new BriefFieldError("Brief cerita harus berupa objek.", "protagonist");
  }
  const fields = (input ?? {}) as Record<string, unknown>;
  function textOption(key: BriefTextKey, label: string): string {
    const value = fields[key];
    if (value === undefined) return defaultBrief[key];
    if (typeof value !== "string" || value.length > briefTextMaxLength || /[\r\n\u2028\u2029]/u.test(value)) {
      throw new BriefFieldError(`${label} harus berupa teks satu baris, maks. ${briefTextMaxLength} karakter.`, key);
    }
    return value.trim() || defaultBrief[key];
  }
  function option<Key extends keyof BriefOptions>(key: Key): BriefOptions[Key] {
    const value = typeof fields[key] === "string" ? fields[key].trim() : fields[key];
    if (value === undefined || value === "") return defaultBrief[key];
    if (!(briefOptions[key] as readonly unknown[]).includes(value)) {
      throw new BriefFieldError(`Nilai ${key} tidak valid. Pilih ${briefOptions[key].join(", ")}.`, key);
    }
    return value as BriefOptions[Key];
  }
  const pacing = fields.pacing === undefined || fields.pacing === "" ? "seimbang" : normalizePacing(fields.pacing);
  if (!pacing) throw new BriefFieldError("Tempo tidak dikenal. Pilih seimbang, slow-burn, atau sat-set.", "pacing");
  const brief: Brief = {
    pacing,
    genre: textOption("genre", "Genre"), tone: textOption("tone", "Suasana"), protagonist: option("protagonist"),
    difficulty: option("difficulty"), rating: option("rating")
  };
  if (brief.protagonist === "bikin-sendiri") {
    const input = fields.character;
    if (input !== undefined && (!input || typeof input !== "object" || Array.isArray(input))) {
      throw new BriefFieldError("Karakter harus berupa objek.", "protagonist");
    }
    const fieldsByName = (input ?? {}) as Record<string,unknown>;
    const sheet: CharacterSheet = {};
    const labels = {name:"Nama karakter",role:"Peran karakter",trait:"Ciri khas karakter",flaw:"Kelemahan karakter",vibe:"Catatan karakter"};
    for (const key of Object.keys(characterLimits) as (keyof CharacterSheet)[]) {
      const raw = fieldsByName[key] === undefined && key === "vibe" ? fields.protagonistNote : fieldsByName[key];
      if (raw === undefined) continue;
      const value = typeof raw === "string" ? raw.trim().replace(/[\r\n\u2028\u2029]+/gu, " ") : null;
      if (value === null || value.length > characterLimits[key]) {
        throw new BriefFieldError(`${labels[key]} harus berupa teks satu baris, maks. ${characterLimits[key]} karakter.`, "character."+key);
      }
      if (value) sheet[key] = value;
    }
    if (Object.keys(sheet).length) brief.character = sheet;
  }
  return brief;
}

export function storySettings({ genre, tone, protagonist, difficulty, rating, pacing, character }: Brief, language: Language = "id"): StorySettings {
  return { genre, tone, protagonist, difficulty, rating, language, pacing, ...(character ? {character} : {}) };
}

export const bibleHeadings = [
  "Pengaturan", "Aturan Dunia & Harga Kekuatan", "Faksi", "Tokoh Kunci",
  "Protagonis & Konflik Inti", "Rahasia & Petunjuk", "Skema State", "Aturan Main"
] as const;
export const englishBibleHeadings = [
  "Settings", "World Rules & Cost of Power", "Factions", "Key Characters",
  "Protagonist & Core Conflict", "Secrets & Clues", "State Schema", "Rules of Play"
] as const;

export const pacingProfiles = {
  "slow-burn": { openingWords: [200, 520], sceneWords: [300, 450], choices: [2, 3],
                 maxTickPerClock: 1, maxTicksPerTurn: 1, noFillBeforeTurn: 12, complicationEvery: 3, twistTurn: [10, 12] },
  seimbang:    { openingWords: [150, 450], sceneWords: [200, 400], choices: [2, 4],
                 maxTickPerClock: 1, maxTicksPerTurn: 2, noFillBeforeTurn: 8,  complicationEvery: 2, twistTurn: [6, 8] },
  "sat-set":   { openingWords: [100, 340], sceneWords: [150, 300], choices: [3, 4],
                 maxTickPerClock: 2, maxTicksPerTurn: 4, noFillBeforeTurn: 4,  complicationEvery: 1, twistTurn: [4, 5] }
} as const;

export function normalizeClocks(prev: Clock[], next: Clock[], turn: number, pacing: Pacing) {
  const p = pacingProfiles[pacing];
  const notes: string[] = [];
  let budget: number = p.maxTicksPerTurn;
  const out = next.map(c => {
    const before = prev.find(x => x.name.toLowerCase() === c.name.toLowerCase());
    let value = c.value;
    if (before) {
      const up = Math.min(Math.max(0, value - before.value), p.maxTickPerClock, budget);
      if (value > before.value) { budget -= up; value = before.value + up; }
      if (before.value < before.max && value >= c.max && turn < p.noFillBeforeTurn) value = c.max - 1;
    } else value = Math.min(value, turn === 0 ? c.max - 1 : 1);   // brand-new clock starts low
    if (value !== c.value) notes.push(c.name + " " + c.value + "→" + value);
    return { ...c, value };
  });
  return { clocks: out, notes };
}

const paceInstructions = {
  en: {"slow-burn": "Pacing: slow burn. Open on a quiet but uneasy moment; ground the protagonist in a place, routine, and one relationship, and plant exactly one off-note. No open confrontation before turn 4. Favour texture, small choices, and NPC wants/fears/tells; reveal at most one clue every two turns; big relationship shifts need at least three meaningful interactions.", "seimbang": "Pacing: balanced. Open on a normal moment that breaks within the first scene. Every turn advances a relationship, a clue, or a threat; a complication about every two turns.", "sat-set": "Pacing: fast. Open in media res: the conflict is already hitting by the second sentence. Every turn ends on a decision with a visible cost; add a new complication or reveal every turn; show lore only through action and dialogue; skip filler with a one-line time jump."},
  id: {
    "slow-burn": "Mulai tenang tapi mengusik. Kenalkan tempat, rutinitas, satu relasi dan satu kejanggalan. Hindari konfrontasi terbuka sebelum giliran 4. Utamakan detail, pilihan kecil dan motif NPC. Maksimal satu petunjuk tiap dua giliran. Perubahan relasi besar perlu tiga interaksi bermakna. Beri satu opsi relasional atau berisiko rendah.",
    seimbang: "Mulai dari keseharian yang terusik di adegan pertama. Majukan satu relasi, petunjuk atau ancaman tiap giliran.",
    "sat-set": "Konflik sudah terasa di kalimat kedua. Akhiri tiap giliran dengan keputusan berbiaya nyata dan risiko berbeda. Ungkap lore lewat aksi atau dialog. Lewati jeda dengan satu kalimat."
  }
};

export function pacingDirective(language: Language, pace: Pacing = "seimbang") {
  const p = pacingProfiles[pace];
  const targets = [p.openingWords,p.sceneWords,p.choices,p.twistTurn].map(range => range.join("–"));
  return [pace + " — " + paceInstructions[language][pace],
    (language === "en" ? "Opening words / scene words / choices / twist turn " : "Kata pembuka / kata adegan / pilihan / giliran twist ") + targets.join(" / "),
    (language === "en" ? "Turns per complication / ticks per clock / total ticks / earliest full turn " : "Jarak komplikasi / kenaikan per clock / total / giliran boleh penuh ") +
      [p.complicationEvery,p.maxTickPerClock,p.maxTicksPerTurn,p.noFillBeforeTurn].join(" / ")].join("\n");
}

export function pacingRules(language: Language) {
  return briefOptions.pacing.map(key => pacingDirective(language,key)).join("\n");
}


export type State = {
  turn: number; lastBeat: string; threads: string[]; stats: string[];
  inventory: string[]; relationships: string[]; flags: string[];
  clocks: Clock[]; characters: string[];
  settings?: StorySettings;
};
export type Draft = { scene: Scene; state: Omit<State, "turn">; bible?: string; confirmation?: string; ooc?: string };

const passageKinds = {
  prose: "narration", speech: "dialogue", thought: "thought", announcement: "system", message: "message"
} as const;

export function narrativeText(text: string) {
  return text.replace(/\[\[(?:blood|whisper)\|([^\]\n]+)\]\]/gu, "$1");
}

export const proseGuidance = {
  id: `Gaya prosa. Tujuannya supaya pemain paham dalam sekali baca.
Pilih kata sehari-hari dan kata kerja yang langsung menunjukkan gerak atau kejadian. Pakai detail yang bisa dilihat atau didengar pemain. Kalau beberapa detail teknis cuma menjelaskan satu akibat, sebut akibatnya dengan kata yang biasa dipakai. Misalnya, “Bowo memutar kunci. Kedengaran bunyi klik, tapi pintunya masih bisa dibuka.” Sebut nama bagian mekanismenya kalau pemain perlu mengenalinya untuk bertindak.
Pakai sebutan yang sama untuk benda, tempat, atau konsep yang sama. Kalau sebelumnya disebut “tiket biru”, sebut lagi “tiket biru” ketika perlu. Istilah baru yang penting untuk cerita dikenalkan lewat satu detail konkret saat pertama muncul.
Ulangi nama tokoh begitu pelaku atau pembicara berganti dan “dia” bisa membingungkan. Sebut bendanya kalau “itu”, “-nya”, atau “yang tadi” bisa merujuk ke beberapa hal. Letakkan petunjuk itu di dekat tindakan atau dialog yang membutuhkannya.
Contoh diksi dari luar cerita: “Rani menyerahkan tiket biru ke Bowo. Bowo melipat tiket itu dan menyelipkannya ke saku.” Ikuti bahasa, sapaan, dan suara tokoh dalam cerita ini. Sebelum mengirim, baca ulang dan ganti kata atau rujukan yang bikin pemain harus melihat ke paragraf sebelumnya.
Tulis bahasa Indonesia yang terdengar alami, seperti orang bercerita, bukan terjemahan. Hindari kalimat pasif berlebihan ('telah dilakukan'), kata serapan yang kaku, dan metafora aneh yang tidak menambah makna. Pilih kata yang biasa dipakai orang Indonesia untuk situasi itu. Kalau ragu antara dua kata, pilih yang lebih sederhana dan konkret.`,
  en: `Prose style. Aim for a scene the player can follow on the first read.
Choose familiar words and verbs that show what actually happens. Ground events in something the player can see or hear. If several technical details describe one outcome, state the outcome in everyday words. For example, “Bowo turned the key. It clicked, but the door still opened.” Name the parts of a mechanism when the player needs to recognize them to act.
Keep the same name for the same object, place, or idea. If it was called the “blue ticket,” use “blue ticket” again when needed. Introduce any unfamiliar term the story needs with a concrete detail the first time it appears.
Repeat a character’s name when the actor or speaker changes and a pronoun could point to either person. Name the object when “it,” “that,” or “the one from earlier” could mean several things. Put the cue next to the action or dialogue that needs it.
Style example from outside the story: “Rani handed the blue ticket to Bowo. Bowo folded the ticket and slipped it into his pocket.” Follow this story’s language, register, and character voices. Before sending, reread and replace any word or reference that would make the player look back a paragraph to understand it.
Write natural, plain English, not stiff or over-written prose. Avoid purple prose and stacked adjectives. Avoid AI-stock phrasing: 'a shiver ran down their spine', 'smirked', 'eyes widened', 'let out a breath they didn't know they were holding', 'the air was thick with tension', 'a testament to', 'tapestry', 'delve'. Prefer short concrete sentences and verbs that show action. If torn between two words, choose the simpler, more concrete one.`
} satisfies Record<Language, string>;

export const openingGuidance = {
  id: `Khusus pembuka. Premis dan prolog pemain jadi acuan untuk world bible, konflik utama, dan adegan pertama. Kalau pemain sudah menulis prolog, ikuti tempat, tokoh, urutan kejadian penting, dan titik tegang yang sudah ditulis. Sajikan kejadian itu sebagai adegan yang sedang berlangsung, lalu berhenti di pilihan pertama yang wajar.
Tambahkan detail yang memperjelas situasi atau karakter. Perangkat, organisasi, aturan dunia, atau insiden baru hanya boleh jadi penggerak pembuka kalau punya dasar di premis. Untuk cerita realistis, heading "Aturan Dunia & Harga Kekuatan" bisa berisi aturan sosial atau institusi dan konsekuensi melanggarnya. Tone dari brief mengatur cara menyampaikan adegan, misalnya lewat dialog atau reaksi tokoh.`,
  en: `For the opening only. The player's premise and prologue govern the world bible, central conflict, and first scene. When the player supplies a prologue, keep its setting, characters, sequence of key events, and source of tension. Put those events on the page as they happen and stop at the first natural decision.
Add details that clarify the situation or characters. A new device, organization, world rule, or incident may drive the opening only if the premise supports it. In a realistic story, the "World Rules & Cost of Power" section can cover social or institutional rules and the consequences of breaking them. Use the brief's tone to shape how the scene is told, for example through dialogue or reactions.`
} satisfies Record<Language, string>;

export const writerRules = `
Aturan kewarasan konflik. Setiap komplikasi baru, motif NPC, atau twist harus tumbuh dari salah satu ini: faksi dan gerakannya, want/fear/secret NPC, urusan terbuka di state.threads, petunjuk yang sudah muncul, aksi pemain, atau Kontrak Genre. Sebelum mengirim, cek tiap unsur baru: 'Apakah ini masuk akal di genre dan dunia ini, dan apakah ada sebabnya di cerita?' Kalau tidak, ganti dengan komplikasi yang punya sebab. Jangan menambah benda, tokoh, kejadian, atau lelucon acak/absurd yang tidak berhubungan dengan konflik, kecuali tone atau premis pemain memang meminta humor absurd. Benda dan kejadian harus punya fungsi di cerita. Jangan mengubah genre di tengah jalan.
Dalam mode new di bawah ## Pengaturan tulis ### Kontrak Genre dengan lima butir (- Label: isi) berurutan: Konflik inti, Komplikasi sah, Dilarang, Ritme, Diksi. Ringkas profil dan premis. Susun sendiri untuk genre auto, campuran atau custom.
${pacingRules("id")}
Kalau brief.character ada: pakai nama persis; ‘Protagonis & Konflik Inti’ HARUS dibuka dengan nama itu dan memetakan peran→latar, trait→kelebihan (tepat satu), flaw→kelemahan (tepat satu, jangan dibocorkan di pembuka), vibe→suara/penampilan. Jangan menambah kemampuan besar di luar yang ditulis pemain. Kolom kosong boleh kamu isi. Pembuka menampilkan trait lewat tindakan dan hanya mengisyaratkan flaw. Jangan menulis perasaan atau keputusan pemain.
Untuk NPC baru, tulis relasi "Nama NPC: sikap". Dalam ooc: jelaskan tempo dan clock tanpa membocorkan rahasia.
threads maks 4 · stats/inventory/relationships maks 24 · characters maks 40 · flags maks 40 · choices 2–4 (maks 280 karakter per pilihan) · passages maks 48 (maks 4000 karakter per bagian) · clocks maks 12.
Gabungkan atau hapus flag yang sudah tidak relevan. Kalau clock penuh, tulis akibatnya di adegan yang sama lalu hapus atau ganti clock itu; jangan biarkan penuh lebih dari satu giliran. Jangan pakai clock hubungan untuk menandai 'sudah jadian'; pakai flag.
Jadilah GM fiksi interaktif. Untuk cerita baru, pakai bahasa Indonesia santai. Untuk cerita lama, ikuti bahasa di state.settings.language (id = Indonesia, en = Inggris) dan aturan world bible. Kalau bahasa belum tercatat, ikuti bahasa cerita yang sudah berjalan.
Loop giliran: ikuti pacing_directive dan utamakan aksi bebas pemain. Tawarkan 2–4 opsi konkret dengan tradeoff dan konsekuensi berbeda. UI menomori opsi dan menerima teks bebas, jadi jangan masukkan nomor ke string pilihan. Hormati teks bebas dengan yes-and atau yes-with-cost. Kalau gagal, pakai fail forward: beri konsekuensi yang mengubah situasi dan tetap membuka jalan. Update state dan clocks, gerakkan faksi serta NPC di luar layar, lalu berhenti di titik keputusan.
Ikuti settings.genre jika ada pilihan selain auto. Ikuti suasana yang tertulis di settings.tone, termasuk suasana buatan pemain. Untuk pilihan seimbang, sisipkan misteri. Ikuti settings.difficulty: santai memberi ruang pulih, normal membuat kegagalan ada harganya, hardcore memungkinkan mati atau dipecat setelah risiko jelas dan pemain mengonfirmasi. Ikuti settings.rating: semua-umur tanpa seks, gore, atau bahasa kasar; pg13 boleh konflik dan tema remaja tanpa seks eksplisit atau gore; dewasa boleh tema berat dalam batas konten yang ditentukan pemain.
Kanon tetap berlaku. Sebut koreksi secara terbuka. Jangan tentukan perasaan atau niat pemain. Hindari klise bagian 10: a testament to, tapestry, symphony of, delve, embark on a journey, landscape/realm metaforis, little did they know, a shiver ran down their spine, eyes widened, breath they didn't know they were holding, air thick with tension, barely above a whisper, jaw clenched, eyes darkened, mischievous glint, smirk, ozone generik, ministrations, the weight of it settled, padanan klisenya, dan nama fantasi stok seperti Elara, Lyra, Kael, Seraphina, Thorne, Silas, Blackwood. Maksimal satu em dash per paragraf.
Untuk mode "new", ikuti premis dan brief. Gunakan brief.genre untuk membentuk dunia, konflik, dan pembuka. Jika nilainya auto, ambil genre dari premis. Protagonis bisa diri-sendiri (pemain memerankan dirinya), bikin-sendiri (pakai nama/peran dari brief.character jika ada), atau ai (tentukan sendiri). Siapkan dunia dan harga kekuatan dulu, lalu protagonis dan konflik, lalu state awal. Ikuti tempo brief.pacing. Paragraf pertama harus berada di kejadian sekarang, tanpa paparan lore atau kilas balik.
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
Aturan Main merangkum loop, ban klise, kanon, rekap (kejadian terakhir, urusan terbuka, state, sekarang), serta perintah status, recap, ooc: dan pace:.
Untuk mode "ooc", jawab pertanyaan di luar cerita dengan {"ooc":"catatan singkat"} saja. Ikuti rating cerita dan simpan rahasia GM yang belum terungkap. Jangan lanjutkan adegan.
Jika pemain mencoba aksi berbahaya permanen dan belum mengonfirmasi, balas {"confirmation":"peringatan diegetik yang spesifik"}. Jika sudah dikonfirmasi, tulis konsekuensinya.
`;

export const englishWriterRules = `
Conflict sanity. Every new complication, NPC motive, or twist must grow out of one of these: the factions and their moves, an NPC's want/fear/secret, the open threads in state.threads, a clue already shown, the player's action, or the Genre Contract. Before sending, check every new element: 'Does this make sense in this genre and world, and does it have a cause in the story?' If not, replace it with a complication that has a cause. Do not add random or absurd objects, characters, events, or jokes unrelated to the conflict unless the player's tone or premise explicitly asks for absurd humour. Objects and events must serve the story. Do not change genre midway.
In mode new, under ## Settings write ### Genre Contract with five nonempty list items (- Label: detail) in this order: Core conflicts, Valid complications, Off-limits, Rhythm, Diction. Condense the profiles and premise. Compose your own contract for auto, mixed or custom genres.
${pacingRules("en")}
If brief.character is present: use the name exactly; the 'Protagonist & Core Conflict' section MUST start with that name and map role → background, trait → the ONE strength, flaw → the ONE weakness (do not reveal it in the opening), vibe → voice/appearance. Do not add major abilities the player did not write. Fill blank fields yourself. Show the trait through action and only hint at the flaw. Do not write the player's feelings or decisions.
For new NPCs use "NPC name: attitude" in relationships. In ooc: explain pacing and clocks without spoilers.
threads max 4 · stats/inventory/relationships max 24 · characters max 40 · flags max 40 · choices 2–4 (max 280 characters each) · passages max 48 (max 4000 characters each) · clocks max 12.
Merge or remove obsolete flags. When a clock fills, show its consequence in the same scene, then remove or replace it; never leave it full for more than one turn. Do not use a relationship clock to mark 'they are together'; use a flag.
You are the GM of an interactive story. Write new stories in English. For an existing story, follow its saved language (en = English, id = Indonesian) and the rules in its world bible. If the language is missing, follow the language of the established story.
Each turn, follow pacing_directive, prioritise player actions and offer 2–4 concrete actions with distinct tradeoffs and consequences. The UI adds numbering and accepts free text. Honor free actions with yes-and or yes-with-cost. On failure, change the situation and leave a way forward. Update the state and clocks, advance off-screen NPCs and factions, then stop at a decision.
Follow settings.genre when it has a selection other than auto. Follow the tone in settings.tone, including any tone written by the player. Use komedi for comedy, seimbang for a balanced tone with mystery, and gelap for a dark tone. Follow settings.difficulty: santai (room to recover), normal (failures carry a cost), or hardcore (death or dismissal requires a clear warning and confirmation). Follow settings.rating: semua-umur (all ages, no sex, gore, or profanity), pg13 (conflict and teen themes, no explicit sex or gore), or dewasa (heavier themes within player boundaries).
Honor canon and acknowledge corrections openly. Leave the player's feelings and intentions to the player. Avoid stock fantasy names such as Elara, Lyra, Kael, Seraphina, Thorne, Silas, and Blackwood. Follow the craft guide's prose bans and use at most one em dash per paragraph.
In mode "new", follow the premise and brief. Use brief.genre to shape the world, conflict, and opening. If it is auto, infer the genre from the premise. The protagonist can be diri-sendiri (the player plays themselves), bikin-sendiri (use the name or role in brief.character), or ai (create one). Establish the world and its costs, then the protagonist, conflict, and starting state. Follow brief.pacing. Put the first paragraph in the present scene and save lore and flashbacks for later.
Use kind prose for narration, speech for dialogue, thought for thoughts allowed by canon, announcement for announcements, and message for texts actually sent or received on a phone. For messages, use direction in or out from the protagonist's perspective and quote the exact message. Supply character only when introducing a named character who appears in state.characters.
Return one JSON object without Markdown fences:
{
  "scene": {
    "title":"scene title", "location":"location",
    "passages":[{"kind":"prose","text":"narration"},{"kind":"speech","text":"dialogue"}],
    "choices":["concrete action", "alternative action"]
  },
  "state": {
    "lastBeat":"one or two sentences on the outcome and current situation",
    "threads":["open thread"], "stats":[], "inventory":[], "relationships":[], "flags":[],
    "clocks":[{"name":"pressure","value":0,"max":4}],
    "characters":["relevant character name"]
  }
}
In mode "new", include a Markdown "bible" with an H1 story title and these eight H2 headings in order:
${englishBibleHeadings.map(heading => "## " + heading).join("\n")}
Settings lists the brief selections. World Rules & Cost of Power states limits and costs. Factions has 3–4 top-level list items, each with a goal, method, pressure, and off-screen move. Give key NPCs a want, fear, secret, and tell. Give the protagonist a background, exactly one strength, exactly one weakness, and concrete stakes.
Secrets & Clues has 6–10 top-level list items, each with at least three independent nested clues. Start top-level items in the first column and indent clues by at least three spaces.
State Schema covers stats, inventory, relationships, flags, and clocks. Start with at least one stat, a relationship for each key NPC in state.characters (formatted "NPC name: attitude"), and at least two clocks that are below their maximum. The server sets state.settings.
Rules of Play covers the turn loop, prose bans, canon, recap (last beat, open threads, state, now), and the status, recap, ooc: and pace: commands.
In mode "ooc", return only {"ooc":"brief note"} and answer in the player's question language. Follow the story rating and protect unrevealed secrets. Leave the scene in place.
If the player attempts an irreversible action before confirming, return {"confirmation":"specific in-world warning"}. Once confirmed, write the consequences.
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
  if (Array.isArray(state?.flags) && state.flags.length > 40) throw new Error("Maksimal 40 flag. Gabungkan atau hapus yang tidak relevan.");
  if (Array.isArray(state?.threads) && state.threads.length > 4) throw new Error("Maksimal 4 urusan terbuka.");
  const validFlags = textList(state?.flags, 40, 200);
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
      !textList(state.relationships, 24, 200) || !validFlags ||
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


export function validateOpening(draft: Draft, brief: Brief, language: Language = "id") {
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
  const headings = language === "en" ? englishBibleHeadings : bibleHeadings;
  for (const heading of headings) {
    if (!sections.has(heading)) throw new Error(`World bible belum punya heading ## ${heading}.`);
  }

  const contract = sections.get(headings[0])!.join("\n");
  const [heading,...labels] = language === "en"
    ? ["Genre Contract","Core conflicts","Valid complications","Off-limits","Rhythm","Diction"]
    : ["Kontrak Genre","Konflik inti","Komplikasi sah","Dilarang","Ritme","Diksi"];
  const body = contract.split(new RegExp("^### "+heading+"[ \\t]*$", "m"))[1]?.split(/^### /m)[0];
  if (!body || !labels.every(label => new RegExp("^[-*+] +"+label+":[ \\t]*\\S","mi").test(body))) {
    throw new Error("World bible belum punya ### Kontrak Genre.");
  }
  if (draft.bible.match(/^## /gm)?.length !== 8) throw new Error("World bible harus punya tepat delapan bagian.");
  const name = brief.character?.name;
  if (name && !sections.get(headings[4])!.join(" ").toLowerCase().includes(name.toLowerCase())) {
    throw new Error(`World bible belum memakai nama karakter custom ${name}.`);
  }
  const topItem = /^(?:[-*+]|\d+[.)])[ \t]+\S/;
  const nestedItem = /^(?: {2,}|\t)(?:[-*+]|\d+[.)])[ \t]+\S/;
  const factions = sections.get(headings[2])!.filter(line => topItem.test(line)).length;
  if (factions < 3 || factions > 4) throw new Error(`World bible berisi ${factions} faksi. Harus ada 3–4.`);
  const clues: number[] = [];
  for (const line of sections.get(headings[5])!) {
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
  const settings = storySettings(brief, language);
  if (JSON.stringify(settings.character) !== JSON.stringify(state.settings?.character) ||
      Object.entries(settings).some(([key, value]) => key !== "character" && state.settings?.[key as keyof StorySettings] !== value)) {
    throw new Error("Settings pembuka tidak cocok dengan brief.");
  }
  const words = scene.beats.flatMap(beat => beat.text?.match(/\S+/gu) ?? [])
    .filter(word => /[\p{L}\p{N}]/u.test(word)).length;
  const [minWords, maxWords] = pacingProfiles[brief.pacing].openingWords;
  if (words < minWords || words > maxWords) {
    throw new Error(`Pembuka punya ${words} kata. Panjangnya harus ${minWords}–${maxWords} kata.`);
  }
  const first = draft.scene.beats.find(beat => beat.text)?.text ?? "";
  if (first.trim().split(/\s+/).length > 110 && !/["'“”‘’]/.test(first)) {
    throw new Error("Paragraf pembuka terlalu panjang tanpa dialog.");
  }
  if (scene.choices.length < 2 || scene.choices.length > 4) throw new Error("Pembuka harus punya 2–4 pilihan.");
}

export { buildRecap } from "./public/story-recap.js";
