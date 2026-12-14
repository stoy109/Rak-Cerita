import { translate } from "./i18n.js";
import { responseBody } from "./api.js";

const session = {
  catalog: undefined,
  current: undefined,
  busy: false,
  freebuffJob: undefined,
  selectedAgent: localStorage.getItem("story-agent"),
  designAgent: localStorage.getItem("design-agent") || "",
  creatorMode: undefined,
  creatorIndex: 0,
  disposeSceneFrame: undefined
};

const $ = (id) => document.getElementById(id);
const drawer = $("drawer");
const notesDialog = $("notes-dialog");
const storyLogDialog = $("story-log-dialog");
const creatorDialog = $("story-creator");
const actionForm = $("action-form");
const createForm = $("create-form");
const freebuffForm = $("freebuff-form");
const undoButton = $("undo-turn");
const undoDialog = $("undo-turn-dialog");
const briefLabels = {
  pacing: ["Tempo", "Seimbang", "Slow burn", "Sat-set"],
  genre: ["Genre", "Ikuti premis", "Fantasi", "Misteri", "Horor", "Fiksi ilmiah", "Petualangan", "Romansa", "Drama"],
  tone: ["Suasana", "Seimbang + misteri", "Komedi", "Gelap"],
  protagonist: ["Protagonis", "Biar AI pilih", "Diri sendiri", "Karakter custom"],
  difficulty: ["Kesulitan", "Normal · gagal ada harganya", "Santai", "Hardcore · risiko permanen"],
  rating: ["Rating", "PG-13", "Semua umur", "Dewasa"]
};
const creatorDraft = {};
const storyPath = (id) => "/api/stories/" + encodeURIComponent(id);
const storyHref = (id) => "/?story=" + encodeURIComponent(id);
const language = () => document.documentElement.lang;
const t = (text, ...values) => translate(language(), text, ...values);
const storyLanguage = () => session.current.state.settings?.language ?? (session.current.id === "peron-nol" ? "id" : "");
const dateFormats = Object.fromEntries(
  ["id", "en"].map((locale) => [
    locale,
    {
      collection: new Intl.DateTimeFormat(locale, { day: "numeric", month: "short" }),
      recovery: new Intl.DateTimeFormat(locale, { dateStyle: "long", timeStyle: "short" }),
      limit: new Intl.DateTimeFormat(locale, {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
        timeZoneName: "short"
      })
    }
  ])
);

// Capture the static interface before any story or provider content is inserted.
const staticText = [];
const textWalker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
for (let item; (item = textWalker.nextNode());) {
  const source = item.data.trim();
  if (source && translate("en", source) !== source) staticText.push([item, item.data, source]);
}
const staticAttributes = [...document.querySelectorAll("[aria-label], [placeholder]")].flatMap((element) =>
  ["aria-label", "placeholder"].flatMap((name) => {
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
  if (id === "main-status" || id === "recovery-status") {
    $(id.replace("status", "retry")).hidden = !error;
    target.classList.toggle("banner", error);
    target.dataset.tone = "danger";
  }
}

async function api(url, payload, locale = language(), signal) {
  const headers = { "accept-language": locale };
  const options = { headers, signal };
  if (payload !== undefined) {
    options.method = "POST";
    headers["content-type"] = "application/json";
    options.body = JSON.stringify(payload);
  }
  const response = await fetch(url, options);
  return responseBody(response, locale);
}

function icon(name, large = false) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  svg.setAttribute("class", large ? "icon icon-lg" : "icon");
  svg.setAttribute("aria-hidden", "true");
  const use = document.createElementNS(svg.namespaceURI, "use");
  use.setAttribute("href", "#i-" + name);
  svg.append(use);
  return svg;
}

export {
  node,
  t,
  status,
  storyLanguage,
  session,
  $,
  briefLabels,
  language,
  drawer,
  creatorDialog,
  api,
  actionForm,
  undoButton,
  storyHref,
  dateFormats,
  icon,
  notesDialog,
  storyLogDialog,
  storyPath,
  createForm,
  undoDialog,
  freebuffForm,
  creatorDraft,
  applyLanguage
};
