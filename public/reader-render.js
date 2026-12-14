import { node, t, status, storyLanguage, session, $, briefLabels, language, icon } from "./ui.js";
import { briefOptions } from "./story-brief.js";
import { characterLabels, descriptions } from "./creator.js";
import { buildRecap } from "./story-recap.js";
import { syncDesignLoading } from "./design-ui.js";
import { advance } from "./reader.js";
import { renderStoryPicker, renderAgent } from "./agents-ui.js";

let sceneMotion;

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
    const loud =
      /^\s*(?:teriak|jerit|bentak|pekik)(?:nya)?\b/iu.test(after) ||
      /\b(?:teriak|jerit|bentak|pekik)(?:nya)?(?:\s+[^.!?…,:"“]{1,24})?[:,]\s*$/iu.test(before);
    const attributed =
      /^\s*(?:kata|ujar|bisik|tanya|jawab|seru|sahut)(?:nya)?\b/iu.test(after) ||
      /\b(?:kata|ujar|bisik|tanya|jawab|seru|sahut)(?:nya)?(?:\s+[^.!?…,:"“]{1,24})?[:,]\s*$/iu.test(before);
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
const timeOfDay =
  /\b(fajar|subuh|pagi|dawn|sunrise|morning|siang|midday|daylight|afternoon|sore|senja|dusk|sunset|evening|dini hari|tengah malam|malam|midnight|night)\b/iu;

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
  frame.addEventListener(
    "load",
    () => {
      const styles = getComputedStyle(container);
      const palette = Object.fromEntries(
        [
          ["--scene-bg", "--ground"],
          ["--scene-text", "--text"],
          ["--scene-blood", "--blood"],
          ["--scene-accent", "--rose"]
        ].map(([name, from]) => [name, styles.getPropertyValue(from).trim()])
      );
      frame.contentWindow.postMessage(
        {
          type: "scene-design",
          design,
          palette,
          viewport: viewportHeight(),
          language: storyLanguage(),
          beats: beats.map((beat) => ({ kind: beat.type, direction: beat.direction, markup: renderBeat(beat).outerHTML }))
        },
        "*",
        [channel.port2]
      );
    },
    { once: true, signal: listeners.signal }
  );
  window.addEventListener("resize", () => channel.port1.postMessage({ type: "viewport", height: viewportHeight() }), {
    signal: listeners.signal
  });
  frame.src = "/scene-frame.html";
  container.replaceChildren(fallback, frame);
  return close;
}

function renderPanels() {
  session.disposeSceneFrame?.();
  session.disposeSceneFrame = undefined;
  const { scene, id } = session.current;
  const selectedDesign = session.designAgent ? session.current.design : undefined;
  const htmlDesign = typeof selectedDesign?.html === "string" ? selectedDesign : undefined;
  const design = htmlDesign ? undefined : selectedDesign;
  const byBeat = new Map(design?.beats.map((item) => [item.beat, item]));
  const first = scene.beats.find((beat) => beat.type !== "spacer");
  const base =
    selectedDesign?.theme ||
    (sceneThemes.includes(scene.theme) && scene.theme) ||
    inferSceneTheme(scene.location) ||
    inferSceneTheme(scene.title) ||
    (sceneThemes.includes(first?.theme) && first.theme) ||
    (first?.type === "narration" && paragraphTheme(first.text)) ||
    "night";
  let theme = base;
  let environment = design?.environment || "none";
  let drowsy = design?.drowsy ?? false;
  const panels = scene.beats.flatMap((beat, index) => {
    const visual = byBeat.get(index);
    const explicit = sceneThemes.includes(visual?.theme ?? beat.theme);
    if (explicit) theme = visual?.theme ?? beat.theme;
    environment = visual?.environment ?? environment;
    drowsy = visual?.drowsy ?? drowsy;
    const presentation =
      visual?.presentation?.startsWith("phone-") &&
      (beat.type !== "message" || visual.presentation !== "phone-" + beat.direction)
        ? undefined
        : visual?.presentation;
    const styling = () => ({ theme, environment, drowsy, motion: visual?.motion, presentation, pause: visual?.pause });
    if (scene.prose || design) return [{ ...beat, ...styling() }];
    if (beat.type === "narration") {
      return beat.text.split(/\n\s*\n/u).flatMap((paragraph, index) => {
        if (!explicit || index > 0) theme = paragraphTheme(paragraph) ?? theme;
        return narrationPanels(paragraph).map((panel) => ({ ...panel, ...styling() }));
      });
    }
    if (beat.type === "dialogue" || beat.type === "thought") {
      return splitPanelText(beat.text).map((text) => ({ ...beat, text, ...styling() }));
    }
    return [{ ...beat, ...styling() }];
  });
  if (!design && !scene.prose && panels.length >= 5 && !panels.some((beat) => beat.type === "spacer")) {
    const reveal = panels.findIndex((beat, index) => index > 0 && ["shout", "entrance", "bleed"].includes(beat.type));
    const at = reveal > 0 ? reveal : Math.floor(panels.length / 2);
    const before = panels[at - 1];
    if (!panels[at].presentation?.startsWith("phone-") || !before.presentation?.startsWith("phone-")) {
      panels.splice(at, 0, {
        type: "spacer",
        size: "short",
        theme: before.theme,
        environment: before.environment,
        drowsy: before.drowsy
      });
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
  if (htmlDesign) session.disposeSceneFrame = mountSceneFrame($("beats"), htmlDesign, scene.beats);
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
      gsap.fromTo(
        panel,
        { opacity: 0.78, x: floating ? 0 : -9, y: floating ? 18 : 0 },
        {
          opacity: 1,
          x: 0,
          y: 0,
          duration: floating ? 0.75 : 0.4,
          ease: "power2.out",
          scrollTrigger: { trigger: panel, start: "top 90%", once: true },
          clearProps: "opacity,transform"
        }
      );
    }
    for (const fade of $("beats").querySelectorAll(".theme-fade")) {
      gsap.fromTo(
        fade.firstElementChild,
        { opacity: 0 },
        {
          opacity: 1,
          ease: "none",
          scrollTrigger: { trigger: fade, start: "top 86%", end: "bottom 36%", scrub: 0.35 }
        }
      );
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
  const s = session.current.state;
  return [
    [t("Urusan terbuka"), s.threads],
    [t("Kondisi"), s.stats],
    [t("Inventaris"), s.inventory],
    [t("Relasi"), s.relationships],
    [t("Fakta"), s.flags]
  ];
}

const paceLabel = (key) => t(briefLabels.pacing[briefOptions.pacing.indexOf(key ?? "seimbang") + 1]);

function clockRow(clock) {
  const row = node("div", undefined, "clock");
  const { value, max, name } = clock;
  const full = value === max;
  const near = value === max - 1;
  row.dataset.level = full ? "full" : near || value / max >= 0.75 ? "high" : value / max >= 0.5 ? "mid" : "low";
  const label = node("p", undefined, "clock-label");
  label.append(node("span", name), node("span", value + "/" + max));
  if (full || near) label.firstChild.append(" · " + (full ? t("Penuh") : t("Hampir penuh")));
  const bar = node("div", undefined, "meter");
  bar.setAttribute("role", "meter");
  bar.setAttribute("aria-label", name);
  bar.setAttribute(
    "aria-valuetext",
    t("{0} dari {1}", value, max) + (full ? " · " + t("Penuh") : near ? " · " + t("Hampir penuh") : "")
  );
  for (const [suffix, n] of [
    ["min", 0],
    ["max", max],
    ["now", value]
  ])
    bar.setAttribute("aria-value" + suffix, n);
  for (let i = 0; i < Math.min(max, 24); i++) {
    const tick = node("i");
    tick.setAttribute("aria-hidden", "true");
    tick.toggleAttribute("data-on", i < value);
    bar.append(tick);
  }
  row.append(label, bar);
  return row;
}

function renderState(showRecap) {
  const { state, scene } = session.current;
  const sheet = $("state-data");
  const clockSection = node("section", undefined, "state-section");
  clockSection.append(node("h3", t("Tekanan")));
  clockSection.append(...state.clocks.map(clockRow));
  const alert = state.clocks.some((c) => c.value >= c.max - 1);
  $("open-notes").toggleAttribute("data-alert", alert);
  $("open-notes").setAttribute("aria-label", t("Catatan cerita") + (alert ? " · " + t("Ada tekanan hampir penuh") : ""));
  if (!state.clocks.length) clockSection.append(node("p", t("Belum ada tekanan aktif.")));
  const pace = state.settings?.pacing ?? "seimbang";
  const summary = node("div", t("Giliran {0}", state.turn), "state-summary");
  const badge = node("span", paceLabel(pace), "tempo-badge");
  badge.dataset.pace = pace;
  badge.prepend(icon("tempo-" + { seimbang: "balanced", "sat-set": "fast", "slow-burn": "slow" }[pace]));
  summary.append(badge);
  sheet.replaceChildren(summary, clockSection);
  const demo = session.current.id === "peron-nol";
  document.querySelector('[data-command="pace"]').hidden = demo;
  $("pace-options").hidden = true;
  document.querySelector('[data-command="pace"]').setAttribute("aria-expanded", "false");
  if (!demo) {
    const control = node("fieldset", undefined, "state-section pace-control");
    control.id = "pace-control";
    const cards = node("div", undefined, "creator-cards");
    cards.dataset.variant = "segmented";
    for (const button of $("pace-options").children) {
      const key = button.dataset.pace;
      button.setAttribute("aria-pressed", String(key === pace));
      const radio = node("input");
      radio.id = "state-pace-" + key;
      radio.type = "radio";
      radio.name = "state-pace";
      radio.value = key;
      radio.checked = key === pace;
      radio.onchange = () => advance({ text: "pace: " + key });
      const label = node("label");
      label.append(radio, node("span", paceLabel(key)));
      cards.append(label);
    }
    const feedback = node("p", undefined, "status");
    feedback.id = "pace-status";
    feedback.setAttribute("role", "status");
    const description = node("p", t(descriptions.pacing[briefOptions.pacing.indexOf(pace)]), "field-hint");
    description.id = "pace-desc";
    control.append(node("legend", t("Tempo cerita")), cards, description, feedback);
    sheet.append(control);
  }
  function group(title, body) {
    const section = node("details", undefined, "state-section");
    const heading = node("summary", title);
    heading.prepend(icon("chevron-down"));
    section.append(heading, body);
    sheet.append(section);
    return section;
  }
  for (const [label, items] of stateGroups()) {
    if (!items.length) continue;
    let body = list(items);
    if (label === t("Kondisi") || label === t("Inventaris")) {
      body = node("div");
      body.append(...items.map((item) => node("span", item, "stat-chip chip")));
    } else if (label === t("Relasi")) {
      body = node("dl");
      for (const item of items) {
        const [name, ...rest] = item.split(": ");
        body.append(node("dt", name), node("dd", rest.join(": ")));
      }
    }
    body.lang = storyLanguage();
    group(label + " (" + items.length + ")", body).open = label === t("Urusan terbuka");
  }
  if (state.settings?.character) {
    const body = node("dl");
    for (const [key, value] of Object.entries(state.settings.character)) {
      if (!value || !characterLabels[key]) continue;
      const dd = node("dd", value);
      dd.lang = storyLanguage();
      body.append(node("dt", t(characterLabels[key])), dd);
    }
    if (body.childElementCount) group(t("Tokoh utama"), body).id = "state-character";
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

function render(showRecap = false) {
  const { id, title, scene, pending, state } = session.current;
  document.title = t("{0} | Panggung Cerita", title);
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
  if (pending) confirmation.prepend(icon("alert"));
  choices.replaceChildren();
  if (pending) {
    for (const [label, confirm] of [
      [t("Teruskan"), true],
      [t("Kembali"), false]
    ]) {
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
      button.setAttribute("aria-keyshortcuts", String(index + 1));
      button.addEventListener("click", () => advance({ choice: index }));
      choices.append(button);
    }
  }
  renderStoryPicker();
  renderAgent();
}

export { paceLabel, render, clockRow, list, renderState, renderPanels };
