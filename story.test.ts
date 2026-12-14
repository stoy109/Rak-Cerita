import { test, expect } from "bun:test";
import { characterLimits, normalizeClocks, pacingProfiles, parseBrief, BriefFieldError } from "./story";
import { promptSettings } from "./public/story-brief.js";

test("brief aliases and sheets", () => {
  expect(parseBrief({}).pacing).toBe("seimbang");
  for (const [alias, key] of Object.entries({
    balanced: "seimbang",
    "slow burn": "slow-burn",
    fast: "sat-set",
    "fast-paced": "sat-set",
    "fast paced": "sat-set",
    "sat set": "sat-set"
  })) {
    expect(parseBrief({ pacing: alias }).pacing).toBe(key as keyof typeof pacingProfiles);
    for (const name of ["tempo", "pacing", "alur", "flow"])
      expect(promptSettings(name + ": " + alias)).toMatchObject({ pacing: key });
  }
  const protagonist = "bikin-sendiri";
  expect(parseBrief({ protagonist, character: { name: " A\r\nB ", role: " " }, protagonistNote: "X" }).character).toEqual({
    name: "A B",
    vibe: "X"
  });
  expect(parseBrief({ character: { name: 2 } }).character).toBeUndefined();
  for (const [key, max] of Object.entries(characterLimits)) {
    for (const value of [true, "x".repeat(max + 1)]) {
      const parse = () => parseBrief({ protagonist, character: { [key]: value } });
      expect(parse).toThrow(BriefFieldError);
      try {
        parse();
      } catch (error) {
        expect((error as BriefFieldError).field).toBe("character." + key);
      }
    }
  }
});

for (const pace of Object.keys(pacingProfiles) as (keyof typeof pacingProfiles)[])
  test("clock budget " + pace, () => {
    const profile = pacingProfiles[pace];
    const clocks = (value: number) => ["a", "b", "c", "d"].map((name) => ({ name, value, max: 8 }));
    const run = (start: number, turn: number) =>
      normalizeClocks(clocks(start), clocks(8), turn, pace).clocks.map((c) => c.value);
    expect(run(0, 1).reduce((a, b) => a + b)).toBe(profile.maxTicksPerTurn);
    expect(run(0, 1)[0]).toBe(profile.maxTickPerClock);
    expect(run(7, profile.noFillBeforeTurn - 1)[0]).toBe(7);
    expect(run(7, profile.noFillBeforeTurn)[0]).toBe(8);
    expect(run(8, 1)[0]).toBe(8);
    expect(normalizeClocks([], clocks(8), 1, pace).clocks[0].value).toBe(1);
  });

import { forgeFixture } from "./story-fixture";
import { validateOpening, storySettings } from "./story";

test("openings require a complete genre contract and match the character sheet", () => {
  const draft = forgeFixture("Letters");
  const brief = parseBrief({ protagonist: "bikin-sendiri", character: { name: "Kurir" } });
  draft.state.settings = storySettings(brief);
  const validate = () => validateOpening(draft, brief);
  expect(validate).not.toThrow();
  draft.state.settings.character = { name: "Other" };
  expect(validate).toThrow(/Settings/);
  draft.state.settings = storySettings(brief);
  draft.bible = draft.bible!.replace("Kurir yang", "Penjaga yang");
  expect(validate).toThrow(/nama karakter/);
  draft.bible = draft.bible.replace("Diksi:", "Bahasa:");
  expect(validate).toThrow(/Kontrak Genre/);
});

for (const pacing of Object.keys(pacingProfiles) as (keyof typeof pacingProfiles)[])
  test("opening length " + pacing, () => {
    const draft = forgeFixture("Shop");
    const brief = parseBrief({ pacing });
    draft.state.settings = storySettings(brief);
    const [min, max] = pacingProfiles[pacing].openingWords;
    for (const length of [min - 1, min, max, max + 1]) {
      draft.scene.beats = [{ type: "dialogue", text: "“Halo” " + "kata ".repeat(length - 1) }];
      const validate = () => validateOpening(draft, brief);
      if (length < min || length > max) expect(validate).toThrow(/kata/);
      else expect(validate).not.toThrow();
    }
  });

test("prose guidance is on by default, with an explicit opt out", async () => {
  const { usesProseGuidance } = await import("./server/prompts");
  const original = process.env.STORY_PROSE_GUIDANCE;
  try {
    delete process.env.STORY_PROSE_GUIDANCE;
    expect(usesProseGuidance()).toBe(true);
    process.env.STORY_PROSE_GUIDANCE = "off";
    expect(usesProseGuidance()).toBe(false);
  } finally {
    if (original === undefined) delete process.env.STORY_PROSE_GUIDANCE;
    else process.env.STORY_PROSE_GUIDANCE = original;
  }
});
