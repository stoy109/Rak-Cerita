import assert from "node:assert/strict";
import { chmod, mkdir, mkdtemp, readdir, rm } from "node:fs/promises";
import { join } from "node:path";
import { tmpdir } from "node:os";
import { test } from "bun:test";
import { initial } from "./example";
import { bibleHeadings, buildRecap, defaultBrief, storySettings } from "./story";

const openingProse = "Di bengkel, sekrup-sekrup bergetar.\n\nBunyi itu berhenti begitu pintu ditutup. "
  + "Di atas meja, sebuah surat licin meluncur sendiri ke arah tungku. Nara menahan ujungnya dengan tang, "
  + "tapi cap lilinnya mulai memerah. Di luar, petugas loket menggedor pintu dan meminta kunci cadangan. "
  + "Pegangan pintu tertekuk. Nara menoleh ke jendela yang cuma muat satu orang. Tangnya mulai panas. "
  + "Di lantai, air masuk dari celah bawah pintu dan mengalir ke sepatu Nara. "
  + "Lu bisa menarik surat itu dengan kain, tapi capnya mungkin pecah. "
  + "Kalau lu kasih kunci ke petugas, suratnya aman sebentar dan dia bisa menyegel seluruh bengkel. "
  + "Nara menggeser kakinya dari genangan. Petugas berhenti menggedor. Kunci di saku lu ikut bergetar.\n\n"
  + "Sebuah benda logam jatuh di lorong. Lewat celah pintu, lu melihat petugas itu berlutut untuk memungutnya. "
  + "Dia memegang stempel bundar yang biasa dipakai loket untuk menolak pengiriman. "
  + "Di gagangnya ada tali biru, sama seperti tali yang mengikat kotak surat dari gudang timur. "
  + "Dia menarik tangannya sebelum sempat melihat lu, tapi meninggalkan stempel itu tepat di tengah celah. "
  + "Nara mengangkat tangnya sedikit. Cap surat jadi cair di bagian tepi. "
  + "Di bawah lilin yang menetes ada huruf yang tadi tertutup. Lu mengenali tulisan tangan orang yang pagi tadi membayar ongkos kirim dengan uang pas.\n\n"
  + "Jendela berderak. Di bawahnya ada kanopi warung yang masih basah. "
  + "Dari luar jendela, pedagang itu melempar gulungan kain ke dalam bengkel. Gulungannya membentur kaki meja dan berhenti beberapa jengkal dari genangan. "
  + "Nara menahan napas saat api menyambar ujung surat. Pintu belakang terbuka sedikit karena angin, meninggalkan celah yang cukup buat satu orang lewat. "
  + "Dari gang belakang terdengar roda gerobak berhenti persis di depan ambang pintu.";

function forgeFixture(title: string) {
  const draft = structuredClone(initial);
  const sections = [
    "Misteri di bengkel surat.",
    "Surat bisa membaca alamat dengan panas. Setiap alamat yang terbaca menghabiskan satu cap lilin.",
    ["Arsip", "Loket", "Kurir", "Bengkel"].map(name =>
      `- ${name} mencari surat, memeriksa segel, dan akan mengunci rute jika waktu habis.`).join("\n"),
    "- Nara ingin membuka surat, takut ketahuan, punya kunci rahasia, dan selalu mengetuk meja.",
    "Kurir yang cekatan dan gampang panik. Surat harus diselamatkan sebelum rute ditutup.",
    Array.from({ length: 6 }, (_, index) => `${index + 1}. Fakta rahasia ${index + 1}\n`
      + "   - Nara mengenali cap.\n   - Rak surat punya bekas gores.\n   - Daftar alamat memuat kode.").join("\n"),
    "Stat keberanian, inventaris, relasi Nara, penanda, dan clock ancaman.",
    "Beri pilihan berisiko, jaga kanon, dan sediakan status, recap, serta ooc:."
  ];
  draft.bible = `# ${title}\n\n` + bibleHeadings.map((heading, index) => `## ${heading}\n${sections[index]}`).join("\n\n");
  draft.scene.beats = [{ type: "thought", text: "Dengar." }, { type: "narration", text: openingProse }];
  draft.state.stats = ["Keberanian 2"];
  draft.state.relationships = ["Nara: waspada"];
  draft.state.clocks.push({ name: "Loket ditutup", value: 0, max: 8 });
  draft.state.settings = storySettings(defaultBrief);
  return draft;
}

test("rekap memuat empat bagian dan seluruh kelompok state", () => {
  const { state, scene } = forgeFixture("Toko Uji");
  const recap = buildRecap({ ...state, turn: 0, inventory: ["kunci"], flags: ["surat terbuka"] }, scene);
  assert.deepEqual(Object.keys(recap), ["lastBeat", "threads", "state", "now"]);
  assert.deepEqual(recap.threads, state.threads);
  assert.equal(recap.lastBeat, state.lastBeat);
  assert.match(recap.state, /Keberanian 2.*kunci.*Nara.*Loket ditutup 0\/8.*surat terbuka/);
  assert.ok(recap.now.includes(scene.location));
});

test("pindah agent, simpan hot state, konfirmasi, dan pasang potret", async () => {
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
      console.log(JSON.stringify({ id: 2, result: { data: [{ model: "gpt-uji", displayName: "GPT Uji" }] } }));
      process.exit(0);
    }
    if (process.argv.includes("models")) {
      console.log({ agy: "gemini-uji\\tGemini Uji", opencode: "provider/uji", "cursor-agent": "cursor-uji - Cursor Uji" }[agent]);
      process.exit(0);
    }
    const stdin = await Bun.stdin.text();
    const input = agent === "agy" ? JSON.parse(stdin).message.content : stdin;
    const earlier = input.split("Jawaban langkah sebelumnya (JSON): ").at(1);
    const designInput = input.split("Adegan kanon (JSON):\\n").at(1);
    const compact = !earlier && !designInput && !input.includes("Input cerita (JSON):\\n");
    const context = earlier || designInput ? {} : JSON.parse(input.split("Input cerita (JSON):\\n").at(-1));
    const draft = context.mode === "new" ? ${JSON.stringify(openingFixture)} : ${JSON.stringify(fixture)};
    const repair = input.includes("Validasi gagal:");
    await (await import("node:fs/promises")).appendFile(${JSON.stringify(calls)},
      JSON.stringify({ mode: context.mode, premise: context.premise, repair, brief: context.brief, settings: context.settings }) + "\\n");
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
        (compact ? Object.keys(context).some(key=>!["action","confirmed","settings","target_words"].includes(key))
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
        {kind:"prose", text:${JSON.stringify(openingProse)}},
        {kind:"message", direction:"in", text:"Bawa kunci cadangan."},
        {kind:"speech", text:"Ada orang di balik pintu?"}
      ];
    }
    if (context.mode === "turn" || compact) {
      if (context.action === "format rusak") { console.log("oops"); process.exit(0); }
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
    } : earlier ? { suggestion: "Kurir surat di " + JSON.parse(earlier).split("\\n").at(-1) }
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
  const server = Bun.spawn([process.execPath, join(import.meta.dir, "server.ts")], {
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
    async function request(path: string, data?: object, expected = 200) {
      const isForm = data instanceof FormData;
      const options = data === undefined ? {} : {
        method: "POST",
        headers: isForm ? { origin: origin! } : { origin: origin!, "content-type": "application/json" },
        body: isForm ? data : JSON.stringify(data)
      };
      const response = await fetch(origin + path, options);
      const body = await response.json();
      assert.equal(response.status, expected, JSON.stringify(body));
      return body;
    }
    const opening = await request(story);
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
    const advanced = await request(story + "/turn", { agent: "demo", choice: 2, revision: opening.revision });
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
    const fromPremise = await request("/api/stories", { premise: "Surat dari palung." }, 201);
    assert.ok(fromPremise.scene.beats[1].text.trim().split(/\s+/u).length > 260);
    assert.deepEqual(fromPremise.state.settings, storySettings(defaultBrief));
    assert.deepEqual((await listCalls()).at(-1).brief, defaultBrief);
    const storyRoot = join(dir, "stories");
    const foldersBefore = (await readdir(storyRoot)).sort();
    const callCount = (await listCalls()).length;
    const invalidBrief = await request("/api/stories", { premise: "Surat", brief: { tone: "neon" } }, 400);
    assert.match(invalidBrief.error, /tone tidak valid/);
    assert.equal((await listCalls()).length, callCount);
    for (const [premise, message] of [
      ["Tanpa faksi", /heading ## Faksi/],
      ["Kurang petunjuk", /Rahasia #1 hanya punya 2 petunjuk/],
      ["Pembuka panjang", /120–520 kata/]
    ] as const) {
      const invalid = await request("/api/stories", { premise }, 502);
      assert.match(invalid.error, message);
      const attempts = (await listCalls()).filter(call => call.premise === premise);
      assert.deepEqual(attempts.map(call => call.repair), [false, true]);
    }
    assert.deepEqual((await readdir(storyRoot)).sort(), foldersBefore);
    const fixed = await request("/api/stories", {
      premise: "Perbaiki faksi", brief: { tone: "komedi", difficulty: "hardcore", protagonist: "bikin-sendiri", protagonistNote: "Nara, kurir" }
    }, 201);
    assert.equal(fixed.state.settings.tone, "komedi");
    assert.equal(fixed.state.settings.difficulty, "hardcore");
    assert.equal((await listCalls()).at(-1).brief.protagonistNote, "Nara, kurir");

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
    assert.deepEqual(oocCall.settings, fromPremise.state.settings);
    assert.deepEqual(await request(checkPath), fromPremise);
    assert.equal(await Bun.file(join(storyRoot, fromPremise.id, "logs", "000001.md")).exists(), false);

    const initialRequest = { title: "Toko Uji", premise: "Sebuah surat.", agent: "codex" };
    await request("/api/stories", { ...initialRequest, model: "--help" }, 400);
    const created = await request("/api/stories", { ...initialRequest, model: "gpt-uji" }, 201);
    const refreshed = await request("/api/stories/" + created.id);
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
    const resumed = await request(activePath, { agent: "codex", text: "Catat pintu ketiga", revision: refreshed.revision });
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
    assert.deepEqual(recovered.state.settings, storySettings(defaultBrief));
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
    const oldContinued = await request(activePath, { agent: "codex", text: "Lanjut", revision: oldStory.revision });
    assert.equal(oldContinued.state.turn, 9);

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
    assert.deepEqual(freebuffContext.recent_turns.map((turn: { turn: number }) => turn.turn), [0, 1, 2]);
    assert.equal(freebuffContext.recent_turns[2].action, "langkah berisiko");
    assert.equal(freebuffContext.recent_turns[2].result, "Dilanjutkan dengan claude");
    assert.doesNotMatch(freebuffContext.current_scene, /"recentTurns"/);
    assert.equal((await request(story)).revision, next.revision);
    const imported = await request(story + "/turn", { ...freebuffTurn, freebuffResponse: JSON.stringify(fixture) });
    assert.equal(imported.state.turn, 3);
    await request(story + "/turn", { ...freebuffTurn, freebuffResponse: JSON.stringify(fixture) }, 409);
    const form = new FormData();
    form.set("character", "Nara");
    form.set("image", Bun.file(join(import.meta.dir, "public/peron-nol.webp")), "nara.webp");
    const images = await request(story + "/characters", form);
    const portrait = await fetch(origin + story + "/characters/" + images.Nara);
    assert.equal(portrait.headers.get("content-type"), "image/webp");
    assert.equal((await request(story)).images.Nara, images.Nara);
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
    assert.ok(await Bun.file(join(archived, "characters", images.Nara)).exists());
    assert.ok(await Bun.file(join(archived, "logs", "000003.md")).exists());

    const recoveryPath = "/api/recovery/peron-nol";
    const day = 24 * 60 * 60 * 1000;
    const listed = (await request("/api/recovery")).stories[0];
    assert.equal(listed.id, "peron-nol");
    assert.equal(Date.parse(listed.expiresAt) - Date.parse(listed.deletedAt), 30 * day);
    const restored = await request(recoveryPath + "/restore", {});
    assert.equal(restored.turn, imported.state.turn);
    assert.equal((await request(story)).images.Nara, images.Nara);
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
  } finally {
    server.kill();
    await server.exited;
    await rm(dir, { recursive: true, force: true });
  }
}, 15_000);
