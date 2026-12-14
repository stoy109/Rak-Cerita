# Upgrade notes

All development runs used temporary story stores. The real story collection and environment files were left untouched. No dependencies were added and no commit was made.

## Phase 0 — Reliability

Fixed custom genre and tone retries, exact status and recap matching, structured errors, bounded generation and repair attempts, and reads during generation. Readers see the last committed state and a processing flag. Improved English labels and recommendation text.

Changed server.ts, story.ts, public/reader.js, public/story-brief.js and public/i18n.js. Added commands.test.ts and i18n.test.ts and expanded smoke.test.ts with fake-agent coverage. Seven tests passed.

## Phase 1a — Pacing and protagonists

Added three pacing profiles, aliases, character limits, persistent character sheets, legacy notes, and pacing metadata. The pace command changes settings without advancing the story. Writer prompts adapt length and scene timing.

Changed story.ts, server.ts, public/story-brief.js, public/i18n.js and the command, story and smoke tests. Eleven tests passed.

## Phase 1b — Genre contracts

Added seven genre profiles and a fallback in both languages under skills/genres/ (16 files). Added genres.ts and updated story.ts, server.ts and tests. New stories validate their contracts. Saved story bibles take priority. Prose guidance defaults on across models and supports STORY_PROSE_GUIDANCE. Twelve tests passed.

## Phase 2 — Reader and creator

Reworked the bilingual shelf, creator, reader, notes and Studio. Added retry and progress feedback, reload polling, suggestions, command chips, meters, Freebuff steps and scene-aware colors. The creator keeps all settings on the first screen and opens a second screen for custom characters only. Suggestions apply directly unless edited. Shared character labels follow C-CHAR.

Changed public/index.html, style.css, reader.js, bookshelf.js, story-brief.js and i18n.js. Twelve tests passed. Tests were grouped at phase boundaries, not repeated for every CSS change.

## Phase 3 — Organization and verification

Split server.ts into server/{agents,commands,errors,http,prompts,storage,turns}.ts and moved reader responsibilities into public/{ui,api,agents-ui,creator,design-ui,library,reader-render}.js. Updated README.md, package.json and skills/interactive-story-craft.md. Expanded commands.test.ts, i18n.test.ts, smoke.test.ts, story.test.ts and story-fixture.ts. Server integration tests share the smoke harness.

- STORY_DIR="$(mktemp -d)" bun test --no-env-file ./*.test.ts passed 17 tests in four files with 294 assertions and zero failures. Explicit paths and disabled environment loading kept the run isolated.
- TypeScript 5.9.3 no-emit and git diff --check passed. TypeScript was available externally, so no project typecheck script was added.
- Headless Chromium checks covered 320, 390 and 1440 px widths, reduced motion, both languages, shelf and creator, each pace with Rani, free action, choice, status, recap, pace change, reload during generation, retries with custom fields, notes, Studio, Freebuff and Peron Nol.
- Checked seven palettes across scene times and forest variants. Minimum measured contrast was 4.87 to 1 for sampled text, 3.25 to 1 for control borders and focus, and 7.86 to 1 for primary button text. Light forest error colors were adjusted for contrast.
- A temporary save with newer fields removed opened with seimbang and no custom character, preserved the bible and state on open, and accepted a turn. This simulated legacy data. An original-version executable was not used.

## Scope and open checks

B10 was skipped per the amendment to preserve existing agent directory slugs. The legacy scene.beats parser remains for CLI and Freebuff compatibility. Freebuff uses visually numbered steps. Exact visual parity, exhaustive keyboard and language combinations, physical devices, screen readers, full-duration timeouts, live AI providers and LAN or Tailscale deployment remain unverified. An authentic original-version fixture would strengthen the compatibility check.

## Start locally

```sh
cd Rak-Cerita
bun run start
```

Open http://127.0.0.1:3030/ with default settings. For an isolated run use the following command from the same directory and open http://127.0.0.1:3131/ instead.

```sh
STORY_DIR="$(mktemp -d)" PORT=3131 bun --no-env-file server.ts
```
