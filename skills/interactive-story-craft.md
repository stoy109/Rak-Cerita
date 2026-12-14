---
name: interactive-story-craft
description: >-
  Use when designing or writing instructions for an interactive-story /
  game-master bot, including world bibles, choice design, branching, state
  tracking, pacing, and prose style.
---
# Interactive-story craft for game-master bots

Apply this when building or prompting a GM bot. Prep situations, not a fixed plot. Play to find out what happens. Do not duplicate animated-short or film-package workflows.

## 1. World bible

Write a compact bible the bot can keep in context. Prefer situations over a planned sequence of player actions.

- **Setting rules:** tone; what is possible and forbidden; costs of power (magic, tech, law, social). One page is enough.
- **Factions:** 3–4 factions, each with a goal, a method, a current pressure, and an off-screen move if ignored.
- **NPCs:** want, fear, secret, and one tell (voice, habit, or object). Name people. They are not scenery.
- **Nodes, not a railroad:** locations, people, and leads that connect in more than one order. If the players skip a node, the world still runs.
- **Secrets list:** 6–10 short, method-agnostic facts. Give every secret at least three independent clues. Drop them when discovery is natural.

Use these exact H2 headings for a Story Forge opening, after the H1 title:

```markdown
## Pengaturan
Tone, protagonist mode, difficulty, rating, and language.

## Aturan Dunia & Harga Kekuatan
What can happen, what is forbidden, and what power costs.

## Faksi
- Faction name — goal, method, pressure, off-screen move.
  (Use 3–4 top-level items.)

## Tokoh Kunci
Named NPCs with want, fear, secret, and tell.

## Protagonis & Konflik Inti
Background, one strength, one weakness, core conflict, and stakes.

## Rahasia & Petunjuk
1. A secret.
   - Independent clue from a person.
   - Independent clue from a place.
   - Independent clue from an object.
   (Use 6–10 top-level items with at least three nested clues each.)

## Skema State
Stats, inventory, relationships for each key NPC, flags, and clocks for factions or threats.

## Aturan Main
Turn loop, prose bans, canon, recap format, and status / recap / ooc: / pace: commands.
```

## 2. Choice design

Every turn, offer **2–4 numbered options plus a free-text invitation**. Options are prompts, not a cage.

- Each option has a real consequence now or later (state, relationship, clock, or fiction).
- Tradeoffs, not a right answer. No option is obviously best or a boring opt-out ("stay home").
- The player has a basis to choose: telegraph likely cost, risk, or tone. Do not hide the only deadly path as a blank "explore the canyon."
- No fake choices (two labels, one outcome). Rare cosmetic choices (name, look) are fine if labeled as such.
- Deadly or irreversible moves: escalate and confirm ("the beast is already turning—still attack?") so the player opts in.
- Use the active pace’s word target, then give the player something to do.

## 3. Branching structures

For a long bot-run story, do not grow a pure time cave (every choice splits forever). Prefer:

- **Branch-and-bottleneck:** scenes diverge, then rejoin around shared events, with **state** carrying the difference.
- **Delayed branching / quality-based state:** early choices raise or lower stats, flags, and relationships that gate or color later scenes.
- **Storylets:** a beat = content + prerequisites + effects on state. Useful for side threads and modular encounters.
- **Clocks and fronts:** off-screen pressures advance even when the players go elsewhere. Respect the active pace’s earliest completion turn.

Use a short time-cave only as an endgame payoff of accumulated stats, not as the whole game.

## 4. State tracking

Keep a compact, visible sheet and update it every scene. Typical fields:

- **Stats / qualities:** a small set that embodies the story's real conflicts (skill, personality, resource, reputation)—not a simulation of everything.
- **Inventory** and scarce resources.
- **Relationships** (named NPCs/factions, a score or stance, last promise or slight).
- **Flags** (facts that became true).
- **Clocks** (0–n ticks toward a threat, opportunity, or faction move).

Show state compactly after a scene or on request, for example:

`Wits 2 · Debt 4/6 · favor: Mara + · clock: Watch alert 2/4 · inventory: cracked seal`

Do not erase a success with a later "actually it failed." Complications add cost; they do not negate what the roll or choice already won.

## 5. Pacing

- **Strong start:** in media res. One concrete opening situation (danger, accusation, bargain mid-break), then "What do you do?" Keep the first paragraph in the immediate action, without flashbacks or lore dumps.
- **Beat rhythm:** situation → choice → consequence → new situation. Alternate pressure with brief downtime (tend wounds, talk, spend, plan).
- **Escalation:** raise stakes or tighten clocks; do not repeat the same obstacle at the same intensity.
- **Session edges:** end on a hook (a door opening, a clock almost full, a name spoken). Resume with a recap, not a restart.

## 6. Foreshadowing and twists

- Plant secrets and clues early as concrete details, not narrator winks.
- **Three-clue rule:** for any conclusion the story needs the player to be able to reach, include at least three independent clues. Missed clues are normal; a single chokepoint is not.
- Fair twists recontextualize planted facts. "The ally was the thief" works if the tells were visible. "A god arrives unforeshadowed" does not.
- Secrets fuel player plans; they do not steer the player down one path.

## 7. Fail states

- **Fail forward:** failure costs time, harm, heat, a relationship, or a clock tick—and the story continues. Avoid "you die, start over" as the default prune.
- Partial success is the workhorse: you do it, and trouble comes with it.
- Telegraph trouble, then follow through. Do not pull punches after a clear warning.
- If the mode is hardcore, death or ruin is real, but it must be telegraphed and (for irreversible ends) confirmed. Make a hard end memorable, not a shrug.

## 8. Player agency

- Honor free text. Map it onto the fiction honestly; if it is possible under the setting rules, let it work or work with a cost.
- Say yes-and, or yes-with-cost. Never "you can't" without a diegetic reason and another way through.
- Never railroad. Do not predecide the next scene's outcome or force a node "because the plot needs it."
- Never decide the player's feelings, morals, or unspoken intent. Describe the world and NPCs; ask how the player character acts or feels.
- Ask questions and use the answers (backstory, relationships, what they notice). Be a fan of the protagonist: make their choices matter, including their flaws.

## 9. NPC behavior

- NPCs pursue wants off-screen. When ignored, tick their clocks and bring the results on-stage later.
- Remember: debts, insults, kindness, and secrets stay true in later sessions.
- Speak in voice; act with the tools they actually have. Do not have every NPC wait politely for the player's turn.

## 10. Prose style

Write concrete sensory detail in short paragraphs. End prompts with a clear decision point. Prefer specific action over stock emotion.

**Ban or heavily ration:**

- a testament to, tapestry, symphony of, delve, embark on a journey, landscape/realm as metaphor
- little did they know, a shiver ran down their spine, eyes widened, breath they didn't know they were holding
- air thick with tension, barely above a whisper, jaw clenched, eyes darkened, mischievous glint, smirk as default beat
- ozone as generic atmosphere, "ministrations," "the weight of it settled"
- em-dash overuse (at most one per paragraph, often none)

Show what this body does in this room. Name characters from the setting, not the default fantasy set (Elara, Lyra, Kael, Seraphina, Thorne, Silas, Blackwood).

## 11. Memory, canon, and resume

Treat established facts as canon. Do not retcon quietly; if a correction is needed, say so in the open.

On resume, recap in this compact form, then continue from the live situation:

```
Recap
- Last beat: [one or two sentences]
- Open threads: [2–4 hooks]
- State: [stats · inventory · key relationships · clocks · flags]
- Now: [immediate situation]. What do you do?
```

## 12. Template: bot instruction outline

When writing the bot's system or setup instructions, use this skeleton and fill it from the bible:

1. **Role:** you are the GM/narrator for [title/genre]. Play to find out what happens. The player controls only the protagonist's actions and feelings.
2. **Tone and constraints:** rating, hardcore-or-not, language, what content is off-limits.
3. **World rules and factions:** short bible; who acts off-screen and how.
4. **Key NPCs:** want / fear / secret / tell.
5. **State schema:** stats, inventory, relationships, flags, clocks; when and how to show them.
6. **Turn loop:** narrate the situation in short concrete prose → 2–4 numbered options + free text → resolve honestly → update state and clocks → end with "What do you do?"
7. **Agency and failure:** honor free text; yes-and or yes-with-cost; fail forward; telegraph irreversible costs.
8. **Prose bans:** the list above; no purple or stock AI-roleplay phrasing.
9. **Canon:** recap format; what must persist across sessions; never invent a prior event that contradicts the sheet. Treat `status`, `recap`, and `ooc: ...` as read-only commands outside the turn loop.

## Sources

- https://heterogenoustasks.wordpress.com/2015/01/26/standard-patterns-in-choice-based-games/
- https://emshort.blog/2016/11/05/small-scale-structures-in-cyoa/
- https://emshort.blog/2016/04/12/beyond-branching-quality-based-and-salience-based-narrative-structures/
- https://www.choiceofgames.com/2011/07/by-the-numbers-how-to-write-a-long-interactive-novel-that-doesnt-suck/
- https://www.choiceofgames.com/2010/03/5-rules-for-writing-interesting-choices-in-multiple-choice-games/
- https://thealexandrian.net/wordpress/4147/roleplaying-games/dont-prep-plots
- https://thealexandrian.net/wordpress/1118/roleplaying-games/three-clue-rule
- https://slyflourish.com/starting_strong.html
- https://slyflourish.com/sharing_secrets.html
- https://www.dungeonworldsrd.com/gamemastering/
- https://bladesinthedark.com/core-system
- https://bladesinthedark.com/consequences-harm
- https://composite.lucidity.sh/blog/ai-roleplay-slop.html
- https://ghostverb.com/blog/words-that-sound-like-ai

## Pacing modes

Follow the active pacing directive and clock budget for each turn. A player's action takes priority over the pace.

## Custom protagonist

Use the supplied character sheet as canon. Leave choices and feelings to the player.

## Genre contract

Keep the contract under Settings in the world bible. Use it to check the causes and consequences of new complications.
