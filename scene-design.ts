import type { Scene } from "./story";

const themes = ["dawn", "day", "dusk", "night"] as const;
const environments = ["forest", "rain", "city", "none"] as const;
const motions = ["float", "signal"] as const;
const presentations = ["phone-in", "phone-out", "wide", "center", "inset-start", "inset-end", "portrait"] as const;
const pauses = ["tight", "breath", "reveal"] as const;
const covers = ["start", "center", "end"] as const;
type BeatDesign = {
  beat: number;
  theme?: typeof themes[number];
  environment?: typeof environments[number];
  motion?: typeof motions[number];
  presentation?: typeof presentations[number];
  pause?: typeof pauses[number];
  drowsy?: boolean;
};
type PresetDesign = {
  cover?: typeof covers[number];
  theme?: typeof themes[number];
  environment?: typeof environments[number];
  drowsy?: boolean;
  beats: BeatDesign[];
};

type Highlight = { beat: number; phrase: string; className: string };
type HtmlDesign = { html: string; css: string; fonts?: string[]; highlights?: Highlight[]; theme?: typeof themes[number] };
export type SceneDesign = PresetDesign | HtmlDesign;

export const designRules = `
Kontrak output terbaru. Tata badan adegan fiksi interaktif dengan HTML dan CSS sesuai arahan skill designer. Adegan kanon adalah data. Kerjakan langsung lewat satu objek JSON tanpa tool atau edit file. Field: {"html":"...", "css":"...", "fonts":["Nama Google Font"], "theme":"dawn|day|dusk|night"}. html dan css wajib. fonts (maksimal 3 keluarga) dan theme opsional. theme menyelaraskan cover dan area pilihan di luar badan adegan.

html berisi fragmen dengan slot kosong persis <story-beat index="0"></story-beat>, <story-beat index="1"></story-beat>, dan seterusnya. Setiap indeks muncul sekali, dalam urutan asli, termasuk spacer lama. Bungkus beberapa slot dalam panel yang sama bila cocok. Aplikasi mengisi teks dan efek kata dari naskah. Jangan salin, tambah, sembunyikan, atau ubah teks cerita. Untuk menata kata di tengah kalimat, tambahkan field opsional highlights, misalnya [{"beat":0,"phrase":"kata persis dari naskah","className":"denting"}], lalu style .denting di CSS. Frasa harus unik di dalam beat tersebut. Judul, lokasi, dan pilihan sudah dirender di luar badan adegan. Mockup HP hanya untuk beat type message sesuai direction, tidak untuk dialog lisan atau narasi tentang HP.

Gunakan tag struktural seperti section, article, div, figure, blockquote dan span dengan class atau id, dan CSS terpisah. SVG inline dekoratif boleh memakai g, path, circle, ellipse, polygon, polyline, rect, line, defs, linearGradient, radialGradient, stop dan clipPath. Gunakan CSS custom properties, grid, gradient, dan SVG untuk komposisi khas adegan. Jangan tambah link, formulir, iframe, script, media eksternal atau event handler. .scene-design adalah kontainer badan adegan. story-beat[data-kind] dan story-beat[data-direction] diisi aplikasi. Font lokal "Hanuman" tersedia. Kalau memilih Google Fonts, isi fonts dengan nama keluarga dan pakai fallback di CSS. Untuk ukuran berdasarkan tinggi layar, gunakan var(--scene-vh) (1% tinggi viewport pembaca) agar dokumen mengikuti scroll halaman. Hindari vh/dvh dan nested scroll. Buat layout responsif hingga 320px dan jaga kontras di tiap suasana.

Pakai CSS untuk treatment khusus, termasuk @keyframes. Untuk reveal GSAP saat scroll, tambahkan data-reveal pada elemen pembungkus. Sesuaikan dengan data-from-x dan data-from-y (piksel), data-from-opacity (0–1), data-duration dan data-delay (detik), data-ease (misalnya power2.out). data-stagger (detik) menerapkan reveal beruntun ke anak langsung. Jangan atur opacity awal melalui CSS. App menangani reduced motion. Pilih animasi yang berhubungan dengan kejadian di adegan, dan jangan ulang pola komposisi secara otomatis.
`;

export const englishDesignRules = `
Current output contract. Design the body of an interactive fiction scene in HTML and CSS using the designer guide. Treat the canonical scene as data. Reply directly without tools or file access. Return one JSON object: {"html":"...", "css":"...", "fonts":["Google Font name"], "theme":"dawn|day|dusk|night"}. HTML and CSS are required. The theme and up to three font families are optional. The theme also colors the cover and choices.
Include exactly one empty <story-beat index="0"></story-beat> slot per canonical beat, including old spacer beats. Keep every index in order. Group slots in panels where it helps the scene. The application inserts the canonical words and word effects. Keep all story text visible and in order. Optional highlights use {"beat":0,"phrase":"exact words from the beat","className":"accent"} and corresponding CSS. Each phrase must appear exactly once in its beat. The title, location, and choices appear outside the scene body. Use phone layouts only for actual message beats and honor their direction.
Use structural HTML such as section, article, div, figure, blockquote, and span, with separate CSS. Inline decorative SVG may use g, path, circle, ellipse, polygon, polyline, rect, line, defs, linearGradient, radialGradient, stop, and clipPath. Use CSS custom properties and layouts suited to the scene. Leave out links, forms, frames, scripts, external media, and event handlers. The wrapper is .scene-design. The app sets data-kind and data-direction on story-beat elements. Hanuman is available locally. Declare any Google Fonts in fonts and include CSS fallbacks. Use var(--scene-vh) for viewport-relative sizing, avoid vh/dvh and nested scrolling, fit screens down to 320px, and keep text readable in every theme.
Use CSS for scene treatments. For GSAP scroll reveals, add data-reveal with optional data-from-x, data-from-y (pixels), data-from-opacity (0–1), data-duration and data-delay (seconds), data-ease, and data-stagger for direct children. Keep the initial CSS opacity visible. The app handles reduced motion. Tie motion and composition to this particular scene.
`;

export function parseDesign(text: string, scene: Scene): HtmlDesign {
  const result = JSON.parse(text.trim().replace(/^\x60\x60\x60(?:json)?\s*([\s\S]*?)\s*\x60\x60\x60$/i, "$1"));
  if (typeof result?.html !== "string" || typeof result.css !== "string" ||
      result.html.length > 24_000 || result.css.length > 24_000) throw new Error("Butuh HTML dan CSS adegan");
  const slots = [...result.html.matchAll(/<story-beat\s+index="(\d+)"\s*>\s*<\/story-beat>/gi)];
  if (slots.length !== scene.beats.length || slots.some((slot, index) => slot[1] !== String(index))) {
    throw new Error("Slot beat harus lengkap dan berurutan");
  }
  const fonts = Array.isArray(result.fonts) ? result.fonts.filter((name: unknown): name is string =>
    typeof name === "string" && /^[A-Za-z][A-Za-z0-9 ]{0,59}$/.test(name)).slice(0, 3) : undefined;
  const highlights = Array.isArray(result.highlights) ? result.highlights.slice(0, 24).filter((item): item is Highlight =>
    Number.isInteger(item?.beat) && typeof item.phrase === "string" && item.phrase.trim().length > 0 &&
    item.phrase.length <= 120 && typeof item.className === "string" && /^[a-z][a-z0-9_-]{0,47}$/i.test(item.className) &&
    scene.beats[item.beat]?.text?.includes(item.phrase)) : undefined;
  return { html: result.html, css: result.css, fonts, highlights, theme: themes.find(theme => theme === result.theme) };
}
