const [{ briefOptions, promptSettings }, { translate }, { buildRecap }] = await Promise.all([
  import("/story-brief.js"), import("/i18n.js"), import("/story-recap.js")
]).catch(error => {
  // A running server can serve a new reader before its asset routes have been reloaded.
  const startup = document.getElementById("main-status");
  const english = localStorage.getItem("panggung-language") === "en";
  startup.lang = english ? "en" : "id";
  startup.dataset.error = "true";
  startup.textContent = english
    ? "The reader could not load. Reload this page to try again."
    : "Pembaca gagal dimuat. Muat ulang halaman ini untuk mencoba lagi.";
  throw error;
});

const $ = id => document.getElementById(id);
const drawer = $("drawer");
const notesDialog = $("notes-dialog");
const creatorDialog = $("story-creator");
const actionForm = $("action-form");
const createForm = $("create-form");
const freebuffForm = $("freebuff-form");
const undoButton = $("undo-turn");
const undoDialog = $("undo-turn-dialog");
let undoTarget;
let catalog;
let current;
let busy = false;
let freebuffJob;
let sceneMotion;
let selectedAgent = localStorage.getItem("story-agent");
let designAgent = localStorage.getItem("design-agent") || "";
const modelLists = new Map();
const customModelAgents = new Set();
const limitResults = new Map();
const limitSources = {
  codex: {
    live: true,
    help: "Jendela kuota akun Codex yang dipakai server.",
    links: [["Usage Codex", "https://chatgpt.com/codex/settings/usage"]]
  },
  agy: {
    live: true,
    help: "Kuota tersisa per kelompok model. Kalau pakai API key, cek di Google AI Studio.",
    command: "agy usage",
    links: [["Pemakaian API key", "https://aistudio.google.com/usage"]]
  },
  claude: {
    help: "Jalankan /usage di Claude Code untuk lihat limit paket. Kalau pakai API key, cek limit di Console.",
    links: [["Usage Claude", "https://claude.ai/settings/usage"], ["Limit API", "https://platform.claude.com/settings/limits"]]
  },
  opencode: {
    help: "Limit mengikuti provider model. Kalau pakai OpenCode Go atau Zen, cek Console. Untuk provider lain, buka dashboard providernya.",
    links: [["OpenCode Console", "https://opencode.ai/console"]]
  },
  cursor: {
    help: "Kuota Cursor Agent berbagi saldo dengan aplikasi Cursor. Dashboard menampilkan saldo dan reset sesuai paket akun.",
    links: [["Usage Cursor", "https://cursor.com/dashboard/usage"], ["Usage Grok (paket X)", "https://grok.com/dashboard"]]
  },
  freebuff: {
    help: "Jalankan /usage di Freebuff untuk lihat jatah jam harian dan saldo. Kalau pakai provider sendiri, cek limit di provider itu.",
    links: [["Usage Freebuff", "https://freebuff.com/?settings=usage"]]
  }
};
const manualModel = "__custom__";
const premiseStarters = [
  ["Misteri urban", "Kota modern yang menyembunyikan aturan gaib."],
  ["Fantasi", "Kepulauan terapung. Setiap sihir membawa harga."],
  ["Fiksi ilmiah", "Stasiun jauh dari Bumi menangkap sinyal yang mustahil."]
];
const briefLabels = {
  tone: ["Suasana", "Seimbang + misteri", "Komedi", "Gelap"],
  protagonist: ["Protagonis", "Biar AI pilih", "Diri sendiri", "Bikin sendiri"],
  difficulty: ["Kesulitan", "Normal · gagal ada harganya", "Santai", "Hardcore · risiko permanen"],
  rating: ["Rating", "PG-13", "Semua umur", "Dewasa"]
};
const creatorDraft = {};
let creatorMode;
let creatorIndex = 0;
const storyPath = id => "/api/stories/" + encodeURIComponent(id);
const storyHref = id => "/?story=" + encodeURIComponent(id);
const language = () => document.documentElement.lang;
const t = (text, ...values) => translate(language(), text, ...values);
const storyLanguage = () => current.state.settings?.language ?? (current.id === "peron-nol" ? "id" : "");
const dateFormats = Object.fromEntries(["id", "en"].map(locale => [locale, {
  collection: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }),
  recovery: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" }),
  limit: new Intl.DateTimeFormat(locale, {
    day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZoneName: "short"
  })
}]));

// Capture the static interface before any story or provider content is inserted.
const staticText = [];
const textWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
for (let item; (item = textWalker.nextNode());) {
  const source = item.data.trim();
  if (source && translate("en", source) !== source) staticText.push([item, item.data, source]);
}
const staticAttributes = [...document.querySelectorAll("[aria-label], [placeholder]")].flatMap(element =>
  ["aria-label", "placeholder"].flatMap(name => {
    const source = element.getAttribute(name);
    return source && translate("en", source) !== source ? [[element, name, source]] : [];
  })
);

function applyLanguage(locale) {
  document.documentElement.lang = locale;
  $("app-language").value = locale;
  for (const [item, text, source] of staticText) {
    if (item.isConnected) item.data = text.replace(source, t(source));
  }
  for (const [element, name, source] of staticAttributes) element.setAttribute(name, t(source));
}

applyLanguage(localStorage.getItem("panggung-language") === "en" ? "en" : "id");

function node(tag, text, className) {
  const element = document.createElement(tag);
  if (text !== undefined) element.textContent = text;
  if (className) element.className = className;
  return element;
}

function status(id, text = "", error = false) {
  const target = $(id);
  target.textContent = text;
  target.dataset.error = String(error);
}

async function api(url, payload, locale = language()) {
  const headers = { "accept-language": locale };
  const options = { headers };
  if (payload !== undefined) {
    options.method = "POST";
    headers["content-type"] = "application/json";
    options.body = JSON.stringify(payload);
  }
  const response = await fetch(url, options);
  const body = await response.json();
  if (!response.ok) throw new Error(body.error || translate(locale, "Permintaan gagal."));
  return body;
}

function addEffects(element, text) {
  const effects = /\[\[(blood|whisper)\|([^\]\n]+)\]\]/g;
  let end = 0;
  for (const match of text.matchAll(effects)) {
    element.append(text.slice(end, match.index), node("span", match[2], "fx-" + match[1]));
    end = match.index + match[0].length;
  }
  element.append(text.slice(end));
}

function splitPanelText(text) {
  const panels = [];
  for (const paragraph of text.trim().split(/\n\s*\n/)) {
    // Keep inline FX intact, including when a quote or punctuation touches the marker.
    const tokens = [...paragraph.matchAll(/(?:\[\[(?:blood|whisper)\|[^\]\n]+\]\]|(?!\[\[(?:blood|whisper)\|)\S)+/gu)];
    let start = 0;
    while (start < tokens.length) {
      let end = start;
      let words = 0;
      let sentenceEnd = 0;
      while (end < tokens.length) {
        const weight = tokens[end][0].split(/\s+/).length;
        if (end > start && words + weight > 22) break;
        words += weight;
        if (words >= 9 && /[.!?…][”"’\])]*$/u.test(tokens[end][0])) sentenceEnd = end + 1;
        end++;
      }
      if (end < tokens.length && sentenceEnd) end = sentenceEnd;
      const first = tokens[start].index;
      const last = tokens[end - 1];
      panels.push(paragraph.slice(first, last.index + last[0].length));
      start = end;
    }
  }
  return panels;
}

function narrationPanels(text) {
  const parts = [];
  const add = (type, content) => {
    for (const panel of splitPanelText(content)) parts.push({ type, text: panel });
  };
  let start = 0;
  for (const match of text.matchAll(/\[\[(?:blood|whisper)\|[^\]\n]+\]\]|“[^”\n]+”|"[^"\n]+"/gu)) {
    const quote = match[0];
    if (quote.startsWith("[[")) continue;
    const before = text.slice(start, match.index);
    const after = text.slice(match.index + quote.length);
    const loud = /^\s*(?:teriak|jerit|bentak|pekik)(?:nya)?\b/iu.test(after)
      || /\b(?:teriak|jerit|bentak|pekik)(?:nya)?(?:\s+[^.!?…,:"“]{1,24})?[:,]\s*$/iu.test(before);
    const attributed = /^\s*(?:kata|ujar|bisik|tanya|jawab|seru|sahut)(?:nya)?\b/iu.test(after)
      || /\b(?:kata|ujar|bisik|tanya|jawab|seru|sahut)(?:nya)?(?:\s+[^.!?…,:"“]{1,24})?[:,]\s*$/iu.test(before);
    const atSentenceStart = !before.trim() || /[.!?…]\s*$/u.test(before);
    if (!loud && !attributed && !(atSentenceStart && /[.!?…](?:\]\])?[”"]$/u.test(quote))) continue;
    add("narration", before);
    add(loud ? "shout" : "dialogue", quote);
    start = match.index + quote.length;
  }
  add("narration", text.slice(start));
  return parts;
}

const sceneThemes = ["dawn", "day", "dusk", "night"];
const timeOfDay = /\b(fajar|subuh|pagi|dawn|sunrise|morning|siang|midday|daylight|afternoon|sore|senja|dusk|sunset|evening|dini hari|tengah malam|malam|midnight|night)\b/iu;

function inferSceneTheme(text) {
  const clock = text.match(/\b([01]?\d|2[0-3])[:.]([0-5]\d)\b/u);
  if (clock) {
    const hour = Number(clock[1]);
    return hour < 4 || hour >= 19 ? "night" : hour < 9 ? "dawn" : hour < 16 ? "day" : "dusk";
  }
  const time = text.match(timeOfDay)?.[0].toLowerCase();
  if (!time) return;
  if (/^(fajar|subuh|pagi|dawn|sunrise|morning)$/u.test(time)) return "dawn";
  if (/^(siang|midday|daylight|afternoon)$/u.test(time)) return "day";
  if (/^(sore|senja|dusk|sunset|evening)$/u.test(time)) return "dusk";
  return "night";
}

function paragraphTheme(text) {
  const start = text.match(/^\s*(?:(?:saat|ketika|menjelang|keesokan|esok|at|by|the next)\s+)?/iu)?.[0].length ?? 0;
  const time = text.slice(start).match(timeOfDay);
  if (time?.index === 0) return inferSceneTheme(time[0]);
}

let disposeSceneFrame;

function mountSceneFrame(container, design, beats) {
  const frame = node("iframe", undefined, "scene-frame");
  frame.title = t("Isi adegan");
  frame.setAttribute("sandbox", "allow-scripts");
  frame.referrerPolicy = "no-referrer";
  frame.dataset.pending = "";
  const fallback = node("div");
  fallback.append(...container.childNodes);
  const channel = new MessageChannel();
  const listeners = new AbortController();
  const viewportHeight = () => window.innerHeight;
  function close() {
    clearTimeout(timeout);
    listeners.abort();
    channel.port1.close();
    channel.port2.close();
    frame.remove();
  }
  function showFallback(message) {
    close();
    fallback.hidden = false;
    status("design-status", message, true);
  }
  const timeout = setTimeout(() => {
    showFallback(t("Tampilan desain belum siap setelah 15 detik. Prosa asli tetap bisa dibaca."));
  }, 15_000);
  channel.port1.onmessage = ({ data }) => {
    if (data.type === "invalid") {
      showFallback(t("Slot teks di desain ini tidak lengkap. Prosa asli tetap bisa dibaca."));
      return;
    }
    if (data.type !== "height" || !Number.isInteger(data.height) || data.height < 1 || data.height > 100_000) return;
    clearTimeout(timeout);
    frame.style.height = data.height + "px";
    fallback.hidden = true;
    if ("pending" in frame.dataset) status("design-status", t("Visual adegan siap."));
    delete frame.dataset.pending;
  };
  frame.addEventListener("load", () => {
    const styles = getComputedStyle(container);
    const palette = Object.fromEntries([["--scene-bg", "--ground"], ["--scene-text", "--text"],
      ["--scene-blood", "--blood"], ["--scene-accent", "--rose"]].map(([name, from]) => [name, styles.getPropertyValue(from).trim()]));
    frame.contentWindow.postMessage({ type: "scene-design", design, palette, viewport: viewportHeight(),
      language: storyLanguage(),
      beats: beats.map(beat => ({ kind: beat.type, direction: beat.direction,
        markup: renderBeat(beat).outerHTML }))
    }, "*", [channel.port2]);
  }, { once: true, signal: listeners.signal });
  window.addEventListener("resize", () => channel.port1.postMessage({ type: "viewport", height: viewportHeight() }), { signal: listeners.signal });
  frame.src = "/scene-frame.html";
  container.replaceChildren(fallback, frame);
  return close;
}

function renderPanels() {
  disposeSceneFrame?.();
  disposeSceneFrame = undefined;
  const { scene, id } = current;
  const selectedDesign = designAgent ? current.design : undefined;
  const htmlDesign = typeof selectedDesign?.html === "string" ? selectedDesign : undefined;
  const design = htmlDesign ? undefined : selectedDesign;
  const byBeat = new Map(design?.beats.map(item => [item.beat, item]));
  const first = scene.beats.find(beat => beat.type !== "spacer");
  const base = selectedDesign?.theme || (sceneThemes.includes(scene.theme) && scene.theme)
    || inferSceneTheme(scene.location) || inferSceneTheme(scene.title)
    || (sceneThemes.includes(first?.theme) && first.theme)
    || (first?.type === "narration" && paragraphTheme(first.text)) || "night";
  let theme = base;
  let environment = design?.environment || "none";
  let drowsy = design?.drowsy ?? false;
  const panels = scene.beats.flatMap((beat, index) => {
    const visual = byBeat.get(index);
    const explicit = sceneThemes.includes(visual?.theme ?? beat.theme);
    if (explicit) theme = visual?.theme ?? beat.theme;
    environment = visual?.environment ?? environment;
    drowsy = visual?.drowsy ?? drowsy;
    const presentation = visual?.presentation?.startsWith("phone-") &&
      (beat.type !== "message" || visual.presentation !== "phone-" + beat.direction) ? undefined : visual?.presentation;
    const styling = () => ({ theme, environment, drowsy, motion: visual?.motion, presentation, pause: visual?.pause });
    if (scene.prose || design) return [{ ...beat, ...styling() }];
    if (beat.type === "narration") {
      return beat.text.split(/\n\s*\n/u).flatMap((paragraph, index) => {
        if (!explicit || index > 0) theme = paragraphTheme(paragraph) ?? theme;
        return narrationPanels(paragraph).map(panel => ({ ...panel, ...styling() }));
      });
    }
    if (beat.type === "dialogue" || beat.type === "thought") {
      return splitPanelText(beat.text).map(text => ({ ...beat, text, ...styling() }));
    }
    return [{ ...beat, ...styling() }];
  });
  if (!design && !scene.prose && panels.length >= 5 && !panels.some(beat => beat.type === "spacer")) {
    const reveal = panels.findIndex((beat, index) => index > 0 && ["shout", "entrance", "bleed"].includes(beat.type));
    const at = reveal > 0 ? reveal : Math.floor(panels.length / 2);
    const before = panels[at - 1];
    if (!panels[at].presentation?.startsWith("phone-") || !before.presentation?.startsWith("phone-")) {
      panels.splice(at, 0, { type: "spacer", size: "short", theme: before.theme, environment: before.environment, drowsy: before.drowsy });
    }
  }

  const cover = $("cover");
  const previousTheme = cover.dataset.theme;
  cover.dataset.theme = base;
  cover.dataset.layout = design?.cover ?? "start";
  cover.dataset.environment = design?.environment ?? "none";
  cover.toggleAttribute("data-drowsy", design?.drowsy === true);
  cover.classList.toggle("example", id === "peron-nol" && base === "night" && cover.dataset.environment === "none");
  $("story-body").dataset.theme = base;
  $("scene-exit").dataset.theme = panels.at(-1)?.theme ?? base;

  const bands = document.createDocumentFragment();
  let activeTheme = base;
  let activeEnvironment = cover.dataset.environment;
  let stack;
  let phone;
  let atmosphere;
  for (const beat of panels) {
    if (beat.theme !== activeTheme || beat.environment !== activeEnvironment) {
      const fade = node("div", undefined, "theme-fade");
      fade.dataset.theme = beat.theme;
      fade.dataset.from = activeTheme;
      fade.dataset.environment = beat.environment;
      fade.dataset.fromEnvironment = activeEnvironment;
      fade.setAttribute("aria-hidden", "true");
      fade.append(node("div", undefined, "theme-fade-light"));
      bands.append(fade);
      activeTheme = beat.theme;
      activeEnvironment = beat.environment;
      stack = undefined;
    }
    const nextAtmosphere = beat.environment + ":" + beat.drowsy;
    if (!stack || atmosphere !== nextAtmosphere) {
      atmosphere = nextAtmosphere;
      phone = undefined;
      const band = node("div", undefined, "scene-band");
      band.dataset.theme = activeTheme;
      band.dataset.environment = beat.environment;
      band.toggleAttribute("data-drowsy", beat.drowsy);
      stack = node("div", undefined, "reader-inner panel-stack" + (scene.prose || design ? " story-prose" : ""));
      band.append(stack);
      bands.append(band);
    }
    const panel = renderBeat(beat);
    if (beat.motion) panel.dataset.motion = beat.motion;
    if (beat.pause) panel.dataset.pause = beat.pause;
    if (beat.presentation?.startsWith("phone-")) {
      if (!phone) {
        phone = node("section", undefined, "scene-phone");
        phone.setAttribute("aria-label", t("Pesan di HP"));
        stack.append(phone);
      }
      panel.dataset.presentation = beat.presentation;
      phone.append(panel);
    } else {
      phone = undefined;
      if (beat.presentation) panel.dataset.presentation = beat.presentation;
      stack.append(panel);
    }
  }
  sceneMotion?.revert();
  $("beats").replaceChildren(bands);
  if (htmlDesign) disposeSceneFrame = mountSceneFrame($("beats"), htmlDesign, scene.beats);
  const { gsap, ScrollTrigger } = window;
  if (!gsap || !ScrollTrigger) return;
  gsap.registerPlugin(ScrollTrigger);
  sceneMotion = gsap.matchMedia();
  sceneMotion.add("(prefers-reduced-motion: no-preference)", () => {
    if (previousTheme !== base) {
      const opacity = cover.classList.contains("example") ? 0.32 : 0.72;
      gsap.fromTo($("scene-light"), { opacity: 0 }, { opacity, duration: 0.85, ease: "sine.out" });
    }
    for (const panel of $("beats").querySelectorAll("[data-motion]")) {
      const floating = panel.dataset.motion === "float";
      gsap.fromTo(panel, { opacity: .78, x: floating ? 0 : -9, y: floating ? 18 : 0 }, {
        opacity: 1, x: 0, y: 0, duration: floating ? .75 : .4, ease: "power2.out",
        scrollTrigger: { trigger: panel, start: "top 90%", once: true },
        clearProps: "opacity,transform"
      });
    }
    for (const fade of $("beats").querySelectorAll(".theme-fade")) {
      gsap.fromTo(fade.firstElementChild, { opacity: 0 }, {
        opacity: 1,
        ease: "none",
        scrollTrigger: { trigger: fade, start: "top 86%", end: "bottom 36%", scrub: 0.35 }
      });
    }
  });
}

function renderBeat(beat) {
  if (beat.type === "spacer") {
    const space = node("div", undefined, "beat beat-spacer " + beat.size);
    space.setAttribute("aria-hidden", "true");
    return space;
  }
  if (beat.type === "entrance") {
    const figure = node("figure", undefined, "beat beat-entrance");
    const caption = node("figcaption");
    addEffects(caption, beat.text);
    figure.append(caption);
    return figure;
  }
  const paragraph = node(beat.type === "dialogue" ? "blockquote" : "p", undefined, "beat beat-" + beat.type);
  addEffects(paragraph, beat.text);
  if (beat.type === "narration" && paragraph.textContent.trim().split(/\s+/).length <= 10) {
    paragraph.classList.add("beat-brief");
  }
  return paragraph;
}

function list(items) {
  const ul = node("ul");
  for (const item of items) ul.append(node("li", item));
  return ul;
}

function stateGroups() {
  const s = current.state;
  return [
    [t("Urusan terbuka"), s.threads], [t("Kondisi"), s.stats], [t("Inventaris"), s.inventory],
    [t("Relasi"), s.relationships], [t("Fakta"), s.flags]
  ];
}

function renderState(showRecap) {
  const { state, scene } = current;
  const sheet = $("state-data");
  const clockSection = node("section", undefined, "state-section");
  clockSection.append(node("h3", t("Tekanan")));
  for (const clock of state.clocks) {
    const block = node("div", undefined, "clock");
    const label = node("p", undefined, "clock-label");
    label.append(node("span", clock.name), node("span", clock.value + "/" + clock.max));
    const progress = node("progress");
    progress.max = clock.max;
    progress.value = clock.value;
    progress.setAttribute("aria-label", clock.name);
    block.append(label, progress);
    clockSection.append(block);
  }
  if (!state.clocks.length) clockSection.append(node("p", t("Belum ada tekanan aktif.")));
  sheet.replaceChildren(clockSection);
  for (const [label, items] of stateGroups()) {
    if (!items.length) continue;
    const section = node("details", undefined, "state-section");
    section.append(node("summary", label + " (" + items.length + ")"), list(items));
    sheet.append(section);
  }
  const panel = $("recap");
  panel.hidden = !showRecap || state.turn === 0;
  if (!panel.hidden) {
    const recap = buildRecap(state, scene, language());
    const lastEvent = node("p", recap.lastBeat);
    lastEvent.lang = storyLanguage();
    panel.replaceChildren(node("h2", t("Rekap")), lastEvent);
    if (recap.threads.length) panel.append(list(recap.threads));
    panel.append(node("p", recap.state), node("p", recap.now));
  }
}

function currentAgent() {
  return catalog?.agents.find(agent => agent.id === selectedAgent);
}

function supportsModel(agent = selectedAgent) {
  return !!agent && agent !== "demo" && agent !== "freebuff";
}

function selectedModel(agent = selectedAgent, prefix = "") {
  return supportsModel(agent) ? localStorage.getItem(prefix + "story-model-" + agent) || undefined : undefined;
}

function modelAgent(prefix) {
  if (prefix === "creator-") return $("creator-agent").value;
  return prefix === "design-" ? designAgent : selectedAgent;
}

function renderModelPicker(prefix = "") {
  const agent = modelAgent(prefix);
  const storagePrefix = prefix === "design-" ? prefix : "";
  const picker = $(prefix + "model-picker");
  picker.hidden = !supportsModel(agent);
  if (picker.hidden) return;
  const result = modelLists.get(agent);
  const models = result?.models ?? [];
  const model = selectedModel(agent, storagePrefix);
  const custom = customModelAgents.has(storagePrefix + agent) || (!!model && !models.some(option => option.id === model));
  const select = $(prefix + "models");
  select.replaceChildren(new Option(t("Default CLI"), ""), ...models.map(option => new Option(option.name, option.id)),
    new Option(t("Masukkan ID model…"), manualModel));
  select.value = custom ? manualModel : model ?? "";
  $(prefix + "custom-model-field").hidden = !custom;
  $(prefix + "custom-model").value = custom ? model ?? "" : "";
  status(prefix + "model-status", result?.loading ? t("Memuat daftar model…") :
    result?.error ? t("Daftar model belum bisa dimuat. Default CLI dan ID manual tetap tersedia.") : "");
}

async function loadAgentModels(agent = selectedAgent) {
  if ((!drawer.open && !creatorDialog.open) || !supportsModel(agent) || modelLists.has(agent)) return;
  const refresh = () => {
    for (const prefix of ["", "design-", "creator-"]) {
      if (modelAgent(prefix) === agent) renderModelPicker(prefix);
    }
  };
  modelLists.set(agent, { loading: true });
  refresh();
  try {
    modelLists.set(agent, await api("/api/agents/" + encodeURIComponent(agent) + "/models"));
  } catch {
    modelLists.set(agent, { error: true });
  }
  refresh();
}

function renderDesigner() {
  const select = $("design-agents");
  const options = catalog.agents.filter(agent => agent.id !== "demo");
  select.replaceChildren(new Option(t("Nonaktif"), ""), ...options.map(agent => {
    const option = new Option(agent.name + (agent.available ? "" : t(" (belum terpasang)")), agent.id);
    option.disabled = !agent.available;
    return option;
  }));
  if (!options.some(agent => agent.id === designAgent && agent.available)) designAgent = "";
  select.value = designAgent;
  $("design-now").disabled = !current || !designAgent || !!designJob || busy || !!freebuffJob;
  renderModelPicker("design-");
  void loadAgentModels(designAgent);
}

function renderAgent() {
  if (!catalog) return;
  const hasDemo = !current || current.id === "peron-nol";
  const available = catalog.agents.filter(agent => agent.available && (hasDemo || agent.id !== "demo"));
  if (!available.some(agent => agent.id === selectedAgent)) {
    selectedAgent = (hasDemo ? available.find(agent => agent.id === "demo") : available[0])?.id;
  }
  const select = $("agents");
  select.replaceChildren(...catalog.agents.filter(agent => hasDemo || agent.id !== "demo").map(agent => {
    const option = new Option(agent.name + (agent.available ? "" : t(" (belum terpasang)")), agent.id);
    option.disabled = !agent.available;
    return option;
  }));
  select.value = selectedAgent ?? "";
  select.disabled = !available.length;
  $("agent-help").textContent = selectedAgent === "demo"
    ? t("Demo bisa dimainkan dari pilihan. Pilih agent CLI untuk aksi bebas atau cerita baru.")
    : selectedAgent === "freebuff" ? t("Pilih model lewat /model di terminal Freebuff. Studio menyiapkan prompt dan menerima balasan.")
    : selectedAgent ? t("Agent menerima world bible dan state cerita aktif. Pergantian berlaku pada giliran berikutnya.")
    : t("Pasang salah satu CLI pencerita di PATH server untuk melanjutkan.");
  renderModelPicker();
  loadAgentModels();
  renderDesigner();
  if (!current) return;
  const demoComplete = selectedAgent === "demo" && current.state.turn >= 2;
  $("agent-note").textContent = demoComplete ? t("Demo selesai. Ganti ke agent CLI lewat Studio untuk meneruskan adegan.")
    : selectedAgent === "demo" ? t("Mode demo. Untuk menulis aksi sendiri, pilih agent CLI di Studio.")
    : !selectedAgent ? t("Pilih agent yang tersedia di Studio.") : "";
  actionForm.hidden = !selectedAgent || selectedAgent === "demo" || !!current.pending;
  undoButton.hidden = !current.canRollback;
  undoButton.disabled = busy;
  $("choices").querySelectorAll("button").forEach(button => {
    button.disabled = busy || (!button.dataset.cancel && (!selectedAgent || !!demoComplete));
  });
}

function renderStoryPicker() {
  const options = catalog.stories.map(story => new Option(story.title, story.id));
  if (!current) options.unshift(new Option(t("Pilih cerita"), ""));
  $("stories").replaceChildren(...options);
  $("stories").value = current?.id ?? "";
}

function renderLibraryList() {
  const query = $("library-search").value.trim().toLocaleLowerCase("id");
  const matches = catalog.stories.filter(story => story.title.toLocaleLowerCase("id").includes(query));
  const rows = matches.map(story => {
    const row = node("li");
    const anchor = node("a", undefined, "library-row");
    anchor.href = storyHref(story.id);
    const label = node("div");
    const meta = story.turn > 0 ? t("Giliran {0}", story.turn) : story.turn === 0 ? t("Pembuka") : t("State belum terbaca");
    const updated = story.updatedAt ? " · " + dateFormats[language()].collection.format(new Date(story.updatedAt)) : "";
    label.append(node("span", story.title, "library-row-title"), node("span", meta + updated, "library-row-detail"));
    const scene = node("div", story.sceneTitle ?? "", "library-row-scene");
    if (story.location) scene.append(node("span", story.location, "library-row-location"));
    const arrow = node("i", undefined, "arrow-icon");
    arrow.setAttribute("aria-hidden", "true");
    anchor.append(label, scene, arrow);
    row.append(anchor);
    return row;
  });
  $("library-list").replaceChildren(...rows);
  $("library-empty").textContent = matches.length ? "" : query ? t("Judul itu belum ada di koleksi.") : t("Belum ada cerita. Buat cerita untuk mengisi rak.");
  $("collection-count").textContent = query ? t("{0} dari {1} cerita", matches.length, catalog.stories.length) : t("{0} cerita", catalog.stories.length);
}

function renderDashboard() {
  disposeSceneFrame?.();
  disposeSceneFrame = undefined;
  $("dashboard").hidden = false;
  $("reader").hidden = true;
  syncDesignLoading();
  if (notesDialog.open) notesDialog.close();
  $("open-notes").hidden = true;
  $("collection-link").setAttribute("aria-current", "page");
  document.title = t("Rak cerita | Panggung Cerita");
  catalog.stories.sort((a, b) => (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") || a.title.localeCompare(b.title, language()));
  $("library-index").hidden = !catalog.stories.length;
  const shelfReady = loadBookshelf();
  $("library-search-label").hidden = catalog.stories.length < 3;
  renderLibraryList();
  renderStoryPicker();
  renderAgent();
  return shelfReady;
}

let bookshelf;
let bookshelfModule;
async function loadBookshelf() {
  try {
    bookshelfModule ??= import("/bookshelf.js");
    const { createBookshelf } = await bookshelfModule;
    if ($("dashboard").hidden) return;
    bookshelf ??= createBookshelf({
      storyHref,
      t,
      loadStory: id => api(storyPath(id)),
      deleteStory: id => api(storyPath(id) + "/delete", {}),
      storyDeleted: async story => {
        catalog.stories = catalog.stories.filter(item => item.id !== story.id);
        if (localStorage.getItem("story-id") === story.id) localStorage.removeItem("story-id");
        if ($("dashboard").hidden) {
          renderStoryPicker();
          return;
        }
        await renderDashboard();
        status("library-status", t("{0} sudah dihapus dari rak.", story.title));
        ($(catalog.stories.length && bookshelf ? "shelf-open" : "library-new")).focus({ preventScroll: true });
      },
      showStory: story => {
        history.pushState(null, "", storyHref(story.id));
        openStory(story, true);
        $("scene-title").focus({ preventScroll: true });
      }
    });
    bookshelf.setStories(catalog.stories, localStorage.getItem("story-id"));
  } catch (error) {
    console.error(error);
    if (!$("dashboard").hidden) $("library-index").open = true;
  }
}

const recoveryDialog = $("recovery-dialog");
const purgeDialog = $("recovery-purge-dialog");
const recoveryList = $("recovery-list");
let deletedBooks = [];
let purgeTarget;
let recoveryBusy = false;
let recoveryFetch = 0;

function renderRecovery() {
  recoveryList.replaceChildren(...deletedBooks.map(book => {
    const row = node("li", undefined, "recovery-row");
    const details = node("div");
    const expires = node("time", t("Dihapus otomatis {0}", dateFormats[language()].recovery.format(new Date(book.expiresAt))));
    expires.dateTime = book.expiresAt;
    details.append(node("h2", book.title), expires);
    const actions = node("div", undefined, "recovery-actions");
    const restore = node("button", t("Pulihkan"));
    restore.type = "button";
    restore.setAttribute("aria-label", t("Pulihkan {0}", book.title));
    restore.addEventListener("click", () => changeRecovery(book, "restore"));
    const purge = node("button", t("Hapus permanen"), "recovery-remove");
    purge.type = "button";
    purge.setAttribute("aria-label", t("Hapus permanen {0}", book.title));
    purge.setAttribute("aria-haspopup", "dialog");
    purge.setAttribute("aria-controls", purgeDialog.id);
    purge.addEventListener("click", () => {
      purgeTarget = book;
      $("recovery-purge-name").textContent = book.title;
      status("recovery-purge-status");
      purgeDialog.showModal();
    });
    actions.append(restore, purge);
    row.append(details, actions);
    return row;
  }));
}

$("library-recovery").addEventListener("click", async () => {
  const request = ++recoveryFetch;
  recoveryList.replaceChildren();
  status("recovery-status", t("Memuat buku…"));
  recoveryDialog.showModal();
  try {
    const { stories } = await api("/api/recovery");
    if (request !== recoveryFetch || !recoveryDialog.open) return;
    deletedBooks = stories;
    renderRecovery();
    status("recovery-status", stories.length ? "" : t("Folder pemulihan kosong."));
  } catch (error) {
    if (request === recoveryFetch) status("recovery-status", error.message, true);
  }
});

async function changeRecovery(book, action) {
  if (recoveryBusy) return;
  recoveryBusy = true;
  const restore = action === "restore";
  const target = restore ? "recovery-status" : "recovery-purge-status";
  const activeControls = [...recoveryDialog.querySelectorAll("button"), ...purgeDialog.querySelectorAll("button")];
  for (const button of activeControls) button.disabled = true;
  status(target, restore ? t("Memulihkan buku…") : t("Menghapus permanen…"));
  try {
    const result = await api("/api/recovery/" + encodeURIComponent(book.id) + "/" + action, {});
    if (restore) {
      catalog.stories = catalog.stories.filter(story => story.id !== result.id);
      catalog.stories.push(result);
      status("library-status");
      if (!$("dashboard").hidden) await renderDashboard();
      else renderStoryPicker();
    } else {
      purgeDialog.close();
    }
    deletedBooks = deletedBooks.filter(entry => entry.id !== book.id);
    renderRecovery();
    const message = t(restore ? "{0} kembali ke rak." : "{0} sudah dihapus permanen.", book.title);
    status("recovery-status", deletedBooks.length ? message : message + " " + t("Folder pemulihan kosong."));
    $("recovery-title").focus();
  } catch (error) {
    status(target, error.message, true);
  } finally {
    recoveryBusy = false;
    for (const button of activeControls) button.disabled = false;
  }
}

$("recovery-purge-cancel").addEventListener("click", () => purgeDialog.close());
for (const dialog of [recoveryDialog, purgeDialog]) {
  dialog.addEventListener("cancel", event => {
    if (recoveryBusy) event.preventDefault();
  });
}
$("recovery-purge-form").addEventListener("submit", event => {
  event.preventDefault();
  if (purgeTarget) changeRecovery(purgeTarget, "purge");
});

function render(showRecap = false) {
  const { id, title, scene, pending, state } = current;
  document.title = title + " | Panggung Cerita";
  $("reader").hidden = false;
  syncDesignLoading();
  $("story-title").textContent = title;
  $("scene-title").textContent = scene.title;
  $("scene-meta").textContent = scene.location + " · " + t("Giliran {0}", state.turn);
  for (const key of ["story-title", "scene-title", "beats", "confirm-copy"]) {
    $(key).lang = storyLanguage();
  }
  renderPanels();
  renderState(showRecap);

  const choices = $("choices");
  choices.lang = pending ? language() : storyLanguage();
  const confirmation = $("confirm-copy");
  $("decision").textContent = pending ? t("Teruskan aksi ini?") : t("Mau ngapain?");
  confirmation.hidden = !pending;
  confirmation.textContent = pending?.message ?? "";
  choices.replaceChildren();
  if (pending) {
    for (const [label, confirm] of [[t("Teruskan"), true], [t("Kembali"), false]]) {
      const button = node("button", label, confirm ? "primary choice" : "choice");
      button.type = "button";
      if (!confirm) button.dataset.cancel = "true";
      button.addEventListener("click", () => advance({ confirm }));
      choices.append(button);
    }
  } else {
    for (const [index, text] of scene.choices.entries()) {
      const button = node("button", undefined, "choice");
      button.type = "button";
      const number = node("span", String(index + 1).padStart(2, "0"), "choice-number");
      const copy = node("span", undefined, "choice-text");
      addEffects(copy, text);
      button.append(number, copy);
      button.addEventListener("click", () => advance({ choice: index }));
      choices.append(button);
    }
  }
  renderStoryPicker();
  renderAgent();
}

function busyControls(active) {
  busy = active;
  for (const control of [
    $("stories"), $("library-new"), $("studio-new"), $("creator-close"),
    ...createForm.elements, ...actionForm.elements, ...freebuffForm.elements
  ]) control.disabled = active;
  renderAgent();
}

async function work(target, waiting, perform) {
  if (busy) return;
  busyControls(true);
  status(target, waiting);
  try {
    await perform();
  } catch (error) {
    status(target, error.message, true);
  } finally {
    busyControls(false);
  }
}

function openStory(story, resume) {
  bookshelf?.reset();
  clearFreebuffJob();
  current = story;
  localStorage.setItem("story-id", story.id);
  $("dashboard").hidden = true;
  $("open-notes").hidden = false;
  $("collection-link").removeAttribute("aria-current");
  actionForm.reset();
  status("turn-status");
  status("design-status");
  render(resume);
  void requestDesign();
  if (location.hash === "#story-body") $("story-body").scrollIntoView();
  else window.scrollTo(0, 0);
}

async function advance(action) {
  await work("turn-status", action.confirm === false ? t("Membatalkan aksi…") : t("Menulis kelanjutan…"), async () => {
    await submitAgentRequest(storyPath(current.id) + "/turn", {
      agent: selectedAgent, model: selectedModel(), revision: current.revision, ...action
    });
  });
}

undoButton.addEventListener("click", () => {
  undoTarget = current;
  undoDialog.showModal();
});
undoDialog.addEventListener("close", async () => {
  const undo = undoDialog.returnValue === "undo";
  undoDialog.returnValue = "";
  const target = undoTarget;
  undoTarget = undefined;
  if (!undo || !target?.canRollback || current !== target) return;
  await work("turn-status", t("Mengembalikan pilihan…"), () =>
    submitAgentRequest(storyPath(target.id) + "/rollback", { revision: target.revision }));
});

let designJob;
let designLoading;
let designWipe;

function isDesignScene(id, sceneKey, agent) {
  return current?.id === id && current.sceneKey === sceneKey && designAgent === agent &&
    new URLSearchParams(location.search).get("story") === id && !$("reader").hidden;
}

function syncDesignLoading() {
  $("design-loading").hidden = !designLoading ||
    !isDesignScene(designLoading.id, designLoading.sceneKey, designLoading.agent);
}

function beginDesignLoading(id, sceneKey, agent) {
  const operation = { id, sceneKey, agent };
  designLoading = operation;
  syncDesignLoading();
  return () => {
    if (designLoading === operation) {
      designLoading = undefined;
      syncDesignLoading();
    }
  };
}

async function applyDesign(id, agent, result) {
  const active = () => isDesignScene(id, result.sceneKey, agent);
  if (!active()) return;
  const swap = () => {
    current.design = result.design;
    renderPanels();
    if (typeof result.design.html !== "string") status("design-status", t("Visual adegan siap."));
  };
  const veil = $("design-transition");
  if (matchMedia("(prefers-reduced-motion: reduce)").matches || typeof veil.animate !== "function") {
    swap();
    return;
  }
  const wipe = {};
  designWipe = wipe;
  veil.hidden = false;
  const play = (frames, duration) => veil.animate(frames, { duration, easing: "ease-in-out", fill: "both" });
  const enter = play([
    { clipPath: "inset(0 0 100% 0)", opacity: 0 },
    { clipPath: "inset(0 0 0% 0)", opacity: 1 }
  ], 230);
  let exit;
  try {
    await enter.finished;
    if (designWipe !== wipe || !active()) return;
    swap();
    exit = play([
      { clipPath: "inset(0% 0 0 0)", opacity: 1 },
      { clipPath: "inset(100% 0 0 0)", opacity: 0 }
    ], 390);
    enter.cancel();
    await exit.finished;
  } finally {
    enter.cancel();
    exit?.cancel();
    if (designWipe === wipe) {
      designWipe = undefined;
      veil.hidden = true;
    }
  }
}

async function requestDesign(force = false) {
  const story = current;
  const agent = designAgent;
  if (!story || !agent || (!force && (agent === "freebuff" || story.design))) return;
  if (agent === "freebuff" && (busy || freebuffJob)) {
    status("design-status", t("Selesaikan permintaan Freebuff yang sedang terbuka dulu."));
    return;
  }
  if (designJob) {
    await designJob;
    if (story !== current || agent !== designAgent || (!force && current.design)) return;
    if (designJob) return;
  }
  const path = storyPath(story.id) + "/design";
  const payload = { agent, model: selectedModel(agent, "design-"), sceneKey: story.sceneKey, force };
  status("design-status", t("Menyiapkan visual adegan…"));
  designJob = (async () => {
    const stopLoading = agent === "freebuff" ? undefined : beginDesignLoading(story.id, story.sceneKey, agent);
    try {
      if (agent === "freebuff") await submitAgentRequest(path, payload);
      else {
        const result = await api(path, payload);
        stopLoading();
        await applyDesign(story.id, agent, result);
      }
    } catch (error) {
      if (current?.sceneKey === story.sceneKey && designAgent === agent) status("design-status", error.message, true);
    } finally {
      stopLoading?.();
    }
  })();
  $("design-now").disabled = true;
  await designJob;
  designJob = undefined;
  $("design-now").disabled = !current || !designAgent || busy || !!freebuffJob;
}

function clearFreebuffJob() {
  freebuffJob = undefined;
  freebuffForm.reset();
  $("freebuff-prompt").value = "";
  $("freebuff-step").hidden = true;
  status("freebuff-copy-status");
  status("freebuff-status");
  $("design-now").disabled = !current || !designAgent || busy || !!designJob;
}

async function replaceScene(update) {
  const gsap = window.gsap;
  if (!gsap || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  const veil = $("scene-transition");
  try {
    await gsap.fromTo(veil, { autoAlpha: 0, scaleY: 0, transformOrigin: "top" }, {
      autoAlpha: 1, scaleY: 1, duration: 0.24, ease: "power2.in"
    });
    update();
    await gsap.fromTo(veil, { autoAlpha: 1, scaleY: 1, transformOrigin: "bottom" }, {
      autoAlpha: 0, scaleY: 0, duration: 0.46, ease: "power2.out"
    });
  } finally {
    gsap.set(veil, { clearProps: "opacity,visibility,transform,transformOrigin" });
  }
}

async function submitAgentRequest(path, payload, locale = language()) {
  const page = location.search;
  const stopLoading = current && path === storyPath(current.id) + "/design" && payload.freebuffResponse !== undefined
    ? beginDesignLoading(current.id, payload.sceneKey, payload.agent) : undefined;
  const result = await api(path, payload, locale).finally(() => stopLoading?.());
  if (location.search !== page) return;
  if ("prompt" in result) {
    clearFreebuffJob();
    freebuffJob = { path, payload, locale };
    $("freebuff-prompt").value = result.prompt;
    $("freebuff-step").hidden = false;
    status("drawer-status");
    status("turn-status");
    if (creatorDialog.open) creatorDialog.close();
    if (!drawer.open) openDrawer();
    requestAnimationFrame(() => {
      if (drawer.open && freebuffJob) $("freebuff-copy").focus();
    });
    return;
  }
  if (path.endsWith("/design")) {
    clearFreebuffJob();
    if (current && path === storyPath(current.id) + "/design") await applyDesign(current.id, payload.agent, result);
    return;
  }
  if (path === "/api/stories" && creatorDialog.open) creatorDialog.close();
  if (drawer.open && (path === "/api/stories" || payload.freebuffResponse !== undefined)) drawer.close();
  clearFreebuffJob();
  if (path === "/api/stories") {
    await replaceScene(() => {
      if (location.search !== page) return;
      history.pushState(null, "", storyHref(result.id));
      catalog.stories.push({ id: result.id, title: result.title });
      createForm.reset();
      for (const key in creatorDraft) delete creatorDraft[key];
      creatorIndex = 0;
      creatorMode = undefined;
      status("drawer-status");
      openStory(result, false);
      $("scene-title").focus({ preventScroll: true });
    });
    return;
  }
  if (result.command) {
    actionForm.reset();
    if (result.command === "recap") {
      const { lastBeat, threads, state, now } = result.recap;
      status("turn-status", [t("Kejadian terakhir: {0}", lastBeat),
        t("Urusan terbuka: {0}", threads.join(" · ") || "—"), state, t("Sekarang: {0}", now)].join("\n"));
    } else {
      status("turn-status", result.command === "ooc" ? t("Catatan OOC: {0}", result.ooc) : result.status);
    }
    return;
  }
  const advanced = result.state.turn > current.state.turn;
  const rolledBack = result.state.turn < current.state.turn;
  const update = () => {
    if (location.search !== page) return;
    current = result;
    actionForm.reset();
    status("turn-status", rolledBack ? t("Pilihan sebelumnya dipulihkan.") : "");
    render();
    if (!drawer.open && !notesDialog.open) {
      if (advanced) {
        window.scrollTo(0, 0);
        $("scene-title").focus({ preventScroll: true });
      } else {
        $("decision").focus();
      }
    }
  };
  if (advanced || rolledBack) {
    await replaceScene(update);
    if (advanced) void requestDesign();
  } else update();
}

const drawerTrigger = $("open-drawer");
const limitSelect = $("limit-agent");
const limitButton = $("check-limit");

function renderLimitSource() {
  const agent = limitSelect.value;
  const source = limitSources[agent];
  limitButton.hidden = !source?.live;
  if (!source) return;
  $("limit-help").textContent = t(source.help);
  $("limit-source").replaceChildren(...(source.command ? [node("code", source.command)] : []), ...source.links.map(([name, url]) => {
    const link = node("a", t(name));
    link.href = url;
    link.target = "_blank";
    link.rel = "noopener noreferrer";
    return link;
  }));
  renderLimits();
}

function renderLimits() {
  const agent = limitSelect.value;
  const source = limitSources[agent];
  const available = catalog.agents.find(item => item.id === agent)?.available;
  const result = limitResults.get(language() + ":" + agent);
  limitButton.disabled = !available;
  limitButton.setAttribute("aria-disabled", String(!!result?.loading || !available));
  limitButton.textContent = result?.groups?.length ? t("Cek lagi") : t("Cek limit");
  status("limit-status", result?.loading ? t("Mengecek limit…") :
    result?.groups?.length ? t("Dicek {0}", dateFormats[language()].limit.format(new Date(result.checkedAt))) :
    result?.error ? t("Limit belum bisa dibaca. Cek di sumber resmi.") :
    source.live && !available ? t("CLI belum terpasang di server.") : "", !!result?.error);
  $("limit-results").replaceChildren(...(result?.groups ?? []).map(group => {
    const section = node("section", undefined, "limit-group");
    const list = node("dl");
    for (const limit of group.limits) {
      const row = node("div", undefined, "limit-row");
      const value = node("dd", limit.value);
      if (limit.resetsAt) {
        const reset = node("time", "Reset " + dateFormats[language()].limit.format(new Date(limit.resetsAt)), "limit-reset");
        reset.dateTime = limit.resetsAt;
        value.append(reset);
      }
      row.append(node("dt", limit.label), value);
      list.append(row);
    }
    section.append(node("h4", group.name), list);
    return section;
  }));
}

limitSelect.addEventListener("change", renderLimitSource);
limitButton.addEventListener("click", async () => {
  const agent = limitSelect.value;
  const locale = language();
  const key = locale + ":" + agent;
  if (limitResults.get(key)?.loading) return;
  limitResults.set(key, { loading: true });
  renderLimits();
  try {
    const result = await api("/api/agents/" + encodeURIComponent(agent) + "/limits", undefined, locale);
    limitResults.set(key, result.groups.length ? result : { error: true });
  } catch {
    limitResults.set(key, { error: true });
  }
  if (limitSelect.value === agent && language() === locale) renderLimits();
});

function openDrawer() {
  if (!catalog) return;
  const limitsAgent = limitSelect.value;
  const agents = catalog.agents.filter(agent => Object.hasOwn(limitSources, agent.id));
  limitSelect.replaceChildren(...agents.map(agent => new Option(agent.name, agent.id)));
  limitSelect.value = limitsAgent || (agents.some(agent => agent.id === selectedAgent)
    ? selectedAgent : agents.find(agent => agent.available && limitSources[agent.id].live)?.id ?? agents[0]?.id ?? "");
  renderLimitSource();
  drawer.showModal();
  drawerTrigger.setAttribute("aria-expanded", "true");
  for (const agent of [selectedAgent, designAgent]) {
    if (modelLists.get(agent)?.error) modelLists.delete(agent);
    void loadAgentModels(agent);
  }
}
drawerTrigger.addEventListener("click", openDrawer);
$("open-notes").addEventListener("click", () => notesDialog.showModal());
$("library-search").addEventListener("input", renderLibraryList);

function openCreator() {
  if (!catalog || busy) return;
  const select = $("creator-agent");
  const available = catalog.agents.filter(agent => agent.available && agent.id !== "demo");
  select.replaceChildren(...(available.length
    ? available.map(agent => new Option(agent.name, agent.id))
    : [new Option(t("Belum ada CLI terpasang"), "")]));
  select.value = available.some(agent => agent.id === selectedAgent) ? selectedAgent : available[0]?.id ?? "";
  creatorMode = undefined;
  creatorIndex = 0;
  creatorDialog.showModal();
  renderCreator();
}

function creatorTextField(name, label, maxLength, rows) {
  const field = node(rows ? "textarea" : "input");
  field.id = "creator-field-" + name;
  field.name = name;
  field.maxLength = maxLength;
  field.value = creatorDraft[name] ?? "";
  if (rows) field.rows = rows;
  field.addEventListener("input", () => {
    creatorDraft[name] = field.value;
    field.setCustomValidity("");
  });
  const caption = node("label", label);
  caption.htmlFor = field.id;
  return [caption, field];
}

function renderCreator(direction = 0) {
  const guided = creatorMode === "guided";
  const last = !guided || creatorIndex === 1;
  $("creator-modes").hidden = !!creatorMode;
  createForm.hidden = !creatorMode;
  status("creator-status");
  if (!creatorMode) {
    $("creator-guided").focus();
    return;
  }
  const fields = $("creator-fields");
  const question = node("h3", !guided ? t("Tempel prompt cerita")
    : last ? t("Pilih gaya main") : t("Mau cerita tentang apa?"));
  question.tabIndex = -1;
  fields.replaceChildren(question);

  if (guided && last) {
    const explicit = promptSettings(creatorDraft.premise);
    const note = node("div", undefined, "creator-note");
    note.append(...creatorTextField("protagonistNote", t("Nama atau peran (opsional)"), 500));
    const syncNote = () => {
      note.hidden = (explicit.protagonist ?? creatorDraft.protagonist) !== "bikin-sendiri";
    };
    const options = node("div", undefined, "creator-settings");
    for (const [key, values] of Object.entries(briefOptions)) {
      if (explicit[key]) continue;
      const [legend, ...labels] = briefLabels[key];
      const group = node("fieldset");
      group.append(node("legend", t(legend)));
      const cards = node("div", undefined, "creator-cards");
      for (const [index, value] of values.entries()) {
        const radio = node("input");
        radio.type = "radio";
        radio.name = key;
        radio.id = "creator-" + key + "-" + value;
        radio.value = value;
        radio.checked = (creatorDraft[key] ?? values[0]) === value;
        radio.addEventListener("change", () => {
          creatorDraft[key] = value;
          syncNote();
        });
        const label = node("label");
        label.htmlFor = radio.id;
        label.append(radio, node("span", t(labels[index])));
        cards.append(label);
      }
      group.append(cards);
      options.append(group);
      if (key === "protagonist") options.append(note);
    }
    if (explicit.protagonist === "bikin-sendiri") options.append(note);
    syncNote();
    fields.append(options, ...creatorTextField("title", t("Judul (opsional)"), 100));
  } else {
    const hint = node("p", guided ? t("Kasih genre atau premis. Satu kalimat cukup.")
      : t("Lu bisa tempel premis, aturan dunia, dan karakter. Pengaturan eksplisit seperti tone: gelap atau rating: pg13 dipakai."), "creator-help");
    hint.id = "creator-help";
    const [label, field] = creatorTextField(guided ? "premise" : "prompt", guided ? t("Premis") : t("Prompt cerita"), 32000, guided ? 4 : 9);
    field.required = true;
    field.setAttribute("aria-describedby", hint.id);
    fields.append(hint, label, field);
    if (guided) {
      const starters = node("div", undefined, "creator-suggestions");
      for (const [name, example] of premiseStarters) {
        const button = node("button", t(name));
        button.type = "button";
        button.addEventListener("click", () => {
          field.value = t(example);
          field.dispatchEvent(new Event("input"));
          field.focus();
        });
        starters.append(button);
      }
      fields.append(starters);
    }
  }

  $("creator-agent-row").hidden = !last;
  $("creator-agent").required = last;
  if (last) {
    renderModelPicker("creator-");
    void loadAgentModels(modelAgent("creator-"));
  }
  $("creator-next").textContent = last ? t("Mulai") : t("Lanjut");
  $("creator-progress").hidden = !guided;
  const meter = $("creator-meter");
  meter.max = 2;
  const next = creatorIndex + 1;
  $("creator-step-label").textContent = t("{0} dari 2", next);
  question.focus({ preventScroll: true });
  creatorDialog.scrollTop = 0;
  const gsap = window.gsap;
  if (direction && gsap && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    gsap.fromTo(fields, { opacity: .55, x: direction * 13 }, {
      opacity: 1, x: 0, duration: .24, ease: "power2.out", overwrite: true, clearProps: "opacity,transform"
    });
    if (guided) gsap.to(meter, { value: next, duration: .27, ease: "power2.out", overwrite: true });
  } else {
    gsap?.killTweensOf(meter);
    meter.value = next;
  }
}

$("library-new").addEventListener("click", openCreator);
$("studio-new").addEventListener("click", openCreator);
for (const mode of ["guided", "prompt"]) {
  $("creator-" + mode).addEventListener("click", () => {
    creatorMode = mode;
    renderCreator(1);
  });
}
$("creator-back").addEventListener("click", () => {
  if (creatorMode === "guided" && creatorIndex > 0) creatorIndex--;
  else creatorMode = undefined;
  renderCreator(-1);
});
creatorDialog.addEventListener("cancel", event => {
  if (busy) event.preventDefault();
});
async function copyFreebuffPrompt() {
  const field = $("freebuff-prompt");
  try {
    await navigator.clipboard.writeText(field.value);
    status("freebuff-copy-status", t("Prompt disalin."));
  } catch {
    field.focus();
    field.select();
    status("freebuff-copy-status", t("Salin teks yang sudah dipilih."), true);
  }
}
if ("CommandEvent" in window) {
  $("freebuff-prompt").addEventListener("command", event => {
    if (event.command === "--copy") copyFreebuffPrompt();
  });
} else {
  $("freebuff-copy").addEventListener("click", copyFreebuffPrompt);
}
$("freebuff-cancel").addEventListener("click", () => {
  clearFreebuffJob();
  $("agents").focus();
});
freebuffForm.addEventListener("submit", async event => {
  event.preventDefault();
  if (!freebuffJob) return;
  const { path, payload, locale } = freebuffJob;
  const freebuffResponse = $("freebuff-response").value;
  await work("freebuff-status", t("Memvalidasi balasan…"), () => submitAgentRequest(path, { ...payload, freebuffResponse }, locale));
});
drawer.addEventListener("close", () => {
  drawerTrigger.setAttribute("aria-expanded", "false");
});
$("app-language").addEventListener("change", event => {
  const locale = event.target.value;
  localStorage.setItem("panggung-language", locale);
  applyLanguage(locale);
  status("drawer-status");
  renderLimitSource();
  if (current) render(!$("recap").hidden);
  else if (catalog) void renderDashboard();
});
$("agents").addEventListener("change", event => {
  selectedAgent = event.target.value;
  localStorage.setItem("story-agent", selectedAgent);
  renderAgent();
  status("drawer-status", t("{0} dipilih untuk giliran berikutnya.", currentAgent().name));
});
$("creator-agent").addEventListener("change", () => {
  renderModelPicker("creator-");
  void loadAgentModels(modelAgent("creator-"));
});
for (const prefix of ["", "design-", "creator-"]) {
  const storagePrefix = prefix === "design-" ? prefix : "";
  $(prefix + "models").addEventListener("change", event => {
    const agent = modelAgent(prefix);
    const value = event.target.value;
    if (value === manualModel) customModelAgents.add(storagePrefix + agent);
    else {
      customModelAgents.delete(storagePrefix + agent);
      localStorage.setItem(storagePrefix + "story-model-" + agent, value);
    }
    renderModelPicker(prefix);
    if (value === manualModel) $(prefix + "custom-model").focus();
  });
  $(prefix + "custom-model").addEventListener("input", event => {
    const agent = modelAgent(prefix);
    localStorage.setItem(storagePrefix + "story-model-" + agent, event.target.value.trim());
  });
}
$("design-agents").addEventListener("change", event => {
  designAgent = event.target.value;
  syncDesignLoading();
  localStorage.setItem("design-agent", designAgent);
  status("design-status");
  renderDesigner();
  if (current) {
    renderPanels();
    void requestDesign(designAgent !== "freebuff" && !!current.design);
  }
});
$("design-now").addEventListener("click", () => requestDesign(true));
$("stories").addEventListener("change", event => {
  const id = event.target.value;
  if (id) location.assign(storyHref(id));
});
actionForm.addEventListener("submit", event => {
  event.preventDefault();
  advance({ text: $("action").value });
});
createForm.addEventListener("submit", async event => {
  event.preventDefault();
  const guided = creatorMode === "guided";
  const field = createForm.elements.namedItem(guided ? "premise" : "prompt");
  if (field && !field.value.trim()) {
    field.setCustomValidity(t("Isi premis dulu."));
    field.reportValidity();
    return;
  }
  if (field) creatorDraft[field.name] = field.value;
  if (guided && creatorIndex === 0) {
    creatorIndex = 1;
    renderCreator(1);
    return;
  }
  selectedAgent = $("creator-agent").value;
  localStorage.setItem("story-agent", selectedAgent);
  const premise = (guided ? creatorDraft.premise : creatorDraft.prompt).trim();
  const brief = Object.fromEntries(Object.entries(briefOptions).map(([key, values]) =>
    [key, guided ? creatorDraft[key] ?? values[0] : values[0]]));
  if (guided) {
    const explicit = promptSettings(premise);
    if ((explicit.protagonist ?? brief.protagonist) === "bikin-sendiri" && creatorDraft.protagonistNote?.trim()) {
      brief.protagonistNote = creatorDraft.protagonistNote.trim();
    }
  }
  const payload = {
    title: guided ? creatorDraft.title?.trim() || undefined : undefined,
    premise, brief, agent: selectedAgent, model: selectedModel()
  };
  await work("creator-status", t("Menulis dunia dan pembuka…"), () => submitAgentRequest("/api/stories", payload));
});
async function loadPage() {
  const page = location.search;
  try {
    const entries = await api("/api/stories");
    if (location.search !== page) return;
    catalog = entries;
    const id = new URLSearchParams(page).get("story");
    const story = id ? await api(storyPath(id)) : undefined;
    if (location.search !== page) return;
    status("main-status");
    if (story) openStory(story, true);
    else {
      clearFreebuffJob();
      current = undefined;
      renderDashboard();
    }
  } catch (error) {
    if (location.search !== page) return;
    if (catalog) {
      current = undefined;
      renderDashboard();
    }
    status("main-status", error.message, true);
  }
}
window.addEventListener("popstate", () => {
  syncDesignLoading();
  bookshelf?.reset();
  if (new URLSearchParams(location.search).get("story") !== (current?.id ?? null)) loadPage();
});
window.addEventListener("pageshow", event => {
  if (event.persisted && !$("dashboard").hidden) loadPage();
});
loadPage();
