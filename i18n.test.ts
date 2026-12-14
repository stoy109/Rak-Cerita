import { expect, test } from "bun:test";
import { english, invariant, translateError } from "./public/i18n.js";
import { writerRules, englishWriterRules, bibleHeadings, englishBibleHeadings } from "./story";

test("UI copy and placeholders", async () => {
  const missing = new Set<string>();
  function check(text: string, raw = false) {
    const key = text.trim().replace(/\s+/g, " ");
    if (/\p{L}/u.test(key) && !invariant.has(key) && (raw || !Object.hasOwn(english, key))) missing.add(key);
  }
  const html = (await Bun.file("public/index.html").text()).replace(/<(script|style|svg)\b[^>]*>[\s\S]*?<\/\1>/g, "");
  for (const m of html.matchAll(/>([^<]+)<|(?:aria-label|placeholder|title|alt)="([^"]+)"/g))
    check((m[1] || m[2]).replaceAll("&amp;", "&"));
  for (const file of new Bun.Glob("*.js").scanSync("public")) {
    const js = await Bun.file("public/" + file).text();
    for (const m of js.matchAll(
      /(?:\bt\(\s*|translate\(\s*(?:language\(\)|locale),\s*|setAttribute\("(?:aria-label|placeholder|title)",\s*|\.textContent\s*=\s*|\bnode\("[^"]+",\s*)"([^"\n]+)"/g
    ))
      if (!m[1].startsWith("@media ")) check(m[1], m[0].startsWith("node("));
  }
  const slots = (text: string) => text.match(/\{\d+\}/g)?.sort() ?? [];
  for (const [key, value] of Object.entries(english)) {
    if (!value.trim() || key === value || String(slots(key)) !== String(slots(value))) missing.add(key);
  }
  expect([...missing]).toEqual([]);
});

test("server messages", async () => {
  const missing = new Set<string>();
  for (const file of [
    "server",
    "story",
    "scene-design",
    "example",
    "agent-limits",
    ...Array.from(new Bun.Glob("server/*.ts").scanSync(".")).map((name) => name.slice(0, -3))
  ]) {
    const code = await Bun.file(file + ".ts").text();
    for (const m of code.matchAll(/new (?:RequestError|BriefFieldError|Error|DraftError)\(\s*(["'`])(.+?)\1[,)]/g)) {
      const message = m[2].replace(/\$\{[^}]+\}/g, "2");
      if (
        /^(Nama (arsip giliran|berkas log) tidak valid\.|(CLI|AGY) result failed|OpenCode run failed|Incomplete CLI reply|Isi (LAN_HOST|TAILSCALE_ORIGIN) .+)$/.test(
          message
        )
      )
        continue;
      if (translateError("en", message) === message) missing.add(message);
    }
  }
  expect([...missing]).toEqual([]);
});

test("writer rules share the schema and limits", () => {
  for (const [rules, headings] of [
    [writerRules, bibleHeadings],
    [englishWriterRules, englishBibleHeadings]
  ] as const) {
    const shape = JSON.parse(rules.slice(rules.indexOf("\n{\n") + 1, rules.indexOf("\n}\n") + 2));
    expect(Object.keys(shape.scene)).toEqual(["title", "location", "passages", "choices"]);
    expect(Object.keys(shape.state)).toEqual([
      "lastBeat",
      "threads",
      "stats",
      "inventory",
      "relationships",
      "flags",
      "clocks",
      "characters"
    ]);
    for (const token of [
      ...headings,
      ..."status recap ooc: pace: threads stats inventory relationships flags characters choices passages clocks 4 24 40 280 48 4000 12".split(
        " "
      )
    ])
      expect(rules).toContain(token);
  }
});

import { briefOptions } from "./public/story-brief.js";
import { genreContractBlock, genreProfiles } from "./genres";
test("profile pairs, mixed genres and canon priority", async () => {
  for (const lang of ["id", "en"] as const) {
    for (const genre of [...briefOptions.genre.slice(1), "_fallback"]) {
      const text = (await Bun.file("skills/genres/" + genre + "." + lang + ".md").text()).trim();
      expect(text.length).toBeGreaterThan(100);
      if (genre !== "_fallback") {
        const labels =
          lang === "id"
            ? ["Konflik inti", "Komplikasi sah", "Dilarang", "Pacing", "Diksi", "PAS", "TIDAK PAS"]
            : ["Core conflicts", "Valid complications", "Banned", "Pacing", "Diction", "Good", "Bad"];
        const headings = text
          .split("\n")
          .slice(1)
          .map((line) => line.split(":")[0].toLowerCase());
        for (const [index, label] of labels.entries()) expect(headings[index]).toContain(label.toLowerCase());
        expect(genreContractBlock({ genre }, "", lang)).toContain(text);
      }
    }
  }
  expect(genreProfiles("BL, Romance")).toMatchObject({ keys: ["romansa"], hasCustom: true });
  expect(genreContractBlock({ genre: "BL, Romance" }, "", "en")).toContain("Compose the contract");
  expect(genreContractBlock({ genre: "fantasi" }, "## Settings\n### Genre Contract\n- test\n## Next\nother", "en")).toBe(
    "### Genre Contract\n- test"
  );
});
