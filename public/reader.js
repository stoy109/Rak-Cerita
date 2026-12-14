import { paceArgument } from "./story-brief.js";
import {
  session,
  $,
  t,
  createForm,
  status,
  notesDialog,
  storyLogDialog,
  actionForm,
  api,
  storyPath,
  node,
  storyLanguage,
  undoButton,
  undoDialog,
  freebuffForm,
  language,
  creatorDialog,
  drawer,
  storyHref,
  creatorDraft,
  icon
} from "./ui.js";
import { renderAgent, currentAgent, selectedModel, openDrawer, drawerTrigger } from "./agents-ui.js";
import { renderCreator } from "./creator.js";
import { bookshelf, renderDashboard } from "./library.js";
import { render, clockRow, list, renderState, paceLabel } from "./reader-render.js";
import { requestDesign, designJob, beginDesignLoading, applyDesign, syncDesignLoading } from "./design-ui.js";

let undoTarget;

function busyControls(active) {
  session.busy = active;
  for (const control of [
    $("stories"),
    $("library-new"),
    $("studio-new"),
    $("creator-close"),
    $("create-fieldset"),
    $("creator-back"),
    $("creator-next"),
    $("action-fieldset"),
    $("freebuff-fieldset")
  ])
    control.disabled = active;
  if (!active && creatorDialog.open && !$("creator-agent").value) $("creator-next").disabled = true;
  renderAgent();
}

function timer(element) {
  const start = Date.now();
  const tick = () => {
    const seconds = Math.floor((Date.now() - start) / 1000);
    element.textContent = Math.floor(seconds / 60) + ":" + String(seconds % 60).padStart(2, "0");
    if (element.id === "creating-elapsed") {
      element.textContent = t("Sudah {0}", element.textContent);
      if (seconds === 60 || seconds === 150)
        $("creating-note").textContent = seconds === 60 ? t("Masih jalan…") : t("Lama dari biasanya. Masih ditunggu.");
    }
    if (element.id === "turn-elapsed")
      $("turn-processing-note").textContent =
        seconds >= 150
          ? t("Lama dari biasanya. Masih ditunggu.")
          : seconds >= 60
            ? t("Masih jalan…")
            : t("Boleh reload atau tutup tab, GM tetap nulis.");
  };
  tick();
  return setInterval(tick, 1000);
}

let turnTimer;
function writing(active, echo) {
  clearInterval(turnTimer);
  $("turn-processing").hidden = !active;
  $("decision").parentElement.setAttribute("aria-busy", String(active));
  if (active) {
    $("command-result").hidden = true;
    $("reader-banner").hidden = true;
    $("turn-echo").hidden = !echo;
    $("turn-echo").textContent = echo ? t("Pilihan lu: “{0}”", echo) : "";
    $("turn-agent").textContent = echo ? (currentAgent()?.name ?? "") : "";
    turnTimer = timer($("turn-elapsed"));
  }
  renderAgent();
}

function banner(title, body, action, label = t("Coba lagi"), tone = "danger") {
  const panel = $("reader-banner");
  panel.hidden = false;
  panel.dataset.tone = tone;
  panel.setAttribute("role", tone === "danger" ? "alert" : "status");
  $("reader-banner-title").textContent = title;
  $("reader-banner-body").textContent = body;
  $("reader-retry").hidden = !action;
  $("reader-retry").textContent = label;
  $("reader-retry").onclick = action;
}

function showFailure(error, target, retry) {
  const messages = {
    timeout: "Agent kehabisan waktu",
    agent_missing: "Agent belum terpasang",
    agent_failed: "Cerita belum jadi",
    agent_invalid: "Balasan agent belum valid",
    busy: "Server masih sibuk",
    stale: "Cerita berubah di tempat lain. Muat ulang.",
    invalid_field: "Ada isian yang perlu dibenerin"
  };
  const title = t(messages[error.code] ?? (error.status ? "Cerita belum jadi" : "Server nggak kejangkau"));
  if (target === "creator-status") {
    if (error.field) {
      const name = error.field;
      if (session.creatorIndex && !name.startsWith("character.")) {
        session.creatorIndex = 0;
        renderCreator();
      }
      const input =
        $("creator-field-" + name) ??
        $("creator-field-custom-" + name) ??
        createForm.querySelector('[name="' + CSS.escape(name) + '"]');
      input?.setAttribute("aria-invalid", "true");
      setTimeout(() => input?.focus(), 0);
    }
    $("creator-error").hidden = false;
    $("creator-error-title").textContent = title;
    $("creator-error-body").textContent =
      error.code === "timeout" ? t("Model yang lebih cepat biasanya cukup. Pilihan lu masih aman.") : error.message;
    $("creator-retry").hidden = !!error.field;
    $("creator-retry").onclick = retry;
    if (!error.field) requestAnimationFrame(() => $("creator-retry").focus());
  } else if (target === "turn-status") {
    status(target);
    if (notesDialog.open && $("pace-status")) {
      status("pace-status", error.message, true);
      $("state-pace-" + (session.current.state.settings?.pacing ?? "seimbang")).checked = true;
    }
    if (error.code === "stale") banner(title, error.message, () => location.reload(), t("Muat ulang"));
    else if (error.code === "busy") void loadPage();
    else
      banner(
        error.code === "agent_failed" ? t("Giliran ini belum kesimpan. Coba lagi atau ganti model di Studio.") : title,
        error.message,
        retry
      );
  } else status(target, error.message, true);
}

async function work(target, waiting, perform, retry) {
  if (session.busy) return;
  busyControls(true);
  status(target, waiting);
  try {
    await perform();
  } catch (error) {
    showFailure(error, target, retry);
  } finally {
    busyControls(false);
  }
}

function openStory(story, resume) {
  bookshelf?.reset();
  clearFreebuffJob();
  if (storyLogDialog.open) storyLogDialog.close();
  session.current = story;
  $("reader-retry").onclick = null;
  localStorage.setItem("story-id", story.id);
  $("dashboard").hidden = true;
  $("open-notes").hidden = false;
  $("collection-link").removeAttribute("aria-current");
  actionForm.reset();
  status("turn-status");
  status("design-status");
  render(resume);
  $("reader-banner").hidden = true;
  $("command-result").hidden = true;
  writing(story.processing);
  if (story.processing) {
    void pollStory(story);
    return;
  }
  void requestDesign();
  if (location.hash === "#story-body") $("story-body").scrollIntoView();
  else window.scrollTo(0, 0);
}

async function pollStory(story) {
  while (session.current === story) {
    await new Promise((resolve) => setTimeout(resolve, 3000));
    if (session.current !== story) return;
    let next;
    try {
      next = await api(storyPath(story.id));
    } catch {
      continue;
    }
    if (session.current !== story || next.processing) continue;
    openStory(next, false);
    if (next.state.turn > story.state.turn)
      banner(t("Adegan baru udah siap."), "", () => $("scene-title").focus(), t("Baca sekarang"), "success");
    else if (!next.pending) banner(t("Giliran tadi nggak jadi. Coba lagi."), "");
    return;
  }
}

async function advance(action) {
  if (session.busy || session.current.processing) return;
  const text = action.text?.trim() ?? "";
  const command = /^\/?(status|recap)\s*[.!?]*$/i.test(text) || !!paceArgument(text);
  const inFlight =
    !command && action.confirm !== false && session.selectedAgent !== "freebuff" && session.selectedAgent !== "demo";
  const payload = {
    ...(command ? {} : { agent: session.selectedAgent, model: selectedModel() }),
    revision: session.current.revision,
    ...action
  };
  const path = storyPath(session.current.id) + "/turn";
  const send = () =>
    work(
      "turn-status",
      "",
      async () => {
        $("reader-banner").hidden = true;
        if (inFlight) writing(true, action.text ?? session.current.scene.choices[action.choice]);
        try {
          await submitAgentRequest(path, payload);
        } finally {
          if (inFlight) writing(false);
        }
      },
      send
    );
  await send();
}

function showCommandResult(result) {
  const kind = result.command;
  const panel = $("command-result");
  panel.dataset.kind = kind;
  panel.hidden = false;
  const body = $("command-result-body");
  body.replaceChildren();
  $("command-result-title").textContent = t(
    { status: "Status", recap: "Rekap", ooc: "Catatan OOC", pace: "Tempo cerita" }[kind]
  );
  if (kind === "status") {
    const { stats, inventory, clocks, relationships, flags } = session.current.state;
    body.append(
      ...[...stats, ...inventory, ...relationships, ...flags].map((text) => node("span", text, "chip stat-chip")),
      ...clocks.map(clockRow)
    );
  } else if (kind === "recap") {
    const dl = node("dl");
    for (const [key, label] of Object.entries({
      lastBeat: "Kejadian terakhir",
      threads: "Urusan terbuka",
      state: "Kondisi",
      now: "Sekarang"
    })) {
      const dd = node("dd");
      dd.lang = storyLanguage();
      dd.append(key === "threads" ? list(result.recap.threads) : result.recap[key]);
      dl.append(node("dt", t(label)), dd);
    }
    body.append(dl);
  } else if (kind === "pace") {
    session.current = result.story;
    renderState(!$("recap").hidden);
    const text = t("Tempo diganti ke {0}. Berlaku mulai giliran berikutnya.", paceLabel(result.pacing));
    body.textContent = text;
    if (notesDialog.open) {
      status("pace-status", text);
      requestAnimationFrame(() => $("pace-control")?.querySelector(":checked")?.focus());
    }
  } else {
    body.textContent = result.ooc;
    actionForm.reset();
  }
  status("turn-status");
  if (!notesDialog.open) panel.focus();
}

$("command-result-close").onclick = () => {
  $("command-result").hidden = true;
  $("action").focus();
};
$("command-bar").onclick = (event) => {
  const button = event.target.closest("[data-command]");
  if (!button) return;
  const text = button.dataset.command;
  if (text === "pace") {
    $("pace-options").hidden = !$("pace-options").hidden;
    button.setAttribute("aria-expanded", String(!$("pace-options").hidden));
  } else if (text === "ooc") {
    const field = $("action");
    if (!/^ooc:/i.test(field.value)) field.value = "ooc: " + field.value;
    field.focus();
    field.setSelectionRange(field.value.length, field.value.length);
  } else advance({ text });
};
document.addEventListener("click", (event) => {
  const button = event.target.closest("button[data-pace]");
  if (button) advance({ text: "pace: " + button.dataset.pace });
});
document.addEventListener("keydown", (event) => {
  if (event.ctrlKey && event.key === "Enter" && event.target === $("action")) actionForm.requestSubmit();
  if (
    document.querySelector("dialog[open]") ||
    event.target.matches("input,textarea,select") ||
    !session.current ||
    session.busy ||
    session.current.processing
  )
    return;
  if (/^[1-4]$/.test(event.key) && !session.current.pending) $("choices").children[Number(event.key) - 1]?.click();
});

undoButton.addEventListener("click", () => {
  undoTarget = session.current;
  undoDialog.showModal();
});
undoDialog.addEventListener("close", async () => {
  const undo = undoDialog.returnValue === "undo";
  undoDialog.returnValue = "";
  const target = undoTarget;
  undoTarget = undefined;
  if (!undo || !target?.canRollback || session.current !== target) return;
  await work("turn-status", t("Mengembalikan pilihan…"), () =>
    submitAgentRequest(storyPath(target.id) + "/rollback", { revision: target.revision })
  );
});

function clearFreebuffJob() {
  session.freebuffJob = undefined;
  freebuffForm.reset();
  $("freebuff-prompt").value = "";
  $("freebuff-step").hidden = true;
  status("freebuff-copy-status");
  status("freebuff-status");
  $("design-now").disabled = !session.current || !session.designAgent || session.busy || !!designJob;
}

async function replaceScene(update) {
  const gsap = window.gsap;
  if (!gsap || matchMedia("(prefers-reduced-motion: reduce)").matches) {
    update();
    return;
  }
  const veil = $("scene-transition");
  try {
    await gsap.fromTo(
      veil,
      { autoAlpha: 0, clipPath: "inset(0 0 100% 0)" },
      {
        autoAlpha: 1,
        clipPath: "inset(0)",
        duration: 0.24,
        ease: "power3.out"
      }
    );
    update();
    await gsap.fromTo(
      veil,
      { autoAlpha: 1, clipPath: "inset(0)" },
      {
        autoAlpha: 0,
        clipPath: "inset(100% 0 0 0)",
        duration: 0.32,
        ease: "power3.out"
      }
    );
  } finally {
    gsap.set(veil, { clearProps: "opacity,visibility,clipPath" });
  }
}

async function submitAgentRequest(path, payload, locale = language()) {
  const page = location.search;
  const stopLoading =
    session.current && path === storyPath(session.current.id) + "/design" && payload.freebuffResponse !== undefined
      ? beginDesignLoading(session.current.id, payload.sceneKey, payload.agent)
      : undefined;
  const result = await api(path, payload, locale).finally(() => stopLoading?.());
  if (location.search !== page) return;
  if ("prompt" in result) {
    clearFreebuffJob();
    session.freebuffJob = { path, payload, locale };
    $("freebuff-prompt").value = result.prompt;
    $("freebuff-step").hidden = false;
    status("drawer-status");
    status("turn-status");
    if (creatorDialog.open) creatorDialog.close();
    if (!drawer.open) openDrawer();
    requestAnimationFrame(() => {
      if (drawer.open && session.freebuffJob) $("freebuff-copy").focus();
    });
    return;
  }
  if (path.endsWith("/design")) {
    clearFreebuffJob();
    if (session.current && path === storyPath(session.current.id) + "/design")
      await applyDesign(session.current.id, payload.agent, result);
    return;
  }
  if (path === "/api/stories" && creatorDialog.open) creatorDialog.close();
  if (drawer.open && (path === "/api/stories" || payload.freebuffResponse !== undefined)) drawer.close();
  clearFreebuffJob();
  if (path === "/api/stories") {
    await replaceScene(() => {
      if (location.search !== page) return;
      history.pushState(null, "", storyHref(result.id));
      session.catalog.stories.push({ id: result.id, title: result.title });
      createForm.reset();
      for (const key in creatorDraft) delete creatorDraft[key];
      session.creatorIndex = 0;
      session.creatorMode = undefined;
      status("drawer-status");
      openStory(result, false);
      status("turn-status", t("Cerita baru siap."));
      $("scene-title").focus({ preventScroll: true });
    });
    return;
  }
  if (result.command) return showCommandResult(result);
  $("command-result").hidden = true;
  const advanced = result.state.turn > session.current.state.turn;
  const rolledBack = result.state.turn < session.current.state.turn;
  const update = () => {
    if (location.search !== page) return;
    session.current = result;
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

$("main-retry").onclick = () => loadPage();
$("recovery-retry").onclick = () => $("library-recovery").click();
$("design-redo").onclick = () => requestDesign(true);
for (const [id, name] of [
  ["design-redo", "retry"],
  ["undo-turn", "undo"],
  ["open-story-log", "log"]
])
  $(id).prepend(icon(name));
drawerTrigger.addEventListener("click", openDrawer);
$("open-notes").addEventListener("click", () => notesDialog.showModal());
$("open-story-log").addEventListener("click", async () => {
  if (!session.current) return;
  const target = session.current;
  const locale = storyLanguage();
  const entries = $("story-log-entries");
  entries.replaceChildren();
  status("story-log-status", t("Memuat log cerita…"));
  storyLogDialog.showModal();
  storyLogDialog.scrollTop = 0;
  const request = new AbortController();
  storyLogDialog.addEventListener("close", () => request.abort(), { once: true });
  const stillOpen = () => storyLogDialog.open && session.current === target && !request.signal.aborted;
  try {
    const { turns } = await api(storyPath(target.id) + "/log", undefined, language(), request.signal);
    if (!stillOpen()) return;
    entries.replaceChildren(
      ...turns.map((turn, index) => {
        const item = node("li");
        const detail = node("details");
        detail.open = index === 0;
        const summary = node("summary", turn.turn === 0 ? t("Pembuka") : t("Giliran {0}", turn.turn));
        const scene = node("span", " · " + turn.scene);
        scene.lang = locale;
        summary.append(scene);
        const location = node("p", turn.location, "story-log-location");
        location.lang = locale;
        const facts = node("dl");
        if (turn.action) {
          const action = node("dd", turn.action);
          action.lang = locale;
          facts.append(node("dt", t("Aksi pemain")), action);
        }
        const result = node("dd", turn.result);
        result.lang = locale;
        facts.append(node("dt", t("Yang terjadi")), result);
        detail.append(summary, location, facts);
        item.append(detail);
        return item;
      })
    );
    status("story-log-status", turns.length ? "" : t("Belum ada catatan giliran."));
  } catch (error) {
    if (stillOpen()) status("story-log-status", error.message, true);
  }
});
$("stories").addEventListener("change", (event) => {
  const id = event.target.value;
  if (id) location.assign(storyHref(id));
});
actionForm.addEventListener("submit", (event) => {
  event.preventDefault();
  if (!$("action").value.trim()) {
    status("turn-status", t("Tulis aksinya dulu."), true);
    $("action").focus();
    return;
  }
  advance({ text: $("action").value });
});
async function loadPage() {
  const page = location.search;
  try {
    const entries = await api("/api/stories");
    if (location.search !== page) return;
    session.catalog = entries;
    const id = new URLSearchParams(page).get("story");
    const story = id ? await api(storyPath(id)) : undefined;
    if (location.search !== page) return;
    status("main-status");
    clearInterval(turnTimer);
    if (story) openStory(story, true);
    else {
      clearFreebuffJob();
      session.current = undefined;
      renderDashboard();
    }
  } catch (error) {
    if (location.search !== page) return;
    if (session.catalog) {
      session.current = undefined;
      renderDashboard();
    }
    status("main-status", error.message, true);
  }
}
window.addEventListener("popstate", () => {
  syncDesignLoading();
  bookshelf?.reset();
  if (new URLSearchParams(location.search).get("story") !== (session.current?.id ?? null)) loadPage();
});
window.addEventListener("pageshow", (event) => {
  if (event.persisted && !$("dashboard").hidden) loadPage();
});
loadPage();

export { banner, openStory, advance, submitAgentRequest, clearFreebuffJob, work, timer };
