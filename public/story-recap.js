import { translate } from "./i18n.js";

export function buildRecap(state, scene, language = "id") {
  const compact = [
    ["Stat", state.stats], ["Inventaris", state.inventory], ["Relasi", state.relationships],
    ["Tekanan", state.clocks.map(clock => `${clock.name} ${clock.value}/${clock.max}`)], ["Penanda", state.flags]
  ];
  return {
    lastBeat: state.lastBeat,
    threads: state.threads.slice(0, 4),
    state: compact.map(([label, items]) => translate(language, label) + ": " + (items.join(", ") || "—")).join(" · "),
    now: `${scene.title} · ${scene.location}. ${translate(language, "Mau ngapain?")}`
  };
}
