import { join } from "node:path";
import { readFileSync } from "node:fs";
import { briefOptions } from "./public/story-brief.js";
import type { Language } from "./story";

const root = process.env.STORY_GENRES_PATH || join(import.meta.dir, "skills/genres");
const profiles = new Map<string, string>();
for (const lang of ["id", "en"]) {
  for (const key of ["_fallback", ...briefOptions.genre.slice(1)]) {
    const name = `${key}.${lang}.md`;
    try {
      profiles.set(name, readFileSync(join(root, name), "utf8").trim());
    } catch {
      console.warn("Missing genre profile", name);
    }
  }
}

const aliases = new Map(
  Object.entries({
    romance: "romansa",
    mystery: "misteri",
    horror: "horor",
    fantasy: "fantasi",
    adventure: "petualangan",
    "sci-fi": "fiksi-ilmiah",
    "science fiction": "fiksi-ilmiah",
    "science-fiction": "fiksi-ilmiah",
    "fiksi ilmiah": "fiksi-ilmiah"
  })
);
for (const key of briefOptions.genre) aliases.set(key, key);

export function genreProfiles(text = "auto") {
  const keys = new Set<string>();
  const custom: string[] = [];
  for (const part of text.split(/[,/+&]|\b(?:dan|and)\b/i)) {
    const token = part.trim();
    const key = aliases.get(token.toLowerCase());
    if (!key && token) custom.push(token);
    if (key && key !== "auto" && keys.size < 3) keys.add(key);
  }
  return { keys: [...keys], hasCustom: !!custom.length, custom };
}

export function genreContractBlock(settings: { genre?: string; tone?: string } | undefined, bible: string, language: Language) {
  const canon = bible.match(/^### (?:Genre Contract|Kontrak Genre)[ \t]*\r?\n[\s\S]*?(?=^#{1,3} |(?![\s\S]))/m)?.[0];
  if (canon) return canon.trim();
  const { keys, custom } = genreProfiles(settings?.genre);
  const fallback =
    profiles.get(`_fallback.${language}.md`) ||
    (language === "en" ? "Keep conflicts consistent with the genre and world." : "Jaga konflik sesuai genre dan dunia cerita.");
  const parts = keys.length ? keys.map((key) => profiles.get(`${key}.${language}.md`) || fallback) : [fallback];
  if (custom.length || keys.length !== 1)
    parts.push(
      (language === "en"
        ? "Compose the contract from the premise. Combine conflicts and bans, use the first genre's voice. "
        : "Susun kontrak dari premis. Gabungkan konflik dan larangan, ikuti diksi genre pertama. ") + custom.join(", ")
    );
  parts.push(
    language === "en"
      ? "Ground comedy in people and situations. Only use absurd or random humour if explicitly requested in the tone or premise."
      : "Bangun komedi dari tokoh dan situasi. Humor absurd atau acak hanya jika diminta jelas dalam suasana atau premis."
  );
  return parts.join("\n\n");
}
