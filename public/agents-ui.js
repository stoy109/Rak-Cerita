import {
  session,
  $,
  t,
  status,
  drawer,
  creatorDialog,
  api,
  actionForm,
  undoButton,
  node,
  language,
  dateFormats,
  freebuffForm,
  applyLanguage
} from "./ui.js";
import { designJob, syncDesignLoading, requestDesign } from "./design-ui.js";
import { clearFreebuffJob, work, submitAgentRequest } from "./reader.js";
import { render, renderPanels } from "./reader-render.js";
import { renderDashboard } from "./library.js";
import { syncCreator } from "./creator.js";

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
    links: [
      ["Usage Claude", "https://claude.ai/settings/usage"],
      ["Limit API", "https://platform.claude.com/settings/limits"]
    ]
  },
  opencode: {
    help: "Limit mengikuti provider model. Kalau pakai OpenCode Go atau Zen, cek Console. Untuk provider lain, buka dashboard providernya.",
    links: [["OpenCode Console", "https://opencode.ai/console"]]
  },
  cursor: {
    live: true,
    help: "Auto dan Composer memakai kuota Cursor. Cek kategori Grok di dashboard sesuai paket lu.",
    links: [["Usage Cursor", "https://cursor.com/dashboard/usage"]]
  },
  freebuff: {
    help: "Jalankan /usage di Freebuff untuk lihat jatah jam harian dan saldo. Kalau pakai provider sendiri, cek limit di provider itu.",
    links: [["Usage Freebuff", "https://freebuff.com/?settings=usage"]]
  }
};
const manualModel = "__custom__";

function currentAgent() {
  return session.catalog?.agents.find((agent) => agent.id === session.selectedAgent);
}

function supportsModel(agent = session.selectedAgent) {
  return !!agent && agent !== "demo" && agent !== "freebuff";
}

function selectedModel(agent = session.selectedAgent, prefix = "") {
  return supportsModel(agent) ? localStorage.getItem(prefix + "story-model-" + agent) || undefined : undefined;
}

function modelAgent(prefix) {
  if (prefix === "creator-") return $("creator-agent").value;
  return prefix === "design-" ? session.designAgent : session.selectedAgent;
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
  const custom = customModelAgents.has(storagePrefix + agent) || (!!model && !models.some((option) => option.id === model));
  const select = $(prefix + "models");
  select.replaceChildren(
    new Option(t("Default CLI"), ""),
    ...models.map((option) => new Option(option.name, option.id)),
    new Option(t("Masukkan ID model…"), manualModel)
  );
  select.value = custom ? manualModel : (model ?? "");
  $(prefix + "custom-model-field").hidden = !custom;
  $(prefix + "custom-model").value = custom ? (model ?? "") : "";
  status(
    prefix + "model-status",
    result?.loading
      ? t("Memuat daftar model…")
      : result?.error
        ? t("Daftar model belum bisa dimuat. Default CLI dan ID manual tetap tersedia.")
        : ""
  );
}

async function loadAgentModels(agent = session.selectedAgent) {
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
  const options = session.catalog.agents.filter((agent) => agent.id !== "demo");
  select.replaceChildren(
    new Option(t("Nonaktif"), ""),
    ...options.map((agent) => {
      const option = new Option(agent.name + (agent.available ? "" : t(" (belum terpasang)")), agent.id);
      option.disabled = !agent.available;
      return option;
    })
  );
  if (!options.some((agent) => agent.id === session.designAgent && agent.available)) session.designAgent = "";
  select.value = session.designAgent;
  $("design-now").disabled = !session.current || !session.designAgent || !!designJob || session.busy || !!session.freebuffJob;
  $("design-help").textContent = !session.designAgent ? t("Pilih agent visual dulu.") : designJob ? t("Lagi jalan…") : "";
  $("design-redo").hidden = !session.designAgent;
  $("design-redo").disabled = $("design-now").disabled;
  renderModelPicker("design-");
  void loadAgentModels(session.designAgent);
}

function renderAgent() {
  if (!session.catalog) return;
  const hasDemo = !session.current || session.current.id === "peron-nol";
  const available = session.catalog.agents.filter((agent) => agent.available && (hasDemo || agent.id !== "demo"));
  if (!available.some((agent) => agent.id === session.selectedAgent)) {
    session.selectedAgent = (hasDemo ? available.find((agent) => agent.id === "demo") : available[0])?.id;
  }
  const select = $("agents");
  select.replaceChildren(
    ...session.catalog.agents
      .filter((agent) => hasDemo || agent.id !== "demo")
      .map((agent) => {
        const option = new Option(agent.name + (agent.available ? "" : t(" (belum terpasang)")), agent.id);
        option.disabled = !agent.available;
        return option;
      })
  );
  select.value = session.selectedAgent ?? "";
  select.disabled = !available.length;
  $("agent-help").textContent =
    session.selectedAgent === "demo"
      ? t("Demo bisa dimainkan dari pilihan. Pilih agent CLI untuk aksi bebas atau cerita baru.")
      : session.selectedAgent === "freebuff"
        ? t("Pilih model lewat /model di terminal Freebuff. Studio menyiapkan prompt dan menerima balasan.")
        : session.selectedAgent
          ? t("Agent menerima world bible dan state cerita aktif. Pergantian berlaku pada giliran berikutnya.")
          : t("Pasang salah satu CLI pencerita di PATH server untuk melanjutkan.");
  renderModelPicker();
  loadAgentModels();
  renderDesigner();
  if (!session.current) return;
  const demoComplete = session.selectedAgent === "demo" && session.current.state.turn >= 2;
  $("agent-note").textContent = demoComplete
    ? t("Demo selesai. Ganti ke agent CLI lewat Studio untuk meneruskan adegan.")
    : session.selectedAgent === "demo"
      ? t("Mode demo. Untuk menulis aksi sendiri, pilih agent CLI di Studio.")
      : !session.selectedAgent
        ? t("Pilih agent yang tersedia di Studio.")
        : "";
  const processing = !$("turn-processing").hidden;
  $("choices").hidden = processing;
  $("confirm-copy").hidden = processing || !session.current.pending;
  if ($("pace-control")) {
    $("pace-control").disabled = session.busy || processing;
    $("pace-control").setAttribute("aria-busy", String(session.busy || processing));
  }
  actionForm.hidden = processing || !session.selectedAgent || session.selectedAgent === "demo" || !!session.current.pending;
  undoButton.hidden = processing || !session.current.canRollback;
  undoButton.disabled = session.busy;
  $("open-story-log").disabled = false;
  $("choices")
    .querySelectorAll("button")
    .forEach((button) => {
      button.disabled = session.busy || (!button.dataset.cancel && (!session.selectedAgent || !!demoComplete));
    });
}

function renderStoryPicker() {
  const options = session.catalog.stories.map((story) => new Option(story.title, story.id));
  if (!session.current) options.unshift(new Option(t("Pilih cerita"), ""));
  $("stories").replaceChildren(...options);
  $("stories").value = session.current?.id ?? "";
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
  $("limit-source").replaceChildren(
    ...(source.command ? [node("code", source.command)] : []),
    ...source.links.map(([name, url]) => {
      const link = node("a", t(name));
      link.href = url;
      link.target = "_blank";
      link.rel = "noopener noreferrer";
      return link;
    })
  );
  renderLimits();
}

function renderLimits() {
  const agent = limitSelect.value;
  const source = limitSources[agent];
  const available = agent === "cursor" || session.catalog.agents.find((item) => item.id === agent)?.available;
  const result = limitResults.get(language() + ":" + agent);
  for (const input of cursorInputs) input.disabled = !!result?.loading;
  limitButton.disabled = !available || !!result?.loading;
  limitButton.setAttribute("aria-busy", String(!!result?.loading));
  limitButton.setAttribute("aria-disabled", String(!!result?.loading || !available));
  limitButton.textContent = result?.groups?.length ? t("Cek lagi") : t("Cek limit");
  status(
    "limit-status",
    result?.loading
      ? t("Mengecek limit…")
      : result?.groups?.length
        ? t("Dicek {0}", dateFormats[language()].limit.format(new Date(result.checkedAt)))
        : result?.error
          ? t("Limit belum bisa dibaca. Cek di sumber resmi.")
          : source.live && !available
            ? t("CLI belum terpasang di server.")
            : "",
    !!result?.error
  );
  const cursor = agent === "cursor";
  $("cursor-manual").hidden = !cursor;
  if (cursor && result?.error) status("limit-status", t("Data otomatis belum tersedia. Cek CodexBar atau isi dari dashboard."));
  const groups = result?.groups ?? (cursor ? manualCursorGroups() : []);
  $("limit-results").replaceChildren(
    ...groups.map((group) => {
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
        const percent = limit.value.match(/^(\d+(?:[.,]\d+)?)\s*%/);
        if (percent) {
          const bar = node("progress");
          bar.max = 100;
          bar.value = Number(percent[1].replace(",", "."));
          bar.className = "limit-bar";
          bar.style.setProperty(
            "--rose",
            bar.value >= 90 ? "var(--clock-high)" : bar.value >= 70 ? "var(--clock-mid)" : "var(--clock-low)"
          );
          bar.setAttribute("aria-label", limit.label);
          value.append(bar);
        }
        row.append(node("dt", limit.label), value);
        list.append(row);
      }
      section.append(node("h4", group.name), list);
      return section;
    })
  );
}

const cursorInputs = [$("cursor-auto"), $("cursor-api")];
function manualCursorGroups() {
  return cursorInputs.map((input, index) => {
    const value = input.valueAsNumber;
    const known = Number.isFinite(value) && input.validity.valid;
    return {
      name: index ? t("API · Pihak ketiga") : "Cursor · Auto / Composer",
      limits: [{
        label: known ? t("Input manual") : index ? "Claude, GPT, Gemini" : "Auto, Composer",
        value: known ? t("{0}% terpakai", value.toLocaleString(language())) : t("Belum ada data")
      }]
    };
  });
}
for (const input of cursorInputs) input.addEventListener("input", () => {
  for (const key of limitResults.keys()) if (key.endsWith(":cursor")) limitResults.delete(key);
  renderLimits();
});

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
    if (agent === "cursor" && result.groups.length) {
      for (const input of cursorInputs) input.value = "";
      $("cursor-manual").open = false;
    }
    limitResults.set(key, result.groups.length ? result : { error: true });
  } catch {
    limitResults.set(key, { error: true });
  }
  if (limitSelect.value === agent && language() === locale) renderLimits();
});
const tabs = [...$("drawer-tabs").children];
function selectTab(tab) {
  for (const button of tabs) {
    button.setAttribute("aria-selected", String(tab === button));
    button.tabIndex = tab === button ? 0 : -1;
    $(button.getAttribute("aria-controls")).hidden = tab !== button;
  }
  tab.focus();
}
tabs.forEach((tab, i) => {
  tab.onclick = () => selectTab(tab);
  tab.onkeydown = (event) => {
    const index = { ArrowLeft: (i + 3) % 4, ArrowRight: (i + 1) % 4, Home: 0, End: 3 }[event.key];
    if (index !== undefined) {
      event.preventDefault();
      selectTab(tabs[index]);
    }
  };
});

function openDrawer() {
  if (!session.catalog) return;
  const limitsAgent = limitSelect.value;
  const agents = session.catalog.agents.filter((agent) => Object.hasOwn(limitSources, agent.id));
  limitSelect.replaceChildren(...agents.map((agent) => new Option(agent.name, agent.id)));
  limitSelect.value =
    limitsAgent ||
    (agents.some((agent) => agent.id === session.selectedAgent)
      ? session.selectedAgent
      : (agents.find((agent) => agent.available && limitSources[agent.id].live)?.id ?? agents[0]?.id ?? ""));
  renderLimitSource();
  drawer.showModal();
  drawerTrigger.setAttribute("aria-expanded", "true");
  for (const agent of [session.selectedAgent, session.designAgent]) {
    if (modelLists.get(agent)?.error) modelLists.delete(agent);
    void loadAgentModels(agent);
  }
}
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
  $("freebuff-prompt").addEventListener("command", (event) => {
    if (event.command === "--copy") copyFreebuffPrompt();
  });
} else {
  $("freebuff-copy").addEventListener("click", copyFreebuffPrompt);
}
$("freebuff-cancel").addEventListener("click", () => {
  clearFreebuffJob();
  $("agents").focus();
});
freebuffForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  if (!session.freebuffJob) return;
  const { path, payload, locale } = session.freebuffJob;
  const freebuffResponse = $("freebuff-response").value;
  await work("freebuff-status", t("Memvalidasi balasan…"), () =>
    submitAgentRequest(path, { ...payload, freebuffResponse }, locale)
  );
});
drawer.addEventListener("close", () => {
  drawerTrigger.setAttribute("aria-expanded", "false");
});
$("app-language").addEventListener("change", (event) => {
  const locale = event.target.value;
  localStorage.setItem("panggung-language", locale);
  applyLanguage(locale);
  status("drawer-status");
  renderLimitSource();
  if (session.current) render(!$("recap").hidden);
  else if (session.catalog) void renderDashboard();
});
$("agents").addEventListener("change", (event) => {
  session.selectedAgent = event.target.value;
  localStorage.setItem("story-agent", session.selectedAgent);
  renderAgent();
  status("drawer-status", t("{0} dipilih untuk giliran berikutnya.", currentAgent().name));
});
$("creator-agent").addEventListener("change", () => {
  syncCreator();
  renderModelPicker("creator-");
  void loadAgentModels(modelAgent("creator-"));
});
for (const prefix of ["", "design-", "creator-"]) {
  const storagePrefix = prefix === "design-" ? prefix : "";
  $(prefix + "models").addEventListener("change", (event) => {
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
  $(prefix + "custom-model").addEventListener("input", (event) => {
    const agent = modelAgent(prefix);
    localStorage.setItem(storagePrefix + "story-model-" + agent, event.target.value.trim());
  });
}
$("design-agents").addEventListener("change", (event) => {
  session.designAgent = event.target.value;
  syncDesignLoading();
  localStorage.setItem("design-agent", session.designAgent);
  status("design-status");
  renderDesigner();
  if (session.current) {
    renderPanels();
    void requestDesign(session.designAgent !== "freebuff" && !!session.current.design);
  }
});
$("design-now").addEventListener("click", () => requestDesign(true));

export {
  renderStoryPicker,
  renderAgent,
  currentAgent,
  selectedModel,
  openDrawer,
  drawerTrigger,
  renderModelPicker,
  loadAgentModels,
  modelAgent
};
