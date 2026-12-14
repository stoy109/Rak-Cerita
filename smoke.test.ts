import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "bun:test";
import { initial } from "./example";
import { bibleHeadings, buildRecap, defaultBrief, englishBibleHeadings, storySettings } from "./story";

import { openingProse, forgeFixture } from "./story-fixture";

test("rekap memuat empat bagian dan seluruh kelompok state", () => {
  const { state, scene } = forgeFixture("Toko Uji");
  const recap = buildRecap({ ...state, turn: 0, inventory: ["kunci"], flags: ["surat terbuka"] }, scene);
  assert.deepEqual(Object.keys(recap), ["lastBeat", "threads", "state", "now"]);
  assert.deepEqual(recap.threads, state.threads);
  assert.equal(recap.lastBeat, state.lastBeat);
  assert.match(recap.state, /Keberanian 2.*kunci.*Nara.*Loket ditutup 0\/8.*surat terbuka/);
  assert.ok(recap.now.includes(scene.location));
});

test("pindah agent, simpan hot state, konfirmasi, dan cek limit", async () => {
  const dir = await mkdtemp(join(tmpdir(), "panggung-test-"));
  const bin = join(dir, "bin");
  await mkdir(bin);
  const fixture = structuredClone(initial);
  fixture.scene.theme = "dawn";
  fixture.scene.beats = [
    { type: "thought", text: "[[whisper|Dengar.]]" },
    { type: "dialogue", text: "Kereta belum berangkat.", theme: "night" }
  ];
  const openingFixture = forgeFixture("Toko Uji");
  const calls = join(dir, "cli-calls.ndjson");
  const driver = `#!${process.execPath}
    const agent = process.argv[1].split("/").at(-1);
    if (process.argv.includes("app-server")) {
      const { createInterface } = await import("node:readline");
      for await (const line of createInterface({ input: process.stdin })) {
        const request = JSON.parse(line);
        if (request.id !== 2) continue;
        const weekly = { usedPercent: 42, windowDurationMins: 10080, resetsAt: 1900000000 };
        const result = request.method === "account/rateLimits/read" ? {
          accountId: "not-for-the-browser",
          rateLimits: { primary: weekly },
          rateLimitsByLimitId: {
            codex: { primary: weekly, secondary: null },
            lighter: { limitName: "Model ringan", primary: { usedPercent: 0, windowDurationMins: 300 } }
          }
        } : { data: [{ model: "gpt-uji", displayName: "GPT Uji" }] };
        console.log(JSON.stringify({ id: 2, result }));
        process.exit(0);
      }
    }
    if (agent === "agy" && process.argv.includes("usage")) {
      console.log(JSON.stringify({ status: "SUCCESS",
        response: "Gemini Models\tRequests Remaining\t8\t2030-01-01T09:00:00Z",
        command: { name: "usage", data: { groups: [{
          name: "Gemini Models", buckets: [
            { name: "Weekly Limit Remaining", window: "weekly", remaining_fraction: 0, reset_time: "2030-01-01T09:00:00Z" },
            { name: "Five Hour Limit Remaining", remaining_fraction: 1, reset_time: "1970-01-01T00:00:00Z" },
            { name: "Requests Remaining" }
          ]
        }] } }
      }));
      process.exit(0);
    }
    if (process.argv.includes("models")) {
      console.log({ agy: "gemini-uji\\tGemini Uji", opencode: "provider/uji", "cursor-agent": "cursor-uji - Cursor Uji" }[agent]);
      process.exit(0);
    }
    const stdin = await Bun.stdin.text();
    const input = agent === "agy" ? JSON.parse(stdin).message.content : stdin;
    if (input.startsWith("Perbaiki:") && !input.includes("Input cerita (JSON)")) {
      const draft = ${JSON.stringify(fixture)};
      draft.state.lastBeat = "Repaired compact turn";
      console.log(JSON.stringify({result:JSON.stringify(draft),session_id:crypto.randomUUID()}));
      process.exit(0);
    }
    const earlier = input.split("Jawaban langkah sebelumnya: ").at(1);
    const designInput = input.split("Adegan kanon (JSON):\\n").at(1);
    const storyMarker = input.includes("Story input (JSON):\\n") ? "Story input (JSON):\\n" : "Input cerita (JSON):\\n";
    const compact = !earlier && !designInput && !input.includes(storyMarker);
    const proseStyle = input.includes("Gaya prosa.") ? "id" : input.includes("Prose style.") ? "en" : undefined;
    const context = earlier || designInput ? {} : JSON.parse(compact && proseStyle
      ? input.split("\\n\\n").at(-1) : input.split(storyMarker).at(-1));
    const draft = context.mode === "new" ? ${JSON.stringify(openingFixture)} : ${JSON.stringify(fixture)};
    const repair = input.includes("Validasi gagal:");
    await (await import("node:fs/promises")).appendFile(${JSON.stringify(calls)},
      JSON.stringify({ mode: context.mode, premise: context.premise, repair, brief: context.brief,
        settings: context.settings, proseStyle, compact, scene: context.current_scene,
        premiseGuidance: input.includes("Premis dan prolog pemain"),
        hasCanon: Boolean(context.world_bible && context.state && context.recent_turns?.length) }) + "\\n");
    if (context.mode === "new") {
      if (context.premise === "Tanpa faksi" || (context.premise === "Perbaiki faksi" && !repair)) {
        draft.bible = draft.bible.replace("## Faksi", "## Kelompok");
      }
      if (context.premise === "Kurang petunjuk") {
        draft.bible = draft.bible.replace("   - Daftar alamat memuat kode.\\n", "");
      }
      if (context.premise === "Pembuka panjang") draft.scene.beats = [{ type: "narration", text: "Surat ".repeat(521) }];
      // The server owns the saved settings.
      draft.state.settings = { language: "en", rating: "dewasa" };
    }
    const flag = { claude:"--resume", agy:"--conversation", opencode:"--session", "cursor-agent":"--resume" }[agent];
    const flagIndex = process.argv.indexOf(flag);
    const resume = agent === "codex"
      ? process.argv.includes("resume") ? process.argv.at(-2) : undefined
      : flagIndex >= 0 ? process.argv[flagIndex + 1] : undefined;
    const id = resume ?? crypto.randomUUID();
    if (!earlier && !designInput && (compact !== Boolean(resume) ||
        (compact ? Object.keys(context).some(key=>!["action","confirmed","settings","genre_contract","turn_number","clock_status","pacing_directive","target_words","current_scene"].includes(key))
          || !context.genre_contract || !context.pacing_directive || !context.clock_status || !context.turn_number
          || Boolean(context.current_scene) !== Boolean(proseStyle)
          || !context.action || context.target_words?.join("-") !== "200-400"
          : !input.includes("Panduan test")))) process.exit(2);
    if (designInput && (input.includes("Panduan visual test") === Boolean(resume) || input.includes("Panduan test") ||
        (resume && !input.startsWith("Adegan kanon (JSON):\\n") &&
          !(await Bun.file("expect-upgrade").exists() && input.includes("Kontrak output terbaru"))) ||
        !process.cwd().endsWith("/design") || !JSON.parse(designInput).scene.beats.length ||
        !["model-visual", "model-terhenti"].includes(process.argv[process.argv.indexOf("--model") + 1]))) process.exit(7);
    if (designInput && resume && await Bun.file("lose-session").exists()) {
      console.log("No session found");
      process.exit(1);
    }
    if (earlier && (resume || process.argv[process.argv.indexOf("--model") + 1] !== "gpt-uji")) process.exit(5);
    if ((context.title === "Toko Uji" || (context.action === "langkah berisiko" && !context.confirmed)) &&
        process.argv[process.argv.indexOf("--model") + 1] !== "gpt-uji") process.exit(4);
    if (context.title === "Toko Uji") {
      if (!input.includes('"passages"') || input.includes('"theme":"dawn"')) process.exit(8);
      delete draft.scene.beats;
      draft.scene.passages = [
        {kind:"prose", text:${JSON.stringify('“Dengar.” '+openingProse)}},
        {kind:"message", direction:"in", text:"Bawa kunci cadangan."},
        {kind:"speech", text:"Ada orang di balik pintu?"}
      ];
    }
    if (context.mode === "turn" || compact) {
      if (context.action === "Wait") await Bun.sleep(350);
      if (context.action === "Overflow" || (context.action === "Repair" && !input.includes("Perbaiki:"))) draft.state.flags = Array(41).fill("flag");
      if (context.action === "format rusak") { console.log("oops"); process.exit(0); }
      if (context.action === "Catat pintu ketiga") {
        draft.state.flags = Array.from({ length: 35 }, (_, index) => "Fakta " + (index + 1));
      }
      if (context.action === "Pulihkan sesi" && resume) { console.error("No session found with id " + resume); process.exit(1); }
      if (context.action === "langkah berisiko" &&
          (!context.world_bible.includes("Fakta rahasia") || !context.state.includes("Giliran 1")
          || !context.current_scene.includes("Ongkos dalam buku besar"))) process.exit(3);
      if ((context.action === "Serahkan ke agent baru" || context.action === "Pulihkan sesi") &&
          (!context.recent_turns?.some(turn => turn.action === "Catat pintu ketiga" && turn.result === "Dilanjutkan dengan codex")
          || context.recent_turns?.some(turn => turn.action === "langkah berisiko"))) process.exit(6);
      draft.state.lastBeat = "Dilanjutkan dengan " + agent;
    }
    const text = JSON.stringify(designInput ? {
      html: '<section class="forest">' + JSON.parse(designInput).scene.beats.map((_, index) =>
        '<story-beat index="' + index + '"></story-beat>').join("") + '</section>',
      css: '.forest { color: darkgreen }', fonts: ["DM Sans"], theme: "dawn",
      highlights: [{ beat: 0, phrase: JSON.parse(designInput).scene.beats[0].text.split("\\n")[0].slice(0, 100), className: "accent" }]
    } : earlier ? { suggestion: "Kurir surat di " + earlier.split("\\n").at(-1) }
      : context.mode === "ooc" ? { ooc: "Catatan uji untuk " + context.question }
      : context.action === "langkah berisiko" && !context.confirmed
        ? { confirmation: "Pintu akan terkunci selamanya." } : draft);
    if (agent === "agy") console.log(JSON.stringify({ event: "result", result: { status: "SUCCESS", response: text, conversation_id: id } }));
    else if (agent === "opencode") console.log(JSON.stringify({ type: "text", sessionID: id, part: { text } }));
    else if (agent === "codex") {
      console.log(JSON.stringify({ type:"thread.started", thread_id:id }));
      console.log(JSON.stringify({ type:"item.completed", item:{type:"agent_message", text} }));
    }
    else if (agent === "cursor-agent") {
      if (designInput && process.argv.includes("model-terhenti")) process.exit(137);
      if (designInput) console.log("Cursor CLI startup notice");
      console.log(JSON.stringify({ type: "result", is_error: false, result: text, session_id: id }));
      await Bun.sleep(60_000);
    } else console.log(JSON.stringify({ result:text, session_id:id }));
  `;
  for (const agent of ["codex", "claude", "agy", "opencode", "cursor-agent", "freebuff"]) {
    const path = join(bin, agent);
    await Bun.write(path, driver);
    await chmod(path, 0o700);
  }
  const guide = join(dir, "craft.md");
  await Bun.write(guide, "Panduan test");
  const designer = join(dir, "designer.md");
  await Bun.write(designer, "Panduan visual test");
  const server = Bun.spawn([process.execPath, "--no-env-file", join(import.meta.dir, "server.ts")], {
    env: {
      ...process.env, PORT: "0", STORY_DIR: join(dir, "stories"), STORY_CRAFT_PATH: guide, DESIGNER_SKILL_PATH: designer,
      PATH: bin + ":" + process.env.PATH, TAILSCALE_ORIGIN: "https://cerita.example.ts.net",
      TAILSCALE_USER: "reader@example.test", LAN_HOST: "", LAN_PASSWORD: ""
    },
    stdout: "pipe", stderr: "inherit"
  });
  const ready = server.stdout.getReader();
  try {
    const { value } = await ready.read();
    const origin = new TextDecoder().decode(value).match(/http:\/\/127\.0\.0\.1:\d+/)?.[0];
    assert.ok(origin);
    const story = "/api/stories/peron-nol";
    async function request(path: string, data?: object, expected = 200, language = "id") {
      const headers = { "accept-language": language };
      const options = data === undefined ? { headers } : {
        method: "POST",
        headers: { ...headers, origin: origin!, "content-type": "application/json" },
        body: JSON.stringify(data)
      };
      const response = await fetch(origin + path, options);
      const body = await response.json();
      assert.equal(response.status, expected, JSON.stringify(body));
      return body;
    }
    const opening = await request(story);
    assert.equal((await request("/api/stories")).stories.find((item: {id:string})=>item.id==="peron-nol").pacing,undefined);
    assert.equal(opening.state.turn, 0);
    const serveHeaders = {
      "x-forwarded-host": "cerita.example.ts.net", "x-forwarded-proto": "https",
      "tailscale-user-login": "reader@example.test"
    };
    assert.equal((await fetch(origin + "/api/stories", { headers: serveHeaders })).status, 200);
    assert.equal((await fetch(origin + "/api/stories", {
      headers: { ...serveHeaders, "tailscale-user-login": "other@example.test" }
    })).status, 403);
    for (const browserOrigin of ["https://cerita.example.ts.net", "https://other.example.ts.net"]) {
      const result = await fetch(origin + "/api/recovery/absent/restore", {
        method: "POST", headers: { ...serveHeaders, origin: browserOrigin }
      });
      assert.equal(result.status, browserOrigin === "https://cerita.example.ts.net" ? 404 : 403);
    }
    const logs = join(dir, "stories", "peron-nol", "logs");
    assert.match(await Bun.file(join(logs, "index.md")).text(), /\[Pembuka\]\(000000\.md\)/);
    for (const [agent, id] of Object.entries({ codex: "gpt-uji", agy: "gemini-uji", opencode: "provider/uji", cursor: "cursor-uji" })) {
      assert.equal((await request("/api/agents/" + agent + "/models")).models[0].id, id);
    }
    const codexUsage = await fetch(origin + "/api/agents/codex/limits");
    assert.equal(codexUsage.headers.get("cache-control"), "no-store");
    assert.deepEqual((await codexUsage.json()).groups, [
      { name: "Codex", limits: [{ label: "7 hari", value: "42% terpakai", resetsAt: new Date(1900000000 * 1000).toISOString() }] },
      { name: "Model ringan", limits: [{ label: "5 jam", value: "0% terpakai" }] }
    ]);
    assert.deepEqual((await request("/api/agents/agy/limits")).groups, [{ name: "Gemini Models", limits: [
      { label: "Mingguan", value: "0% tersisa", resetsAt: "2030-01-01T09:00:00.000Z" },
      { label: "5 jam", value: "100% tersisa" },
      { label: "Requests Remaining", value: "8 tersisa" }
    ] }]);
    await request("/api/agents/opencode/limits", undefined, 404);
    const recommendationPath = "/api/story-recommendations";
    const recommendation = { agent: "codex", model: "gpt-uji", step: "premise", answers: "Dunia\nKota Bawah Laut" };
    assert.deepEqual(await request(recommendationPath, recommendation), { suggestion: "Kurir surat di Kota Bawah Laut" });
    await request(recommendationPath, { ...recommendation, step: "world" }, 400);
    const manualRecommendation = { ...recommendation, agent: "freebuff", model: undefined, step: "title" };
    assert.match((await request(recommendationPath, manualRecommendation, 202)).prompt, /Kota Bawah Laut/);
    await request(recommendationPath, { ...manualRecommendation, freebuffResponse: "{}" }, 422);
    assert.deepEqual(await request(recommendationPath, {
      ...manualRecommendation, freebuffResponse: JSON.stringify({ suggestion: "Surat dari Palung" })
    }), { suggestion: "Surat dari Palung" });
    assert.equal((await request("/api/stories")).stories.length, 1);
    for (const lang of ["id","en"]) {
      for (const genre of ["fantasi","misteri","horor","fiksi-ilmiah","petualangan","romansa","drama"]) {
        const profile = (await Bun.file(`skills/genres/${genre}.${lang}.md`).text()).trim();
        const result = await request("/api/stories",{agent:"freebuff",premise:"Test",brief:{genre}},202,lang);
        assert.ok(result.prompt.includes(profile));
        assert.ok(result.prompt.includes(lang==="en"?"Conflict sanity.":"Aturan kewarasan konflik."));
        assert.ok(result.prompt.includes(lang==="en"?"Write natural, plain English":"Tulis bahasa Indonesia yang terdengar alami"));
      }
    }
    const englishOpening = { agent: "freebuff", title: "Test Shop", premise: "A mysterious letter. Genre: science fiction. Tone: dark. Rating: adult." };
    const openingPrompt = (await request("/api/stories", englishOpening, 202, "en")).prompt;
    assert.match(openingPrompt, /You are the GM of an interactive story/);
    assert.match(openingPrompt, /The player's premise and prologue/);
    assert.match(openingPrompt, /## World Rules & Cost of Power/);
    assert.doesNotMatch(openingPrompt, /Jadilah GM|## Aturan Dunia/);
    assert.equal(JSON.parse(openingPrompt.split("Story input (JSON):\n").at(-1)!).brief.tone, "gelap");
    assert.equal(JSON.parse(openingPrompt.split("Story input (JSON):\n").at(-1)!).brief.genre, "fiksi-ilmiah");
    const englishFixture = forgeFixture("Test Shop");
    const unlocalized = { ...englishOpening, freebuffResponse: JSON.stringify(englishFixture) };
    assert.match((await request("/api/stories", unlocalized, 422, "en")).error, /missing the heading ## Settings/);
    for (const [index, heading] of bibleHeadings.entries()) {
      englishFixture.bible = englishFixture.bible!.replace("## " + heading, "## " + englishBibleHeadings[index]);
    }
    for (const [key,value] of Object.entries({"Kontrak Genre":"Genre Contract","Konflik inti":"Core conflicts","Komplikasi sah":"Valid complications","Dilarang":"Off-limits","Ritme":"Rhythm","Diksi":"Diction"})) {
      englishFixture.bible = englishFixture.bible!.replace(key,value);
    }
    const englishStory = await request("/api/stories", {
      ...englishOpening, freebuffResponse: JSON.stringify(englishFixture)
    }, 201, "en");
    assert.equal(englishStory.state.settings.language, "en");
    assert.equal(englishStory.state.settings.rating, "dewasa");
    const englishTurnPath = "/api/stories/" + englishStory.id + "/turn";
    const idPrompt = (await request(englishTurnPath, {
      agent: "freebuff", text: "Buka surat", revision: englishStory.revision
    }, 202)).prompt;
    assert.match(idPrompt, /Story input/);
    assert.equal(JSON.parse(idPrompt.split("Story input (JSON):\n").at(-1)!).settings.language, "en");
    const englishDesign = (await request("/api/stories/" + englishStory.id + "/design", {
      agent: "freebuff", sceneKey: englishStory.sceneKey
    }, 202, "en")).prompt;
    assert.match(englishDesign, /Current output contract/);
    assert.match(englishDesign, /Canonical scene \(JSON\):/);
    const englishAction = { agent: "codex", text: "Open the letter", revision: englishStory.revision };
    const englishNext = await request(englishTurnPath, englishAction, 200, "en");
    assert.equal(englishNext.state.settings.language, "en");
    assert.equal(englishNext.state.settings.genre, "fiksi-ilmiah");
    const englishSave = Bun.file(join(dir, "stories", englishStory.id, "current_scene.md"));
    const readEnglishSession = async () => JSON.parse((await englishSave.text()).split("\n```json\n").at(-1)!.split("\n```")[0]!).session;
    const sessionInEnglish = await readEnglishSession();
    assert.equal(sessionInEnglish.promptLanguage, "en");
    const stillEnglish = await request(englishTurnPath, { ...englishAction, revision: englishNext.revision }, 200, "en");
    assert.equal((await readEnglishSession()).id, sessionInEnglish.id);
    const indonesianPrompt = await request(englishTurnPath, { ...englishAction, revision: stillEnglish.revision });
    assert.equal((await readEnglishSession()).id, sessionInEnglish.id);
    assert.equal(indonesianPrompt.state.settings.language, "en");
    assert.equal((await request(story+"/turn",{revision:opening.revision,text:"pace: fast"},400)).field,"pacing");
    const undoPath = story + "/rollback";
    const logPath = story + "/log";
    const openingLog = (await request(logPath)).turns;
    assert.deepEqual(openingLog.map((turn: { turn: number }) => turn.turn), [0]);
    assert.equal(openingLog[0].result, opening.state.lastBeat);
    assert.equal(openingLog[0].action, undefined);
    assert.equal(opening.canRollback, false);
    await request(undoPath, { revision: opening.revision }, 409);
    const firstAdvance = await request(story + "/turn", { agent: "demo", choice: 0, revision: opening.revision });
    assert.equal(firstAdvance.canRollback, true);
    const firstLog = (await request(logPath)).turns;
    assert.deepEqual(firstLog.map((turn: { turn: number }) => turn.turn), [1, 0]);
    assert.equal(firstLog[0].action, opening.scene.choices[0]);
    assert.equal(firstLog[0].result, firstAdvance.state.lastBeat);
    assert.equal((await request(story)).revision, firstAdvance.revision);
    const rewound = await request(undoPath, { revision: firstAdvance.revision });
    assert.deepEqual(rewound.state, opening.state);
    assert.deepEqual(rewound.scene, opening.scene);
    assert.equal(rewound.canRollback, false);
    assert.deepEqual((await request(logPath)).turns, openingLog);
    assert.equal(await Bun.file(join(logs, "000001.md")).exists(), false);
    assert.doesNotMatch(await Bun.file(join(logs, "index.md")).text(), /000001\.md/);
    const abandoned = (await readdir(logs)).find(name => name.startsWith("undone-000001-"));
    assert.ok(abandoned);
    assert.ok((await Bun.file(join(logs, abandoned)).text()).includes(firstAdvance.state.lastBeat));
    const replay = await request(story + "/turn", { agent: "demo", choice: 0, revision: rewound.revision });
    assert.notEqual(replay.revision, firstAdvance.revision);
    await request(undoPath, { revision: firstAdvance.revision }, 409);
    const rewoundAgain = await request(undoPath, { revision: replay.revision });
    const advanced = await request(story + "/turn", { agent: "demo", choice: 2, revision: rewoundAgain.revision });
    assert.equal(advanced.state.clocks[0].value, 1);
    assert.match(advanced.state.lastBeat, /terjepit/);
    const entry = (await request("/api/stories")).stories.find((item: { id: string }) => item.id === "peron-nol");
    assert.equal(entry.turn, 1);
    assert.equal(entry.sceneTitle, advanced.scene.title);
    assert.equal(entry.lastBeat, advanced.state.lastBeat);
    assert.ok(Number.isFinite(Date.parse(entry.updatedAt)));
    await request(story + "/turn", { agent: "demo", choice: 0, revision: opening.revision }, 409);
    await request(story + "/turn", { agent: "codex", text: "format rusak", revision: advanced.revision }, 502);
    assert.equal((await request(story)).revision, advanced.revision);

    const pending = await request(story + "/turn", {
      agent: "codex", model: "gpt-uji", text: "langkah berisiko", revision: advanced.revision
    });
    assert.equal(pending.state.turn, 1);
    assert.equal(pending.canRollback, false);
    await request(undoPath, { revision: pending.revision }, 409);
    assert.equal((await request(story)).pending.message, "Pintu akan terkunci selamanya.");
    assert.equal(await Bun.file(join(logs, "000002.md")).exists(), false);
    const next = await request(story + "/turn", { agent: "claude", confirm: true, revision: pending.revision });
    assert.equal(next.state.turn, 2);
    assert.equal(next.state.lastBeat, "Dilanjutkan dengan claude");
    assert.match(await Bun.file(join(dir, "stories/peron-nol/state.md")).text(), /Giliran 2/);
    assert.match(await Bun.file(join(dir, "stories/peron-nol/current_scene.md")).text(), /Dengar\./);
    for (const name of ["world_bible.md", "state.md", "current_scene.md"]) {
      assert.match(await Bun.file(join(dir, "stories", "peron-nol", name)).text(), /\(logs\/index\.md\)/);
    }
    const completedLog = await Bun.file(join(logs, "000002.md")).text();
    assert.match(completedLog, /langkah berisiko/);
    assert.match(completedLog, /\(000001\.md\)/);
    assert.match(completedLog, /\(\.\.\/state\.md\)/);
    assert.match(completedLog, /Kereta belum berangkat/);

    const listCalls = async () => (await Bun.file(calls).text()).trim().split("\n").map(line => JSON.parse(line));
    assert.ok((await listCalls()).some(call => call.compact && call.proseStyle === "en" &&
      call.scene.includes("Kereta belum berangkat")));
    const fromPremise = await request("/api/stories", { premise: "Surat dari palung." }, 201);
    assert.ok(fromPremise.scene.beats[1].text.trim().split(/\s+/u).length > 260);
    assert.deepEqual(fromPremise.state.settings, storySettings(defaultBrief));
    assert.deepEqual((await listCalls()).at(-1).brief, defaultBrief);
    const storyRoot = join(dir, "stories");
    const foldersBefore = (await readdir(storyRoot)).sort();
    const callCount = (await listCalls()).length;
    const invalidBrief = await request("/api/stories", { premise: "Surat", brief: { tone: 123 } }, 400);
    assert.match(invalidBrief.error, /Suasana harus berupa teks satu baris/);
    assert.equal((await listCalls()).length, callCount);
    for (const [premise, message] of [
      ["Tanpa faksi", /heading ## Faksi/],
      ["Kurang petunjuk", /Rahasia #1 hanya punya 2 petunjuk/],
      ["Pembuka panjang", /150–450 kata/]
    ] as const) {
      const invalid = await request("/api/stories", { premise }, 502);
      assert.match(invalid.error, message);
      const attempts = (await listCalls()).filter(call => call.premise === premise);
      assert.deepEqual(attempts.map(call => call.repair), [false, true]);
    }
    assert.deepEqual((await readdir(storyRoot)).sort(), foldersBefore);
    const fixed = await request("/api/stories", {
      premise: "Perbaiki faksi", brief: { genre: "fantasi", tone: "komedi", difficulty: "hardcore", protagonist: "bikin-sendiri", protagonistNote: "Nara, kurir" }
    }, 201);
    assert.equal(fixed.state.settings.tone, "komedi");
    assert.equal(fixed.state.settings.difficulty, "hardcore");
    assert.equal(fixed.state.settings.genre, "fantasi");
    assert.equal((await listCalls()).at(-1).brief.genre, "fantasi");
    assert.equal((await listCalls()).at(-1).brief.character.vibe, "Nara, kurir");

    const checkPath = "/api/stories/" + fromPremise.id;
    const seen = (await listCalls()).length;
    const commandInput = { revision: fromPremise.revision };
    const statusResult = await request(checkPath + "/turn", { ...commandInput, text: " status " });
    assert.deepEqual(statusResult, { command: "status", status: fromPremise.recap.state });
    assert.deepEqual(await request(checkPath + "/turn", { ...commandInput, text: "recap" }), {
      command: "recap", recap: fromPremise.recap
    });
    assert.equal((await listCalls()).length, seen);
    const question = "Gimana aturan kuncinya?";
    assert.deepEqual(await request(checkPath + "/turn", { ...commandInput, agent: "codex", text: "ooc: " + question }), {
      command: "ooc", ooc: "Catatan uji untuk " + question
    });
    const oocCall = (await listCalls()).at(-1);
    assert.equal(oocCall.mode, "ooc");
    assert.equal(oocCall.proseStyle, undefined);
    assert.deepEqual(oocCall.settings, fromPremise.state.settings);
    assert.deepEqual(await request(checkPath), fromPremise);
    assert.equal(await Bun.file(join(storyRoot, fromPremise.id, "logs", "000001.md")).exists(), false);

    const initialRequest = {
      title: "Toko Uji", premise: "Sebuah surat.", agent: "codex",
      brief: { genre: "  Horor komedi  ", tone: "  Hangat tapi menegangkan  " }
    };
    await request("/api/stories", { ...initialRequest, model: "--help" }, 400);
    const invalidGenre = await request("/api/stories", { ...initialRequest, brief: { genre: "x".repeat(81) } }, 400);
    assert.match(invalidGenre.error, /Genre harus berupa teks satu baris/);
    const created = await request("/api/stories", { ...initialRequest, model: "gpt-uji" }, 201);
    assert.equal((await listCalls()).at(-1).brief.genre, "Horor komedi");
    assert.equal((await listCalls()).at(-1).brief.tone, "Hangat tapi menegangkan");
    const refreshed = await request("/api/stories/" + created.id);
    assert.equal(refreshed.state.settings.genre, "Horor komedi");
    assert.equal(refreshed.state.settings.tone, "Hangat tapi menegangkan");
    assert.equal(refreshed.title, "Toko Uji");
    assert.equal(refreshed.scene.prose, true);
    assert.equal(refreshed.scene.theme, undefined);
    assert.match(refreshed.scene.beats[0].text, /bergetar\.\n\nBunyi/);
    assert.deepEqual(refreshed.scene.beats[1], { type: "message", direction: "in", text: "Bawa kunci cadangan." });
    assert.equal(refreshed.session, undefined);
    const activePath = "/api/stories/" + created.id + "/turn";
    const lastSession = async (id: string) => {
      const document = await Bun.file(join(dir, "stories", id, "current_scene.md")).text();
      return JSON.parse(document.match(/\n```json\n([\s\S]*?)\n```\s*$/)![1]!).session;
    };
    const firstSession = await lastSession(created.id);
    const designPath = "/api/stories/" + created.id + "/design";
    const designRequest = { agent: "codex", model: "model-visual", sceneKey: refreshed.sceneKey };
    const designFile = Bun.file(join(dir, "stories", created.id, "scene_design.json"));
    const firstDesign = await request(designPath, designRequest);
    const firstDesignSession = (await designFile.json()).session;
    assert.notEqual(firstDesignSession.id, firstSession.id);
    assert.deepEqual(await lastSession(created.id), firstSession);
    assert.match(firstDesign.design.html, /<story-beat index="1"><\/story-beat>/);
    assert.equal(firstDesign.design.css, '.forest { color: darkgreen }');
    assert.equal(firstDesign.design.highlights[0].className, "accent");
    const cursorRequest = { agent: "cursor", model: "model-visual", sceneKey: fromPremise.sceneKey };
    const cursorDesign = await request(checkPath + "/design", cursorRequest);
    assert.match(cursorDesign.design.html, /<story-beat index="1"><\/story-beat>/);
    const stoppedDesign = await request(checkPath + "/design", {
      ...cursorRequest, model: "model-terhenti"
    }, 502);
    assert.match(stoppedDesign.error, /berhenti.*kode 137/i);
    assert.equal((await request(checkPath)).design.html, cursorDesign.design.html);
    const frame = await fetch(origin + "/scene-frame.html");
    assert.match(frame.headers.get("content-security-policy")!, /sandbox allow-scripts;/);
    assert.match(await frame.text(), /<main class="scene-design">/);
    await request(designPath, { agent: "freebuff", sceneKey: refreshed.sceneKey,
      freebuffResponse: '{"html":"<story-beat index=\\"1\\"></story-beat>","css":""}' }, 422);
    assert.equal((await request("/api/stories/" + created.id)).revision, refreshed.revision);
    assert.deepEqual((await request("/api/stories/" + created.id)).scene, refreshed.scene);
    const resumed = await request(activePath, { agent: "codex", model: "gpt-uji", text: "Catat pintu ketiga", revision: refreshed.revision });
    assert.equal(resumed.state.settings.genre, "Horor komedi");
    assert.equal(resumed.state.settings.tone, "Hangat tapi menegangkan");
    assert.deepEqual((await request("/api/stories/" + created.id)).state.flags,
      Array.from({ length: 35 }, (_, index) => "Fakta " + (index + 1)));
    assert.deepEqual(await lastSession(created.id), firstSession);
    assert.equal(resumed.design, undefined);
    await request(designPath, designRequest, 409);
    await request(designPath, { ...designRequest, sceneKey: resumed.sceneKey });
    assert.deepEqual((await designFile.json()).session, firstDesignSession);
    await designFile.write(JSON.stringify({ ...await designFile.json(), design: { beats: [] } }));
    assert.deepEqual((await request("/api/stories/" + created.id)).design, { beats: [] });
    await Bun.write(join(dir, "stories", ".agent-work", created.id, "design", "expect-upgrade"), "yes");
    const upgraded = await request(designPath, { ...designRequest, sceneKey: resumed.sceneKey, force: true });
    assert.ok(upgraded.design.html);
    assert.deepEqual((await designFile.json()).session, firstDesignSession);
    await Bun.write(join(dir, "stories", ".agent-work", created.id, "design", "lose-session"), "yes");
    await request(designPath, { ...designRequest, sceneKey: resumed.sceneKey, force: true });
    assert.notEqual((await designFile.json()).session.id, firstDesignSession.id);
    const switched = await request(activePath, { agent: "agy", text: "Serahkan ke agent baru", revision: resumed.revision });
    const switchedSession = await lastSession(created.id);
    assert.equal(switchedSession.agent, "agy");
    assert.notEqual(switchedSession.id, firstSession.id);
    const switchedBack = await request(activePath, { agent: "codex", text: "Lanjut", revision: switched.revision });
    assert.notEqual((await lastSession(created.id)).id, firstSession.id);
    const prior = await lastSession(created.id);
    const recovered = await request(activePath, { agent: "codex", text: "Pulihkan sesi", revision: switchedBack.revision });
    assert.equal(recovered.state.turn, 4);
    assert.deepEqual(recovered.state.settings, created.state.settings);
    assert.notEqual((await lastSession(created.id)).id, prior.id);
    let continued = recovered;
    for (let i = 0; i < 4; i++) {
      continued = await request(activePath, { agent: "codex", text: "Lanjut", revision: continued.revision });
    }
    const oldDetail = await request(activePath, { agent: "freebuff", text: "Cari pintu ketiga", revision: continued.revision }, 202);
    const oldContext = JSON.parse(oldDetail.prompt.split("Input cerita (JSON):\n").at(-1)!);
    assert.deepEqual(oldContext.recent_turns.map((turn: { turn: number }) => turn.turn), [3, 4, 5, 6, 7, 8]);
    assert.equal(oldContext.related_logs[0].path, "logs/000001.md");
    assert.match(oldContext.related_logs[0].excerpt, /Catat pintu ketiga/);
    const legacy = join(dir, "stories", created.id);
    await rm(join(legacy, "logs"), { recursive: true });
    const removeLogLinks = (doc: string) => doc.replace(/^\[Log cerita\].+\n/gm, "");
    const legacyState = removeLogLinks(await Bun.file(join(legacy, "state.md")).text())
      .replace("# State\n", "# State\n\nCatatan manual tetap ada.\n");
    const legacyScene = removeLogLinks(await Bun.file(join(legacy, "current_scene.md")).text())
      .replace(/\n```json\n([\s\S]*?)\n```\s*$/, (_, json) =>
        "\n```json\n" + JSON.stringify({ ...JSON.parse(json), recentTurns: oldContext.recent_turns }) + "\n```\n");
    await Bun.write(join(legacy, ".pending-turn.json"), JSON.stringify([legacyState, legacyScene]));
    assert.equal((await request("/api/stories/" + created.id)).state.turn, 8);
    assert.match(await Bun.file(join(legacy, "state.md")).text(), /Catatan manual tetap ada/);
    assert.match(await Bun.file(join(legacy, "logs", "index.md")).text(), /\(000008\.md\)/);
    assert.ok(await Bun.file(join(legacy, "logs", "000003.md")).exists());
    assert.equal(await Bun.file(join(legacy, ".pending-turn.json")).exists(), false);
    for (const agent of ["agy", "opencode", "cursor"]) {
      const created = await request("/api/stories", { title: agent, premise: "Sebuah surat.", agent }, 201);
      assert.equal(created.scene.beats[0].type, "thought");
      const session = await lastSession(created.id);
      await request("/api/stories/" + created.id + "/turn", { agent, text: "Lanjut", revision: created.revision });
      assert.deepEqual(await lastSession(created.id), session);
    }
    await Bun.write(join(legacy, "world_bible.md"), initial.bible!);
    const oldStory = await request("/api/stories/" + created.id);
    const oldContinued = await request(activePath, { agent: "codex", text: "Aksi timeline lama", revision: oldStory.revision });
    assert.equal(oldContinued.state.turn, 9);
    const oldSession = await lastSession(created.id);
    const undone = await request("/api/stories/" + created.id + "/rollback", { revision: oldContinued.revision });
    assert.deepEqual(undone.state, oldStory.state);
    assert.deepEqual(undone.scene, oldStory.scene);
    assert.equal(await lastSession(created.id), undefined);
    assert.match(await Bun.file(join(legacy, "state.md")).text(), /Catatan manual tetap ada/);
    const alternate = { agent: "freebuff", text: "Aksi timeline lama", revision: undone.revision };
    const alternatePrompt = (await request(activePath, alternate, 202)).prompt;
    const alternateContext = JSON.parse(alternatePrompt.split("Input cerita (JSON):\n").at(-1)!);
    assert.ok(!alternateContext.recent_turns.some((turn: { turn: number }) => turn.turn === 9));
    assert.ok(!alternateContext.related_logs.some((log: { excerpt: string }) => log.excerpt.includes(alternate.text)));
    await request(activePath, { ...alternate, agent: "codex", text: "Pilih jalan lain" });
    assert.notEqual((await lastSession(created.id)).id, oldSession.id);

    const freebuffOpening = { agent: "freebuff", title: "Toko Freebuff", premise: "Sebuah surat." };
    assert.match((await request("/api/stories", freebuffOpening, 202)).prompt, /Toko Freebuff/);
    await request("/api/stories", { ...freebuffOpening, freebuffResponse: "{}" }, 422);
    await request("/api/stories", {
      ...freebuffOpening, freebuffResponse: JSON.stringify({
        ...fixture, scene: { ...fixture.scene, passages: [{ kind: "message", text: "Arah belum ada." }] }
      })
    }, 422);
    const invalidManual = await request("/api/stories", {
      ...freebuffOpening, freebuffResponse: JSON.stringify({ ...openingFixture, bible: openingFixture.bible!.replace("## Faksi", "## Kelompok") })
    }, 422);
    assert.match(invalidManual.error, /heading ## Faksi/);
    await request("/api/stories", { ...freebuffOpening, freebuffResponse: JSON.stringify(openingFixture) }, 201);
    const longOpening = { agent: "freebuff", premise: "Kota membeku. ".repeat(420) + "Petunjuk terakhir tersembunyi di atap. **Tone:** gelap. Rating: dewasa." };
    const manualPrompt = await request("/api/stories", longOpening, 202);
    assert.match(manualPrompt.prompt, /Petunjuk terakhir tersembunyi di atap/);
    const unnamed = await request("/api/stories", {
      ...longOpening, freebuffResponse: JSON.stringify(forgeFixture("Kota Membeku"))
    }, 201);
    assert.equal(unnamed.title, "Kota Membeku");
    assert.equal(unnamed.state.settings.tone, "gelap");
    assert.equal(unnamed.state.settings.rating, "dewasa");
    const freebuffTurn = { agent: "freebuff", text: "Hubungi Nara.", revision: next.revision };
    const freebuffPrompt = (await request(story + "/turn", freebuffTurn, 202)).prompt;
    const freebuffContext = JSON.parse(freebuffPrompt.split("Input cerita (JSON):\n").at(-1)!);
    assert.equal(freebuffContext.action, "Hubungi Nara.");
    assert.match(freebuffPrompt, /Gaya prosa\./);
    assert.deepEqual(freebuffContext.recent_turns.map((turn: { turn: number }) => turn.turn), [0, 1, 2]);
    assert.equal(freebuffContext.recent_turns[2].action, "langkah berisiko");
    assert.equal(freebuffContext.recent_turns[2].result, "Dilanjutkan dengan claude");
    assert.doesNotMatch(freebuffContext.current_scene, /"recentTurns"/);
    assert.equal((await request(story)).revision, next.revision);
    const imported = await request(story + "/turn", { ...freebuffTurn, freebuffResponse: JSON.stringify(fixture) });
    assert.equal(imported.state.turn, 3);
    await request(story + "/turn", { ...freebuffTurn, freebuffResponse: JSON.stringify(fixture) }, 409);
    const legacyPhoto = "24c56559-316e-4fa5-b5b8-7db3b234c0e2.webp";
    const storyDir = join(dir, "stories", "peron-nol");
    await Bun.write(join(storyDir, "characters", legacyPhoto), Bun.file(join(import.meta.dir, "public/peron-nol.webp")));
    await Bun.write(join(storyDir, "characters.json"), JSON.stringify({ Nara: legacyPhoto }));
    await request(story + "/characters", {}, 404);
    await request(story + "/characters/" + legacyPhoto, undefined, 404);
    assert.equal((await request(story)).images, undefined);
    assert.equal((await fetch(origin + story + "/turn", { method: "POST", body: "{}" })).status, 403);

    assert.equal((await fetch(origin + story + "/delete", { method: "POST" })).status, 403);
    assert.deepEqual(await request(story + "/delete", {}), { id: "peron-nol" });
    assert.deepEqual(await request(story + "/delete", {}), { id: "peron-nol" });
    await request(story, undefined, 404);
    await request(story + "/turn", { agent: "demo", choice: 0, revision: opening.revision }, 404);
    assert.equal((await request("/api/stories")).stories.some((entry: { id: string }) => entry.id === "peron-nol"), false);
    const archived = join(dir, "stories", ".deleted-stories", "peron-nol");
    assert.ok(await Bun.file(join(archived, "state.md")).exists());
    assert.ok(await Bun.file(join(archived, "current_scene.md")).exists());
    assert.ok(await Bun.file(join(archived, "characters", legacyPhoto)).exists());
    assert.ok(await Bun.file(join(archived, "logs", "000003.md")).exists());

    const recoveryPath = "/api/recovery/peron-nol";
    const day = 24 * 60 * 60 * 1000;
    const listed = (await request("/api/recovery")).stories[0];
    assert.equal(listed.id, "peron-nol");
    assert.equal(Date.parse(listed.expiresAt) - Date.parse(listed.deletedAt), 30 * day);
    const restored = await request(recoveryPath + "/restore", {});
    assert.equal(restored.turn, imported.state.turn);
    assert.ok(await Bun.file(join(storyDir, "characters", legacyPhoto)).exists());
    assert.deepEqual((await request("/api/recovery")).stories, []);
    await request(recoveryPath + "/purge", {}, 404);
    await request(story);

    await request(story + "/delete", {});
    await rm(join(archived, ".deleted-at"));
    assert.equal((await request("/api/recovery")).stories[0].id, "peron-nol");
    await Bun.write(join(archived, ".deleted-at"), new Date(Date.now() - 29 * day).toISOString());
    assert.equal((await request("/api/recovery")).stories[0].id, "peron-nol");
    await Bun.write(join(archived, ".deleted-at"), new Date(Date.now() - 31 * day).toISOString());
    await request(recoveryPath + "/restore", {}, 410);
    assert.deepEqual((await request("/api/recovery")).stories, []);
    assert.equal(await Bun.file(join(archived, "world_bible.md")).exists(), false);

    await request("/api/stories/" + unnamed.id + "/delete", {});
    await request("/api/recovery/" + unnamed.id + "/purge", {});
    await request("/api/recovery/" + unnamed.id + "/restore", {}, 404);

    const prologue = "Reno pindah ke asrama putra. Guru menyuruhnya duduk di sebelah enam murid yang selalu dihindari sekelas. Ruangan langsung sunyi.";
    for (const [agent, model, premiseGuidance] of [
      ["codex", undefined, true],
      ["codex", "auto", true],
      ["agy", "gemini-4-hydrogen", true],
      ["claude", "opus", true]
    ] as const) {
      await request("/api/stories", { agent, model, premise: prologue }, 201);
      const call = (await listCalls()).at(-1);
      assert.equal(call.premise, prologue);
      assert.equal(call.proseStyle, premiseGuidance ? "id" : undefined, model ?? agent);
      assert.equal(call.premiseGuidance, premiseGuidance, model ?? agent);
    }

    let handoff = await request("/api/stories/" + created.id);
    for (const [agent, model, proseStyle, compact] of [
      ["agy", "gemini-4-hydrogen-medium", "id", false],
      ["agy", "muse-ember", "id", false],
      ["agy", "muse-ember", "id", true],
      ["agy", "muse-spark", "id", false],
      ["agy", "claude-sonnet-5", "id", false],
      ["opencode", "provider/qwen", "id", false],
      ["opencode", "google/gemini-4-hydrogen", "id", false],
      ["cursor", "auto", "id", false],
      ["claude", "opus", "id", false]
    ] as const) {
      const before = await lastSession(created.id);
      handoff = await request(activePath, { agent, model, text: "Lanjut", revision: handoff.revision });
      const call = (await listCalls()).at(-1);
      assert.equal(call.proseStyle, proseStyle, model);
      assert.equal(call.compact, compact, model);
      assert.equal((await lastSession(created.id)).id === before.id, compact, model);
      assert.match(call.scene, /Kereta belum berangkat/, model);
      assert.equal(call.hasCanon, !compact, model);
    }
    for (const pacing of ["slow-burn","seimbang","sat-set"]) {
      const made = await request("/api/stories",{agent:"codex",premise:"Uji",brief:{pacing,protagonist:"bikin-sendiri",character:{name:"Kurir"}}},201);
      assert.equal(made.state.settings.pacing,pacing);
      assert.equal(made.state.settings.character.name,"Kurir");
      const url = "/api/stories/"+made.id;
      const logs = await request(url+"/log");
      const changed = await request(url+"/turn",{revision:made.revision,text:pacing==="sat-set" ? "/pace slow burn" : "pace: fast"});
      assert.equal(changed.story.state.turn,0);
      assert.notEqual(changed.story.revision,made.revision);
      assert.deepEqual(await request(url+"/log"),logs);
    }
    const prePacingFixture = await request("/api/stories",{agent:"codex",premise:"Legacy"},201);
    const legacyDir = join(dir,"stories",prePacingFixture.id);
    const legacyPath = "/api/stories/"+prePacingFixture.id;
    const statePath = join(legacyDir,"state.md");
    const biblePath = join(legacyDir,"world_bible.md");
    const before = await Bun.file(statePath).text();
    const oldState = before.replace(/"pacing":\s*"seimbang",?/,"").replace(/,\s*}/g,"}");
    const oldBible = (await Bun.file(biblePath).text()).replace(/### Kontrak Genre[\s\S]*?(?=## )/,"");
    await Bun.write(statePath, oldState);
    await Bun.write(biblePath, oldBible);
    const saved = await request(legacyPath);
    assert.equal(saved.state.settings.pacing,undefined);
    assert.equal(await Bun.file(statePath).text(),oldState);
    const summaries = (await request("/api/stories")).stories;
    const summary = summaries.find((item: {id:string})=>item.id===prePacingFixture.id);
    assert.equal(summary.pacing,"seimbang");
    assert.equal(summary.rating,"pg13");
    const invalidPace=await request(legacyPath+"/turn",{revision:saved.revision,text:"pace: turbo"},400,"en");
    assert.equal(invalidPace.code,"invalid_field");
    assert.equal(invalidPace.field,"pacing");
    assert.match(invalidPace.error,/Unknown pace/);
    const invalidCharacter=await request("/api/stories",{premise:"Test",brief:{protagonist:"bikin-sendiri",character:{name:123}}},400,"en");
    assert.equal(invalidCharacter.field,"character.name");
    assert.match(invalidCharacter.error,/Character name/);
    const oldAction={text:"Status quo? Aku tetap di sini",revision:saved.revision};
    const oldPrompt=await request(legacyPath+"/turn",{...oldAction,agent:"freebuff"},202);
    assert.match(oldPrompt.prompt,/Jaga genre dan nada/);
    const oldNext=await request(legacyPath+"/turn",{...oldAction,agent:"claude"});
    assert.equal(oldNext.state.turn,1);
    assert.equal(await Bun.file(biblePath).text(),oldBible);
    const fresh = await request("/api/stories", {agent:"codex", premise:"Uji"}, 201);
    const path = "/api/stories/" + fresh.id;
    const post = (text: string, expected = 200) => request(path + "/turn", {agent:"claude", revision:fresh.revision, text}, expected);
    const attemptsBefore = (await listCalls()).length;
    assert.equal((await post("Overflow",502)).code, "agent_invalid");
    assert.equal((await listCalls()).length, attemptsBefore+2);
    const wait = post("Wait");
    await Bun.sleep(120);
    assert.equal((await request(path)).processing, true);
    assert.equal((await request(path + "/log")).processing, true);
    const waited = await wait;
    assert.equal(waited.processing, false);
    const compactRepair = await request(path+"/turn",{agent:"claude",revision:waited.revision,text:"Overflow"});
    assert.equal(compactRepair.state.lastBeat,"Repaired compact turn");
    const repairBefore=(await listCalls()).length;
    assert.equal((await request(path + "/turn", {agent:"codex", revision:compactRepair.revision, text:"Repair"})).state.turn,3);
    assert.equal((await listCalls()).length,repairBefore+2);
  } finally {
    server.kill();
    await server.exited;
    await rm(dir, { recursive: true, force: true });
  }
}, 15_000);
