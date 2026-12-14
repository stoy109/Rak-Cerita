import { existsSync } from "node:fs";
import { chmod, mkdir, mkdtemp, rename, rm } from "node:fs/promises";
import { join } from "node:path";

const version = "v0.87.0";
const hashes: Record<string, string> = {
  "linux-aarch64": "6f6ec84bfac56cbe0010a5cab7b8870491fc7e0b7c107db4109c877ca0652c6b",
  "linux-x86_64": "5475cdc4fdc024d54d5bf530f6cb9b080d7e3a06ad9adc78614c2383fefd1558",
  "linux-musl-aarch64": "a2236ada3e92848e44e58e4d174ec9084eb8752b7b7845bf2d241dd5f3a76b5c",
  "linux-musl-x86_64": "4319da58d113f81748fb16a36f29a841d1f847106d47780367273217424428c1",
  "macos-arm64": "caebb298fd9fb7f1f6b9cece5ded88d64858af15c55448e7ddb09356048a4c21",
  "macos-x86_64": "de5d5758df2530da1942b26bf6e8d2738d91eeabbc0b404bee408ad6c543adbf"
};
const linux = process.platform === "linux";
const os = linux ? (existsSync("/lib/ld-musl-" + (process.arch === "arm64" ? "aarch64" : "x86_64") + ".so.1") && !existsSync("/etc/ld.so.cache") ? "linux-musl" : "linux") :
  process.platform === "darwin" ? "macos" : "unsupported";
const arch = process.arch === "x64" ? "x86_64" : linux && process.arch === "arm64" ? "aarch64" : process.arch;
// Windows packages carry the official Linux binary for the default WSL distribution.
const target = process.platform === "win32" && arch === "x86_64" ? "linux-x86_64" : os + "-" + arch;
const dir = join(import.meta.dir, "..", "node_modules", ".panggung", version, target);
export const executable = join(dir, "cli", "CodexBarCLI");

export function cursorCommand(platform = process.platform, bundled = process.env.PANGGUNG_CODEXBAR || executable,
  native = Bun.which("codexbar"), wsl = join(process.env.SystemRoot || "C:\\Windows", "System32", "wsl.exe")) {
  if (platform !== "win32") {
    const bin = Bun.which(bundled) || native;
    return bin ? [bin] : null;
  }
  if (native) return [native];
  if (!existsSync(bundled) || !existsSync(wsl)) return null;
  // Pass an absolute directory as a single argument, including spaces and non-ASCII names.
  return [wsl, "--cd", join(bundled, ".."), "--exec", "./CodexBarCLI"];
}

async function install() {
  if (process.argv.includes("--bundle") ? existsSync(executable) : process.env.PANGGUNG_SKIP_CODEXBAR === "1" || existsSync(executable) || Bun.which("codexbar")) return;
  if (!hashes[target] || !Bun.which("tar")) throw new Error("Platform atau tar belum didukung.");
  const archive = `CodexBarCLI-${version}-${target}.tar.gz`;
  const local = Bun.file(join(import.meta.dir, "..", "vendor", archive));
  let bytes: ArrayBuffer;
  if (await local.exists()) {
    console.log("Memeriksa arsip lokal", archive);
    bytes = await local.arrayBuffer();
  } else {
    console.log("Mengunduh", archive);
    const res = await fetch(`https://github.com/steipete/CodexBar/releases/download/${version}/${archive}`, {
      signal: AbortSignal.timeout(process.argv.includes("--retry") ? 3600_000 : 180_000)
    });
    if (!res.ok) throw new Error("GitHub HTTP " + res.status);
    bytes = await res.arrayBuffer();
  }
  if (new Bun.CryptoHasher("sha256").update(bytes).digest("hex") !== hashes[target])
    throw new Error("Checksum CodexBar tidak cocok.");
  await mkdir(dir, {recursive:true});
  const stage = await mkdtemp(join(dir, "install-"));
  try {
    await Bun.write(join(stage, archive), bytes);
    // Avoid the codexbar symlink on Windows, where creating links can require elevation.
    const members = process.platform === "win32" ? ["CodexBarCLI", "CodexBar_CodexBarCore.bundle", "THIRD_PARTY_NOTICES", "VERSION"] : [];
    const child = Bun.spawn(["tar", "-xzf", archive, ...members], { cwd: stage, stderr: "inherit" });
    if (await child.exited !== 0) throw new Error("Ekstraksi gagal.");
    const bin = join(stage, "CodexBarCLI");
    if (!existsSync(bin)) throw new Error("Isi arsip tidak dikenali.");
    await chmod(bin, 0o755);
    await rm(join(stage, archive));
    await rename(stage, join(dir, "cli"));
    console.log("CodexBar lokal siap", version);
  } finally {
    await rm(stage, {recursive:true, force:true});
  }
}

if (import.meta.main) await install().catch(error => {
  console.warn("CodexBar opsional belum terpasang.", error.message);
  if (process.argv.includes("--retry") || process.argv.includes("--bundle")) process.exitCode = 1;
});
