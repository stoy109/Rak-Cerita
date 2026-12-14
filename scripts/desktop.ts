import { open, chmod, copyFile, cp, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { dirname, join, resolve } from "node:path";
import { executable } from "./codexbar";

const root = resolve(import.meta.dir, "..");
process.chdir(root);
const windows = process.platform === "win32";
if ((!windows && process.platform !== "linux") || process.arch !== "x64")
  throw new Error("Target desktop saat ini Linux dan Windows x86_64.");
const dev = process.argv[2] === "dev";
const tools = join(root, ".desktop-tools");
const local = join(tools, "local/usr");
if (!windows && existsSync(join(tools, "toolchain/bin/cargo"))) {
  process.env.CARGO_HOME = join(tools, "registry");
  process.env.PATH = join(tools, "toolchain/bin") + ":" + process.env.PATH;
}
if (!windows && existsSync(local)) {
  process.env.PKG_CONFIG_PATH = join(local, "lib64/pkgconfig") + ":" + (process.env.PKG_CONFIG_PATH || "");
  process.env.PATH = join(local, "bin") + ":" + process.env.PATH;
}
async function run(...cmd: string[]) {
  const child = Bun.spawn(cmd, { env: { ...process.env }, stdin: "inherit", stdout: "inherit", stderr: "inherit" });
  if (await child.exited !== 0) throw new Error("Gagal menjalankan " + cmd[0]);
}

const runtimeHash = "2fca8b443c92510f1483a883f60061ad09b46b978b2631c807cd873a47ec260d";
async function runtime() {
  const path = join(tools, "runtime-20251108-x86_64");
  const file = Bun.file(path);
  let bytes: ArrayBuffer;
  if (await file.exists()) bytes = await file.arrayBuffer();
  else {
    const response = await fetch("https://github.com/AppImage/type2-runtime/releases/download/20251108/runtime-x86_64");
    if (!response.ok) throw new Error("AppImage runtime HTTP " + response.status);
    bytes = await response.arrayBuffer();
  }
  if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== runtimeHash)
    throw new Error("Versi runtime AppImage berubah. Verifikasi checksum sebelum memperbarui runtimeHash.");
  if (!(await file.exists())) { await mkdir(tools,{recursive:true}); await Bun.write(path, bytes); }
  return bytes;
}

await run(process.execPath, "--no-env-file", "scripts/codexbar.ts", "--bundle", "--retry");
if (!windows) await run("cargo", "build", "--locked", "--manifest-path", "src-tauri/Cargo.toml", ...(dev ? [] : ["--release"]));
const output = join(root, "dist-desktop");
await mkdir(output, {recursive:true});
const stage = await mkdtemp(join(output, "stage-"));
const app = join(stage, "AppDir");
const lib = windows ? join(root,"src-tauri","panggung") : join(app, "usr/lib/panggung");
const host = join(app, "usr/bin/panggung-cerita");
async function copy(src: string, dest = join(lib,src)) {
  await mkdir(dirname(dest), {recursive:true});
  await copyFile(src,dest);
}
try {
  if (windows) {
    // Regenerate only our staging directory. Refuse to overwrite unrelated files.
    if (existsSync(lib) && !existsSync(join(lib, "desktop.ts"))) throw new Error("Folder staging Windows sudah ada.");
    await rm(lib, { recursive:true, force:true });
  } else await copy("src-tauri/target/" + (dev ? "debug" : "release") + "/panggung-cerita",host);
  await copy(process.execPath,join(lib,windows ? "bun.exe" : "bun"));
  await cp(dirname(executable),join(lib,"codexbar"),{recursive:true,verbatimSymlinks:true});
  // Explicit allowlist: never stage the workspace, local settings or saved games.
  for (const file of [
    "desktop.ts","agent-limits.ts","example.ts","story.ts","scene-design.ts","genres.ts","scripts/codexbar.ts",
    "skills/interactive-story-craft.md","skills/designer/SKILL.md","node_modules/three/LICENSE",
    "node_modules/gsap/dist/gsap.min.js","node_modules/gsap/dist/ScrollTrigger.min.js"
  ]) await copy(file);
  for (const pattern of ["server/*.ts","public/*.{js,html,css,webp,svg}","public/fonts/*.{txt,woff2,ttf}",
    "public/bookshelf/*.svg","skills/genres/*.md"]) {
    for (const file of new Bun.Glob(pattern).scanSync({cwd:root,onlyFiles:true})) await copy(file);
  }
  const build = await Bun.build({entrypoints:["public/bookshelf.js"],target:"browser",minify:true});
  if (!build.success) throw new AggregateError(build.logs);
  await Bun.write(join(lib,"public/bookshelf.js"),build.outputs[0]);
  if (windows) {
    const version = process.env.GITHUB_REF_TYPE === "tag" ? process.env.GITHUB_REF_NAME?.match(/^v?(\d+\.\d+\.\d+)$/)?.[1] : undefined;
    const options = version ? ["--config", JSON.stringify({version})] : [];
    await run(process.execPath, "x", "@tauri-apps/cli@2.13.1", "build",
      ...(dev ? ["--debug", "--no-bundle"] : ["--bundles", "nsis,msi"]), ...options, "--", "--locked");
    const target = join(root,"src-tauri","target",dev ? "debug" : "release");
    if (dev) await run(join(target,"panggung-cerita.exe"));
    else {
      for (const [pattern, name] of [["nsis/*-setup.exe","Setup.exe"],["msi/*.msi","Installer.msi"]]) {
        const files = Array.from(new Bun.Glob(pattern).scanSync({cwd:join(target,"bundle"),onlyFiles:true}));
        if (files.length !== 1) throw new Error("Output installer ambigu atau hilang: " + pattern);
        await copy(join(target,"bundle",files[0]),join(output,"Panggung-Cerita-Windows-x64-"+name));
      }
    }
  } else if (dev) await run(host);
  else {
    await copy("src-tauri/icons/icon.png",join(app,"panggung-cerita.png"));
    await copy("src-tauri/icons/icon.png",join(app,".DirIcon"));
    await Bun.write(join(app,"panggung-cerita.desktop"),`[Desktop Entry]
Name=Panggung Cerita
Exec=panggung-cerita
Type=Application
Icon=panggung-cerita
Categories=Game;AdventureGame;
Terminal=false
`);
    await Bun.write(join(app,"AppRun"),'#!/bin/sh\nexec "$(dirname "$0")/usr/bin/panggung-cerita" "$@"\n');
    await chmod(join(app,"AppRun"),0o755);
    const header = await runtime();
    const temp = join(stage,"package.AppImage");

    await run("mksquashfs",app,temp,"-offset",String(header.byteLength),"-noappend","-comp","zstd","-all-root","-no-xattrs","-no-progress");
    const image = await open(temp,"r+");
    try {
      await image.writeFile(new Uint8Array(header));
    } finally {
      await image.close();
    }
    await chmod(temp,0o755);
    const dest = join(output,"Panggung-Cerita-x86_64.AppImage");
    await rename(temp,dest);
    console.log(dest);
  }
} finally {
  await rm(stage,{recursive:true,force:true});
}
