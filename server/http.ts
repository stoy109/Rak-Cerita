import { mkdir, readdir, rm } from "node:fs/promises";
import {
  root,
  archivedStory,
  create,
  atomicWrite,
  cleanDeletedStories,
  idPattern,
  logIndex,
  load,
  storySummary,
  recoveryStories,
  restoreStory,
  purgeStory,
  publicStory,
  readStory,
  turning,
  storyLog,
  deleteStory
} from "./storage";
import { join } from "node:path";
import { title as exampleTitle, initial } from "../example";
import { isIPv4 } from "node:net";
import { networkInterfaces } from "node:os";
import { type Language, type Brief, parseBrief, BriefFieldError } from "../story";
import { timingSafeEqual } from "node:crypto";
import { translate, translateError } from "../public/i18n.js";
import { listModels, agentFrom, readAgentLimits, agents, type Agent, agentBinary, modelFrom } from "./agents";
import { recommend, required, runAgent, designScene } from "./prompts";
import { promptSettings } from "../public/story-brief.js";
import { RequestError } from "./errors";
import { turn, rollback } from "./turns";

await mkdir(root, { recursive: true });
const demoSeeded = join(root, ".peron-nol-initialized");
if (!(await Bun.file(demoSeeded).exists())) {
  if (!(await Bun.file(join(root, "peron-nol", "world_bible.md")).exists()) && !(await archivedStory("peron-nol"))) {
    await create("peron-nol", exampleTitle, initial);
  }
  await atomicWrite(demoSeeded, "");
}
await cleanDeletedStories();
for (const entry of await readdir(root, { withFileTypes: true })) {
  if (!entry.isDirectory() || !idPattern.test(entry.name)) continue;
  const dir = join(root, entry.name);
  if (
    (await Bun.file(join(dir, ".pending-turn.json")).exists()) ||
    (!(await Bun.file(join(dir, logIndex)).exists()) && (await Bun.file(join(dir, "world_bible.md")).exists()))
  ) {
    await load(dir).catch((error) => console.warn("Log belum bisa dibuat untuk " + entry.name, error));
  }
}
setInterval(() => {
  void cleanDeletedStories().catch(console.error);
}, 60_000).unref();

// The bundled shelf and sandbox document have dedicated handlers.
const staticFiles: Record<string, string> = { "/": "index.html" };
if (process.env.PANGGUNG_PREBUILT) staticFiles["/bookshelf.js"] = "bookshelf.js";
for (const folder of ["", "fonts", "bookshelf"]) {
  const dir = join(import.meta.dir, "..", "public", folder);
  for (const entry of await readdir(dir, { withFileTypes: true })) {
    if (!entry.isFile() || entry.name.startsWith(".") || entry.name === "bookshelf.js") continue;
    if (!/\.(?:js|css|woff2|ttf|webp|svg)$/.test(entry.name)) continue;
    const path = folder ? `${folder}/${entry.name}` : entry.name;
    staticFiles["/" + path] = path;
  }
}
const vendorFiles: Record<string, string> = {
  "/vendor/gsap.js": "gsap/dist/gsap.min.js",
  "/vendor/scroll-trigger.js": "gsap/dist/ScrollTrigger.min.js"
};

const bookshelfEntry = join(import.meta.dir, "..", "public/bookshelf.js");
let bookshelfBuild: { modified: number; bundle: ReturnType<typeof Bun.build> } | undefined;
const tailscaleOrigin = process.env.TAILSCALE_ORIGIN ? new URL(process.env.TAILSCALE_ORIGIN) : undefined;
const tailscaleUser = process.env.TAILSCALE_USER;
const lanInterface = process.env.LAN_INTERFACE;
const privateIPv4 = (address: string) => isIPv4(address) && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(address);
const lanHost =
  process.env.LAN_HOST ??
  (lanInterface
    ? networkInterfaces()[lanInterface]?.find((info) => !info.internal && privateIPv4(info.address))?.address
    : undefined);
const lanPassword = process.env.LAN_PASSWORD;
if (lanHost && (!privateIPv4(lanHost) || !lanPassword || !/^[!-~]{16,}$/.test(lanPassword))) {
  throw new Error("Isi LAN_HOST dengan IP jaringan privat dan LAN_PASSWORD dengan minimal 16 karakter ASCII tanpa spasi.");
}
const lanAuthorization = Buffer.from("Basic " + Buffer.from("cerita:" + lanPassword).toString("base64"));
if (
  tailscaleOrigin &&
  (tailscaleOrigin.protocol !== "https:" ||
    !tailscaleOrigin.hostname.endsWith(".ts.net") ||
    tailscaleOrigin.href !== tailscaleOrigin.origin + "/" ||
    !tailscaleUser?.trim())
) {
  throw new Error("Isi TAILSCALE_ORIGIN dengan origin HTTPS .ts.net dan TAILSCALE_USER dengan login pemilik.");
}

function requestOrigin(req: Request, url: URL) {
  const forwardedHost = req.headers.get("x-forwarded-host");
  const forwardedProto = req.headers.get("x-forwarded-proto");
  if (forwardedHost !== null || forwardedProto !== null) {
    if (
      tailscaleOrigin &&
      forwardedHost === tailscaleOrigin.host &&
      forwardedProto === "https" &&
      req.headers.get("tailscale-user-login") === tailscaleUser
    )
      return tailscaleOrigin.origin;
    return;
  }
  if (["127.0.0.1", "localhost"].includes(url.hostname)) return url.origin;
}

const app = {
  maxRequestBodySize: 9 * 1024 * 1024,
  idleTimeout: 180,
  async fetch(req: Request, server: Bun.Server<undefined>) {
    const url = new URL(req.url);
    const path = url.pathname;
    const method = req.method;
    const language: Language = /^en(?:[-;,]|$)/i.test(req.headers.get("accept-language") ?? "") ? "en" : "id";
    const lan = server.hostname === lanHost;
    const origin = lan ? (url.origin === server.url.origin ? url.origin : undefined) : requestOrigin(req, url);
    if (!origin || (method === "POST" && req.headers.get("origin") !== origin)) {
      return Response.json({ error: translate(language, "Akses ditolak.") }, { status: 403 });
    }
    if (lan) {
      const authorization = Buffer.from(req.headers.get("authorization") ?? "");
      if (authorization.length !== lanAuthorization.length || !timingSafeEqual(authorization, lanAuthorization)) {
        return Response.json(
          { error: translate(language, "Masuk untuk membuka Rak Cerita.") },
          {
            status: 401,
            headers: { "www-authenticate": 'Basic realm="Panggung Cerita"', "cache-control": "no-store" }
          }
        );
      }
    }
    try {
      if (method === "GET" && path === "/scene-frame.html") {
        // This document runs in an opaque origin and only executes app-owned scripts.
        const policy = `default-src 'none'; sandbox allow-scripts; frame-ancestors ${origin}; base-uri 'none'; form-action 'none'; script-src ${origin}/scene-frame.js ${origin}/vendor/gsap.js; style-src 'unsafe-inline' https://fonts.googleapis.com/css2; font-src ${origin}/fonts/ https://fonts.gstatic.com/s/; img-src ${origin}/scene-leaves.svg`;
        return new Response(Bun.file(join(import.meta.dir, "..", "public/scene-frame.html")), {
          headers: {
            "content-security-policy": policy,
            "referrer-policy": "no-referrer",
            "x-content-type-options": "nosniff"
          }
        });
      }
      if (method === "GET" && path === "/bookshelf.js" && !process.env.PANGGUNG_PREBUILT) {
        const modified = (await Bun.file(bookshelfEntry).stat()).mtimeMs;
        if (bookshelfBuild?.modified !== modified) {
          bookshelfBuild = {
            modified,
            bundle: Bun.build({ entrypoints: [bookshelfEntry], target: "browser", minify: true })
          };
        }
        const build = await bookshelfBuild.bundle;
        if (!build.success) throw new Error("Gagal memuat rak 3D.");
        return new Response(build.outputs[0], {
          headers: { "content-type": "text/javascript; charset=utf-8", "x-content-type-options": "nosniff" }
        });
      }
      if (method === "GET" && Object.hasOwn(vendorFiles, path)) {
        const file = Bun.file(join(import.meta.dir, "..", "node_modules", vendorFiles[path]!));
        if (await file.exists()) return new Response(file, { headers: { "x-content-type-options": "nosniff" } });
      }
      if (method === "GET" && Object.hasOwn(staticFiles, path)) {
        const file = Bun.file(join(import.meta.dir, "..", "public", staticFiles[path]!));
        if (await file.exists())
          return new Response(file, {
            headers: {
              ...(path.startsWith("/fonts/") ? { "access-control-allow-origin": "*" } : {}),
              "x-content-type-options": "nosniff",
              "content-security-policy":
                "default-src 'self'; img-src 'self' blob:; frame-ancestors 'none'; base-uri 'none'; form-action 'self'"
            }
          });
      }
      const agentModels = path.match(/^\/api\/agents\/([a-z]+)\/models$/);
      if (method === "GET" && agentModels) {
        return Response.json({ models: await listModels(agentFrom(agentModels[1])) });
      }
      const agentLimits = path.match(/^\/api\/agents\/([a-z]+)\/limits$/);
      if (method === "GET" && agentLimits) {
        server.timeout(req, 20);
        const groups = await readAgentLimits(agentFrom(agentLimits[1]), language);
        return Response.json(
          { groups, checkedAt: new Date().toISOString() },
          {
            headers: { "cache-control": "no-store" }
          }
        );
      }
      if (path === "/api/stories" && method === "GET") {
        const dirs = await readdir(root, { withFileTypes: true });
        const stories = await Promise.all(
          dirs.filter((dir) => dir.isDirectory() && idPattern.test(dir.name)).map((dir) => storySummary(dir.name))
        );
        return Response.json({
          stories: stories.filter(Boolean),
          agents: (Object.keys(agents) as Agent[]).map((id) => ({
            id,
            name: agents[id].name,
            available: id === "demo" || !!agentBinary(id)
          }))
        });
      }
      if (method === "GET" && path === "/api/recovery") {
        return Response.json({ stories: await recoveryStories() });
      }
      const [, archivedId, recoveryAction] = path.match(/^\/api\/recovery\/([^/]+)\/(restore|purge)$/) ?? [];
      if (method === "POST" && archivedId) {
        return Response.json(recoveryAction === "restore" ? await restoreStory(archivedId) : await purgeStory(archivedId));
      }
      if (path === "/api/story-recommendations" && method === "POST") {
        server.timeout(req, 0);
        const result = await recommend(await req.json(), language);
        return Response.json(result, { status: "prompt" in result ? 202 : 200 });
      }
      if (path === "/api/stories" && method === "POST") {
        const input = await req.json();
        const title =
          input.title === undefined || input.title === ""
            ? undefined
            : required(input.title, 100, "Judul").replace(/[\r\n]+/g, " ");
        const premise = required(input.premise, 32_000, "Premis cerita");
        let brief: Brief;
        try {
          if (input.brief !== undefined && (!input.brief || typeof input.brief !== "object" || Array.isArray(input.brief))) {
            throw new BriefFieldError("Brief cerita harus berupa objek.", "protagonist");
          }
          brief = parseBrief({ ...input.brief, ...promptSettings(premise) });
        } catch (error) {
          if (error instanceof BriefFieldError) throw new RequestError(error.message, 400, "invalid_field", error.field);
          throw error;
        }
        const agent =
          input.agent === undefined
            ? (Object.keys(agents) as Agent[]).find(
                (candidate) => candidate !== "demo" && candidate !== "freebuff" && agentBinary(candidate)
              )
            : agentFrom(input.agent);
        if (!agent) throw new RequestError("Belum ada CLI pencerita di PATH server.", 503, "agent_missing");
        if (agent === "demo") throw new RequestError("Pilih agent CLI untuk membuat cerita baru.");
        const slug = title
          ?.toLowerCase()
          .normalize("NFD")
          .replace(/[^a-z0-9]+/g, "-")
          .replace(/^-+|-+$/g, "")
          .slice(0, 55);
        const id = (slug || "cerita") + "-" + crypto.randomUUID().slice(0, 8);
        const model = modelFrom(agent, input.model);
        try {
          if (agent !== "freebuff") server.timeout(req, 0);
          const result = await runAgent(
            agent,
            id,
            { mode: "new", title, premise, brief },
            { pasted: input.freebuffResponse, model, opening: brief, language }
          );
          if ("prompt" in result) return Response.json(result, { status: 202 });
          const { draft, session } = result;
          const generatedTitle = draft
            .bible!.match(/^# ([^\r\n]+)$/m)?.[1]
            ?.trim()
            .slice(0, 100);
          return Response.json(await create(id, title ?? (generatedTitle || draft.scene.title), draft, session, language), {
            status: 201
          });
        } catch (error) {
          await rm(join(root, ".agent-work", id), { recursive: true, force: true }).catch(console.warn);
          throw error;
        }
      }
      const [, id, resource] = path.match(/^\/api\/stories\/([^/]+)(?:\/([^/]+))?$/) ?? [];
      if (id) {
        if (method === "GET" && !resource) {
          return Response.json({ ...publicStory(await readStory(id, load), language), processing: turning.has(id) });
        }
        if (method === "GET" && resource === "log") {
          return Response.json({ ...(await readStory(id, storyLog)), processing: turning.has(id) });
        }
        if (method === "POST" && resource === "delete") return Response.json(await deleteStory(id));
        if (method === "POST" && resource === "design") {
          const input = await req.json();
          server.timeout(req, 0);
          const result = await designScene(id, input, language);
          return Response.json(result, { status: "prompt" in result ? 202 : 200 });
        }
        if (method === "POST" && resource === "turn") {
          server.timeout(req, 0);
          const result = await turn(id, await req.json(), language);
          return Response.json(result, { status: "prompt" in result ? 202 : 200 });
        }
        if (method === "POST" && resource === "rollback") {
          return Response.json(await rollback(id, await req.json(), language));
        }
      }
      return Response.json({ code: "not_found", error: translate(language, "Tidak ditemukan.") }, { status: 404 });
    } catch (error) {
      if (error instanceof RequestError)
        return Response.json(
          { error: translateError(language, error.message), code: error.code, field: error.field },
          { status: error.status }
        );
      if (error instanceof SyntaxError)
        return Response.json({ error: translate(language, "Data permintaan tidak valid.") }, { status: 400 });
      console.error(error);
      return Response.json(
        { error: translate(language, "Gagal membaca atau menyimpan cerita. Cek log terminal.") },
        { status: 500 }
      );
    }
  }
};

export { app, lanHost, lanInterface };
