// Shared by the creator and the API so explicit prompt settings resolve the same way.
export const characterLimits = Object.freeze({ name: 60, role: 140, trait: 140, flaw: 140, vibe: 300 });
export const briefTextMaxLength = 80;

export const briefOptions = /** @type {const} */ ({
  pacing: ["seimbang", "slow-burn", "sat-set"],
  genre: ["auto", "fantasi", "misteri", "horor", "fiksi-ilmiah", "petualangan", "romansa", "drama"],
  tone: ["seimbang", "komedi", "gelap"],
  protagonist: ["ai", "diri-sendiri", "bikin-sendiri"],
  difficulty: ["normal", "santai", "hardcore"],
  rating: ["pg13", "semua-umur", "dewasa"]
});

function aliasesFor(key, values) {
  return new Map(
    values.flatMap((value, index) => [value, ...[englishOptions[key][index]].flat()].map((alias) => [alias, value]))
  );
}

export function normalizePacing(value) {
  return typeof value === "string"
    ? aliasesFor("pacing", briefOptions.pacing).get(value.trim().toLowerCase().replace(/ +/g, "-"))
    : undefined;
}

const fieldNames = {
  pacing: "pacing|tempo|alur|flow",
  genre: "genre",
  tone: "tone|suasana|nuansa",
  protagonist: "protagonist|protagonis",
  difficulty: "difficulty|kesulitan",
  rating: "rating"
};
const englishOptions = {
  pacing: ["balanced", "slow-burn", ["fast-paced", "fast"]],
  genre: ["auto", "fantasy", "mystery", "horror", "science-fiction", "adventure", "romance", "drama"],
  tone: ["balanced", "comedy", "dark"],
  protagonist: ["ai", "self", "custom"],
  difficulty: ["normal", "relaxed", "hardcore"],
  rating: ["pg13", "all-ages", "adult"]
};

/** @param {string} premise */
export function promptSettings(premise) {
  const settings = {};
  for (const [key, values] of Object.entries(briefOptions)) {
    const aliases = aliasesFor(key, values);
    const spellings = [...aliases.keys()].map((value) => (value === "pg13" ? "pg-?13" : value.replace("-", "[- ]")));
    const pattern = new RegExp(
      "\\b(?:" +
        fieldNames[key] +
        ")(?:-?nya)?\\*{0,2}(?:[ \\t]*[:=][ \\t]*|[ \\t]+)\\*{0,2}[ \\t]*(" +
        spellings.join("|") +
        ")(?![\\w-])",
      "giu"
    );
    const matches = [...premise.matchAll(pattern)];
    if (matches.length) {
      const value = matches.at(-1)[1].toLowerCase().replace(" ", "-");
      settings[key] = aliases.get(value === "pg-13" ? "pg13" : value);
    }
  }
  return settings;
}

export function customValue(value, input) {
  return value === "custom" ? input?.value.trim() : value;
}

export function paceArgument(text) {
  return text.trim().match(/^\/?pace\s*[:：]?\s*(slow burn|sat set|fast paced|\S+)$/i)?.[1];
}
