import { session, $, status, t, storyPath, api } from "./ui.js";
import { renderPanels } from "./reader-render.js";
import { selectedModel } from "./agents-ui.js";
import { banner, submitAgentRequest } from "./reader.js";

let designJob;
let designLoading;
let designWipe;

function isDesignScene(id, sceneKey, agent) {
  return (
    session.current?.id === id &&
    session.current.sceneKey === sceneKey &&
    session.designAgent === agent &&
    new URLSearchParams(location.search).get("story") === id &&
    !$("reader").hidden
  );
}

function syncDesignLoading() {
  $("design-loading").hidden = !designLoading || !isDesignScene(designLoading.id, designLoading.sceneKey, designLoading.agent);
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
    session.current.design = result.design;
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
  const play = (frames, duration) => veil.animate(frames, { duration, easing: "cubic-bezier(0.77,0,0.175,1)", fill: "both" });
  const enter = play(
    [
      { clipPath: "inset(0 0 100% 0)", opacity: 0 },
      { clipPath: "inset(0 0 0% 0)", opacity: 1 }
    ],
    230
  );
  let exit;
  try {
    await enter.finished;
    if (designWipe !== wipe || !active()) return;
    swap();
    exit = play(
      [
        { clipPath: "inset(0% 0 0 0)", opacity: 1 },
        { clipPath: "inset(100% 0 0 0)", opacity: 0 }
      ],
      390
    );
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
  const story = session.current;
  const agent = session.designAgent;
  if (!story || !agent || (!force && (agent === "freebuff" || story.design))) return;
  if (agent === "freebuff" && (session.busy || session.freebuffJob)) {
    status("design-status", t("Selesaikan permintaan Freebuff yang sedang terbuka dulu."));
    return;
  }
  if (designJob) {
    await designJob;
    if (story !== session.current || agent !== session.designAgent || (!force && session.current.design)) return;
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
      if (session.current?.sceneKey === story.sceneKey && session.designAgent === agent) {
        status("design-status", error.message, true);
        banner(t("Visual adegan gagal dibuat. Prosa asli tetap bisa dibaca."), error.message, () => requestDesign(true));
      }
    } finally {
      stopLoading?.();
    }
  })();
  $("design-now").disabled = $("design-redo").disabled = true;
  $("design-now").setAttribute("aria-busy", "true");
  $("design-help").textContent = t("Lagi jalan…");
  await designJob;
  designJob = undefined;
  $("design-now").removeAttribute("aria-busy");
  $("design-help").textContent = session.designAgent ? "" : t("Pilih agent visual dulu.");
  $("design-redo").disabled = false;
  $("design-now").disabled = !session.current || !session.designAgent || session.busy || !!session.freebuffJob;
}

export { designJob, syncDesignLoading, requestDesign, beginDesignLoading, applyDesign };
