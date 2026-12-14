import { session, $, t, creatorDialog, node, icon, creatorDraft, status, api, briefLabels, createForm } from "./ui.js";
import { selectedModel, renderModelPicker, loadAgentModels, modelAgent } from "./agents-ui.js";
import { promptSettings, briefOptions, customValue, characterLimits, briefTextMaxLength } from "./story-brief.js";
import { timer, work, submitAgentRequest } from "./reader.js";

const premiseStarters = [
  ["Misteri urban", "Kota modern yang menyembunyikan aturan gaib."],
  ["Fantasi", "Kepulauan terapung. Setiap sihir membawa harga."],
  ["Fiksi ilmiah", "Stasiun jauh dari Bumi menangkap sinyal yang mustahil."]
];

function openCreator() {
  if (!session.catalog || session.busy) return;
  const select = $("creator-agent");
  const available = session.catalog.agents.filter((agent) => agent.available && agent.id !== "demo");
  select.replaceChildren(
    ...(available.length
      ? available.map((agent) => new Option(agent.name, agent.id))
      : [new Option(t("Belum ada CLI terpasang"), "")])
  );
  select.value = available.some((agent) => agent.id === session.selectedAgent)
    ? session.selectedAgent
    : (available[0]?.id ?? "");
  session.creatorMode = undefined;
  session.creatorIndex = 0;
  creatorDialog.showModal();
  renderCreator();
}

const characterLabels = {
  name: "Nama",
  role: "Peran / latar",
  trait: "Ciri khas / kemampuan",
  flaw: "Kelemahan / rahasia",
  vibe: "Vibe / catatan"
};
const characterExamples = [
  "Rani Wiratama",
  "Barista shift malam, mantan penyidik",
  "Hafal wajah dan kebiasaan orang",
  "Takut gelap; nyimpen kunci rumah orang lain",
  "Ngomongnya pendek dan sinis. Jaket denim."
];
const descriptions = {
  pacing: [
    "Konflik naik stabil, tiap giliran ada kemajuan.",
    "Suasana dan hubungan dibangun pelan, konflik meledak belakangan.",
    "Langsung konflik, tiap giliran ada taruhan."
  ],
  protagonist: ["AI bikin tokoh utamanya.", "Lu jadi tokoh utamanya.", "Tulis sendiri tokohnya. Kolom kosong diisi AI."]
};
function suggestButton(field) {
  const button = node("button", t("Kasih saran"), "quiet");
  button.prepend(icon("shuffle"));
  button.type = "button";
  button.dataset.suggest = field.name;
  button.onclick = async () => {
    const agent = $("creator-agent").value;
    const settings = creatorBrief();
    delete settings.character;
    const answers = Object.entries({ ...settings, premise: creatorDraft.premise ?? "" })
      .map(([key, value]) => key + " = " + value)
      .join("\n")
      .slice(0, 7900);
    let touched = false;
    field.addEventListener(
      "input",
      () => {
        touched = true;
      },
      { once: true }
    );
    button.disabled = true;
    status("creator-status", t("Lagi mikir…"));
    try {
      const { suggestion } = await api("/api/story-recommendations", {
        agent,
        model: selectedModel(agent),
        step: field.name,
        answers
      });
      if (!field.isConnected || touched || session.busy || !creatorDialog.open) return;
      field.value = suggestion;
      field.dispatchEvent(new Event("input", { bubbles: true }));
      status("creator-status", t("Saran dipakai"));
    } catch {
      status("creator-status", t("Saran belum bisa dimuat. Coba lagi."), true);
    } finally {
      button.disabled = false;
      if (touched && $("creator-status").textContent === t("Lagi mikir…")) status("creator-status");
    }
  };
  return button;
}

function creatorBrief() {
  const explicit = promptSettings(creatorDraft.premise ?? "");
  const brief = {};
  for (const [key, values] of Object.entries(briefOptions)) {
    brief[key] = explicit[key] ?? customValue(creatorDraft[key], { value: creatorDraft["custom-" + key] ?? "" }) ?? values[0];
  }
  if (brief.protagonist === "bikin-sendiri") {
    const sheet = Object.fromEntries(
      Object.keys(characterLimits)
        .map((key) => [key, creatorDraft["character." + key]?.trim()])
        .filter(([, v]) => v)
    );
    if (Object.keys(sheet).length) brief.character = sheet;
  }
  return brief;
}

function syncCreator() {
  const brief = creatorBrief();
  const explicit = promptSettings(creatorDraft.premise ?? "");
  const custom = session.creatorMode === "guided" && brief.protagonist === "bikin-sendiri";
  for (const group of document.querySelectorAll("[data-brief]")) {
    const key = group.dataset.brief;
    group.disabled = !!explicit[key];
    group.querySelector(".locked").hidden = !explicit[key];
    const value = explicit[key] ?? creatorDraft[key] ?? briefOptions[key][0];
    for (const radio of group.querySelectorAll("input[type=radio]")) radio.checked = radio.value === value;
    if (key === "genre") $("creator-genre").value = value;
    const input = $("creator-field-custom-" + key);
    if (input) {
      input.parentElement.hidden = input.disabled = value !== "custom";
      input.required = !input.disabled;
    }
  }
  $("creator-progress").hidden = !custom;
  $("creator-next").disabled = !$("creator-agent").value;
  $("creator-next").textContent = custom && !session.creatorIndex ? t("Lanjut") : t("Mulai");
  $("creator-summary").textContent =
    session.creatorMode === "guided"
      ? ["genre", "pacing", "protagonist", "rating"]
          .map((key) => {
            const index = briefOptions[key].indexOf(brief[key]);
            return index < 0 ? brief[key] : t(briefLabels[key][index + 1]);
          })
          .join(" · ")
      : "";
  for (const button of document.querySelectorAll("[data-suggest]"))
    button.hidden = ["freebuff", ""].includes($("creator-agent").value);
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
    field.removeAttribute("aria-invalid");
    syncCreator();
  });
  const caption = node("label", label);
  caption.htmlFor = field.id;
  const counter = node("span", undefined, "counter");
  const count = () => {
    counter.textContent = field.value.length + "/" + maxLength;
    counter.dataset.state = field.value.length === maxLength ? "max" : field.value.length >= maxLength * 0.9 ? "near" : "";
  };
  field.addEventListener("input", count);
  count();
  caption.append(counter);
  return [caption, field];
}

function renderCreator(direction = 0) {
  const guided = session.creatorMode === "guided";
  const last = !guided || session.creatorIndex === 1;
  $("creator-modes").hidden = !!session.creatorMode;
  createForm.hidden = !session.creatorMode;
  status("creator-status");
  $("creator-error").hidden = true;
  if (!session.creatorMode) {
    $("creator-guided").focus();
    return;
  }
  const fields = $("creator-fields");
  const question = node("h3", !guided ? t("Tempel prompt cerita") : last ? t("Pilih gaya main") : t("Mau cerita tentang apa?"));
  question.tabIndex = -1;
  fields.replaceChildren(question);

  if (guided && last) {
    question.textContent = t("Karakter lu");
    const panel = node("div");
    panel.id = "creator-character";
    panel.append(
      node(
        "p",
        t("Semua kolom opsional. Kosong = AI yang isi. Satu kemampuan dan satu kelemahan aja biar adil."),
        "creator-help"
      )
    );
    for (const [index, key] of Object.keys(characterLimits).entries()) {
      const [label, input] = creatorTextField(
        "character." + key,
        t(characterLabels[key]),
        characterLimits[key],
        key === "vibe" ? 3 : 0
      );
      input.placeholder = t(characterExamples[index]);
      panel.append(label, input);
    }
    fields.append(panel);
  } else {
    const hint = node(
      "p",
      guided
        ? t("Kasih genre atau premis. Satu kalimat cukup.")
        : t(
            "Lu bisa tempel premis, aturan dunia, dan karakter. Pengaturan eksplisit seperti tone: gelap atau rating: pg13 dipakai."
          ),
      "creator-help"
    );
    hint.id = "creator-help";
    const [label, field] = creatorTextField(
      guided ? "premise" : "prompt",
      guided ? t("Premis") : t("Prompt cerita"),
      32000,
      guided ? 4 : 9
    );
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
          field.dispatchEvent(new Event("input", { bubbles: true }));
          field.focus();
        });
        starters.append(button);
      }
      starters.append(suggestButton(field));
      fields.append(starters);
      const options = node("div", undefined, "creator-settings");
      for (const [key, values] of ["genre", "tone", "protagonist", "pacing", "difficulty", "rating"].map((key) => [
        key,
        briefOptions[key]
      ])) {
        const [legend, ...labels] = briefLabels[key];
        const allowCustom = key === "genre" || key === "tone";
        const choices = allowCustom ? [...values, "custom"] : values;
        if (allowCustom) labels.push(key === "genre" ? "Genre lain" : "Suasana lain");
        const customField = node("div");
        let customInput;
        if (allowCustom) {
          const [label, input] = creatorTextField(
            "custom-" + key,
            t(key === "genre" ? "Tulis genre" : "Tulis suasana"),
            briefTextMaxLength
          );

          input.pattern = ".*\\S.*";
          customField.append(label, input);
          customInput = input;
          customField.hidden = input.disabled = creatorDraft[key] !== "custom";
          input.required = !input.disabled;
        }
        const choose = (value) => {
          creatorDraft[key] = value;
          if (customInput) customField.hidden = customInput.disabled = value !== "custom";
          syncCreator();
        };
        const group = node("fieldset");
        group.dataset.brief = key;
        const legendText = node("legend", t(legend));
        const lock = node("span", t("Dikunci dari premis"), "chip locked");
        lock.prepend(icon("lock"));
        legendText.append(" ", lock);
        group.append(legendText);
        if (key === "genre") {
          const select = node("select");
          select.id = "creator-genre";
          select.name = key;
          select.setAttribute("aria-label", t(legend));
          select.append(...choices.map((value, index) => new Option(t(labels[index]), value)));
          select.value = creatorDraft.genre ?? values[0];
          select.addEventListener("change", () => choose(select.value));
          group.append(select, customField);
          options.append(group);
          continue;
        }

        const cards = node("div", undefined, "creator-cards");
        cards.dataset.variant = descriptions[key] ? "cards" : key === "rating" ? "segmented" : "chips";
        for (const [index, value] of choices.entries()) {
          const radio = node("input");
          radio.type = "radio";
          radio.name = key;
          radio.id = "creator-" + key + "-" + value;
          radio.value = value;
          radio.checked = (creatorDraft[key] ?? values[0]) === value;
          radio.addEventListener("change", () => choose(value));
          const label = node("label");
          label.htmlFor = radio.id;
          const check = icon("check");
          check.classList.add("option-check");
          label.append(radio);
          if (key === "pacing") label.append(icon(["tempo-balanced", "tempo-slow", "tempo-fast"][index], true));
          else if (key !== "rating") label.append(node("span"));
          label.append(node("span", t(labels[index]), "option-title"), check);
          if (descriptions[key]) label.append(node("small", t(descriptions[key][index]), "option-desc"));
          cards.append(label);
        }
        group.append(cards);
        if (customInput) group.append(customField);
        options.append(group);
      }
      const [titleLabel, titleField] = creatorTextField("title", t("Judul (opsional)"), 100);
      titleField.placeholder = t("Kosong = AI yang kasih judul");
      fields.append(options, titleLabel, titleField, suggestButton(titleField));
    }
  }

  $("creator-agent-row").hidden = !!session.creatorIndex;
  $("creator-agent").required = true;
  if (!$("creator-agent").value) status("creator-status", t("Pasang satu agent CLI di server dulu."), true);
  if (!session.creatorIndex) {
    renderModelPicker("creator-");
    void loadAgentModels(modelAgent("creator-"));
  }
  $("creator-next").textContent = last ? t("Mulai") : t("Lanjut");
  $("creator-progress").hidden = !guided;
  const meter = $("creator-meter");
  meter.max = 2;
  const next = session.creatorIndex + 1;
  $("creator-step-label").textContent = t("{0} dari 2", next);
  question.focus({ preventScroll: true });
  syncCreator();
  document.querySelector(".creator-body").scrollTop = 0;
  const gsap = window.gsap;
  if (direction && gsap && !matchMedia("(prefers-reduced-motion: reduce)").matches) {
    gsap.fromTo(
      fields,
      { opacity: 0.55, x: direction * 13 },
      {
        opacity: 1,
        x: 0,
        duration: 0.24,
        ease: "power2.out",
        overwrite: true,
        clearProps: "opacity,transform"
      }
    );
    if (guided) gsap.to(meter, { value: next, duration: 0.27, ease: "power2.out", overwrite: true });
  } else {
    gsap?.killTweensOf(meter);
    meter.value = next;
  }
}

$("library-new").addEventListener("click", openCreator);
$("studio-new").addEventListener("click", openCreator);
for (const mode of ["guided", "prompt"]) {
  $("creator-" + mode).addEventListener("click", () => {
    session.creatorMode = mode;
    renderCreator(1);
  });
}
$("creator-back").addEventListener("click", () => {
  if (session.creatorMode === "guided" && session.creatorIndex > 0) session.creatorIndex--;
  else session.creatorMode = undefined;
  renderCreator(-1);
});
creatorDialog.addEventListener("cancel", (event) => {
  if (session.busy) {
    event.preventDefault();
    status("creator-status", t("Dialog ini baru bisa ditutup kalau udah selesai."));
  }
});
createForm.addEventListener("submit", async (event) => {
  event.preventDefault();
  const guided = session.creatorMode === "guided";
  const field = createForm.elements.namedItem(guided ? "premise" : "prompt");
  if (field && !field.value.trim()) {
    field.setCustomValidity(t("Isi premis dulu."));
    field.reportValidity();
    return;
  }
  if (field) creatorDraft[field.name] = field.value;
  if (guided && session.creatorIndex === 0 && creatorBrief().protagonist === "bikin-sendiri") {
    session.creatorIndex = 1;
    renderCreator(1);
    return;
  }
  session.selectedAgent = $("creator-agent").value;
  localStorage.setItem("story-agent", session.selectedAgent);
  const premise = (guided ? creatorDraft.premise : creatorDraft.prompt).trim();
  const brief = guided ? creatorBrief() : promptSettings(premise);
  const payload = {
    title: guided ? creatorDraft.title?.trim() || undefined : undefined,
    premise,
    brief,
    agent: session.selectedAgent,
    model: selectedModel()
  };
  await createStory(payload);
});

async function createStory(payload) {
  if (session.busy) return;
  $("creator-error").hidden = true;
  $("creating-panel").hidden = false;
  $("creating-note").textContent = t("Biasanya 1–4 menit. Jangan tutup tab ini.");
  const elapsed = timer($("creating-elapsed"));
  try {
    await work(
      "creator-status",
      "",
      () => submitAgentRequest("/api/stories", payload),
      () => createStory(payload)
    );
  } finally {
    clearInterval(elapsed);
    $("creating-panel").hidden = true;
  }
}

$("creator-error-close").onclick = () => {
  $("creator-error").hidden = true;
  $("creator-fields").querySelector("textarea,input")?.focus();
};
createForm.addEventListener("input", () => {
  $("creator-error").hidden = true;
});

export { descriptions, characterLabels, renderCreator, syncCreator };
