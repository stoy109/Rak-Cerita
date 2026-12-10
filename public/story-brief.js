// Shared by the creator and the API so explicit prompt settings resolve the same way.
export const briefOptions = /** @type {const} */ ({
  tone: ["seimbang", "komedi", "gelap"],
  protagonist: ["ai", "diri-sendiri", "bikin-sendiri"],
  difficulty: ["normal", "santai", "hardcore"],
  rating: ["pg13", "semua-umur", "dewasa"]
});

const fieldNames = {
  tone: "tone|suasana|nuansa",
  protagonist: "protagonist|protagonis",
  difficulty: "difficulty|kesulitan",
  rating: "rating"
};

/** @param {string} premise */
export function promptSettings(premise) {
  const settings = {};
  for (const [key, values] of Object.entries(briefOptions)) {
    const spellings = values.map(value => value === "pg13" ? "pg-?13" : value.replace("-", "[- ]"));
    const pattern = new RegExp(
      "\\b(?:" + fieldNames[key] + ")(?:-?nya)?\\*{0,2}(?:[ \\t]*[:=][ \\t]*|[ \\t]+)\\*{0,2}[ \\t]*(" +
      spellings.join("|") + ")(?![\\w-])", "giu"
    );
    const matches = [...premise.matchAll(pattern)];
    if (matches.length) {
      const value = matches.at(-1)[1].toLowerCase().replace(" ", "-");
      settings[key] = value === "pg-13" ? "pg13" : value;
    }
  }
  return settings;
}
