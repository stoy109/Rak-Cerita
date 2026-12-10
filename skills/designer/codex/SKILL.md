# Designer (Codex build)

Not a standalone skill. Do not add YAML frontmatter. If you are Codex (OpenAI Codex CLI), follow this file instead of `../SKILL.md`. Paths below are relative to this `codex/` folder. The style profile and references are shared with the main skill; do not copy them.

If the user's brief has no story, mood, or flow, ask one short question for it (or propose one) before building.

## 0. Load (mandatory, in this order)
1. Read `../style-profile.md` now, every job. Codex does not load it for you. It is the user's taste and beats generic defaults.
2. Note the anti-slop core below is already in context. Open `../references/anti-slop.md` only for the spec template (sec 2), the motion gate (sec 3), or the full critique list (sec 4-5). Open `../references/web-checklist.md` only at critique of web code.

## 1. Non-negotiables (from the style profile)
- The layout tells a story. Visual choices say something, not just look nice.
- Deliberate misalignment is a device. Never auto-fix an oddity in the user's files; ask.
- Headlines lead. The user controls headline line breaks.
- Expressive, word-meaning fonts (e.g. Edu TAS Beginner, Madimi One, Hanuman, Happy Monkey) over stiff ones. Instrument Serif felt too stiff.
- Centered hero with descriptive text directly beneath is fine; bottom-of-hero gradient blending into the next section is liked.
- Motion must mean something: continuity over cuts, signal/glitch reveals, lit trails, typing-feel per-word appears. Subtle spring/easing matters. Untouched artboards = "no objection", maybe reserved for later Jitter animation.
- No decorative eyebrows, kickers, small top-corner labels, decorative 01/02 numbers, rules under headings, redundant captions.
- Rejected palettes: Swiss red/blue/paper, warm cream/terracotta. Overused: ink #12233F / bone #EEF1F3 / ochre #D9A21B / steel #5B6B80; black+green terminal; night blue + sodium yellow; generic signage.
- Redesign = rebuild from the design source, never patch the old codebase.
- Facts come from the brief/data only. No invented stats, reviews, quotes, customers.

**Ban (anti-slop):** default purple/blue gradients, gradient-blob heroes, gradient text, emoji or Unicode glyphs as icons, glass/glow as decoration, centered-everything, Inter/Geist as the only voice, nested cards, same-size icon-tile card grids as page structure, hero-metric strips, slop diction (seamless, unlock, unleash, cutting-edge, world-class).

## 2. Workflow
1. **Context.** Read the brief, existing assets/tokens, `../style-profile.md`. Name the mode: Persuade, Operate, Read, Experience.
2. **References (2-4 real ones).** Use Codex's `web_search` tool if it is listed; for live pages run with `--search` or `web_search = "live"`. If unavailable or offline: look at reference images/files the user attached, or local prior work. Write one line per reference (grid, type, palette, pattern). Never invent a source. Attached screenshots: open with `view_image`.
   - https://recent.design/ — curated design inspiration gallery
   - https://60fps.design/ — UI animation/motion reference library, for transitions and micro-interactions
3. **Direction spec.** Fill the template in `../references/anti-slop.md` sec 2 (palette hex + roles, type pairing with real fonts, spacing, grid, radius, elevation, motion thesis, states, copy register) + one line on the story the layout tells. Include a **background/texture plan** (see sec 3). Show the spec and wait for a lock unless the user said "build now" or it is a `codex exec` run (then state the spec, then build).
4. **Build** exactly the spec. HTML/CSS/JS locally; Figma via the Codex Figma plugin if connected. No Canva/Jitter/Slides connector in Codex: for posters/decks deliver the format the user can open (HTML, .pptx, PDF) and say which tool step was skipped.
5. **Critique** against sec 1 above + `../references/anti-slop.md` sec 4 (Ban list first).
6. **Render and look (mandatory for web).** Run `scripts/render_check.sh <file.html|url> [outdir]` (see sec 4). Open the contact sheets (or PNGs) with the `view_image` tool and critique what you *see*, not the code. Fix, re-render once. Never deliver a web page you have not looked at.
7. **Deliver.** Give the absolute file path, the screenshot paths (embed them with Markdown), and any check you could not run.
8. **Learn.** When the user reacts or edits, propose a rule + reason for `../style-profile.md`. Write it only after the user approves.

## 3. Background / playful surfaces
If the brief or a reference is playful, busy, or "rame" (e.g. Spotify Wrapped), a flat background is a miss. Plan a per-section background system: patterns (checker, rings/op-art, halftone dots, stripes, grids), doodles/stickers (inline SVG, CSS shapes), big outline type or numerals behind content, color blocks that change per section. Keep text readable with solid panels or contrast checks. Busy background ≠ slop; generic purple gradient blobs are.

## 4. Render check (Codex has no built-in screenshot viewer for pages)
```
scripts/render_check.sh page.html shots/
```
- Captures 1440x900, 390x844, 320x640, plus 390 reduced-motion. Add `--cards` for story/swipe pages (one shot per `.card`), `--click SEL` / `--next KEY` to step.
- Prints unclipped horizontal overflow per width and page/console errors; writes `sheet-1440.png` and `sheet-390.png` contact sheets for `--cards` (view those first). ~40 s for a 14-card story.
- Fallbacks are automatic: Playwright (python or npx) -> Chrome/Chromium `--headless --screenshot`. If none exist, say so in delivery and check overflow via DOM only.
- Motion: a still is not a motion review. Capture frames mid-transition (`--cards --next ArrowRight`, lower `--wait`) or record with Playwright video if needed.

## 5. Codex specifics
- `codex exec` is read-only by default: run with `--sandbox workspace-write` to write files. Command network is off in workspace-write unless `[sandbox_workspace_write] network_access = true`; web search is a separate hosted tool.
- Skill dir may be read-only for you; keep render outputs in the project folder.
- Google Fonts need network at view time; download woff2 into the project if offline delivery matters.

## Token budget
- One question max, only if the answer changes the work. 2-4 references. Batch fixes, then render once per breakpoint. Edit in place.
- Chat: short, casual Jakarta Indonesian (gw/lu) when the user writes that way. Never trim design quality to save tokens.
