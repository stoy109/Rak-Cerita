import { cursorCommand } from "../scripts/codexbar";
import { type Language } from "../story";
import { RequestError, DraftError } from "./errors";
import { tmpdir } from "node:os";
import { codexLimits, antigravityLimits, cursorLimits } from "../agent-limits";
import { join } from "node:path";

const agents = {
  demo: { name: "Demo Peron Nol", bin: null },
  codex: { name: "Codex CLI", bin: "codex" },
  claude: { name: "Claude Code", bin: "claude" },
  agy: { name: "Antigravity CLI (agy)", bin: "agy" },
  opencode: { name: "OpenCode", bin: "opencode" },
  cursor: { name: "Cursor Agent", bin: "cursor-agent" },
  freebuff: { name: "Freebuff (terminal)", bin: "freebuff" }
} as const;
type Agent = keyof typeof agents;
type HeadlessAgent = Exclude<Agent, "demo" | "freebuff">;
type AgentSession = { agent: HeadlessAgent; id: string; promptLanguage?: Language; proseModel?: string };
type ModelOption = { id: string; name: string };
const cliTimeoutMs = 150_000;

function agentFrom(input: unknown): Agent {
  if (typeof input !== "string" || !Object.hasOwn(agents, input)) throw new RequestError("Agent tidak dikenal.");
  return input as Agent;
}

function agentBinary(agent: Exclude<Agent, "demo">) {
  return Bun.which(agents[agent].bin) ?? (agent === "cursor" ? Bun.which("agent") : null);
}

const modelId = /^[\p{L}\p{N}][^\p{Cc}\p{Cf}]{0,159}$/u;

function modelFrom(agent: Agent, input: unknown) {
  if (input === undefined || input === "") return;
  if (agent === "demo" || agent === "freebuff") throw new RequestError("Model agent ini dipilih di luar Studio.");
  if (typeof input !== "string" || !modelId.test(input.trim())) throw new RequestError("ID model tidak valid.");
  return input.trim();
}

async function listModels(agent: Agent): Promise<ModelOption[]> {
  if (agent === "demo" || agent === "freebuff") return [];
  const binary = agentBinary(agent);
  if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503, "agent_missing");
  if (agent === "claude") {
    return [
      { id: "sonnet", name: "Sonnet" },
      { id: "opus", name: "Opus" },
      { id: "haiku", name: "Haiku" }
    ];
  }
  if (agent === "codex") return listCodexModels(binary);

  const args = agent === "opencode" ? ["--standalone", "models"] : ["models"];
  const child = Bun.spawn([binary, ...args], {
    cwd: tmpdir(),
    stdin: "ignore",
    stdout: "pipe",
    stderr: "ignore",
    timeout: 15_000,
    killSignal: "SIGKILL"
  });
  const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
  if (code !== 0) throw new RequestError("Daftar model dari CLI belum bisa dibaca.", 502, "agent_failed");
  const rows = stdout
    .split(/\r?\n/u)
    .map((line) => Bun.stripANSI(line).trim())
    .flatMap((line) => {
      if (agent === "opencode") return /^[^/\s]+\/\S+$/u.test(line) ? [{ id: line, name: line }] : [];
      const match = line.match(agent === "agy" ? /^(\S+)\t+(.+)$/u : /^(\S+)\s+-\s+(.+)$/u);
      return match ? [{ id: match[1]!, name: match[2]! }] : [];
    });
  return rows.filter((row) => modelId.test(row.id));
}

async function codexRead(binary: string, method: string, params?: object, options: string[] = []) {
  const child = Bun.spawn([binary, "app-server", "--listen", "stdio://", ...options], {
    cwd: tmpdir(),
    stdin: "pipe",
    stdout: "pipe",
    stderr: "ignore",
    timeout: 15_000,
    killSignal: "SIGKILL"
  });
  try {
    const requests = [
      { id: 1, method: "initialize", params: { clientInfo: { name: "panggung-cerita", version: "1.0.0" } } },
      { method: "initialized" },
      { id: 2, method, params }
    ];
    await child.stdin.write(requests.map((message) => JSON.stringify(message)).join("\n") + "\n");
    await child.stdin.flush();
    const line = await readJsonLine(child.stdout, (event) => event.id === 2);
    return line ? JSON.parse(line).result : undefined;
  } finally {
    if (child.exitCode === null) child.kill();
    await child.exited;
  }
}

async function listCodexModels(binary: string): Promise<ModelOption[]> {
  const models: unknown = (await codexRead(binary, "model/list", { limit: 100 }))?.data;
  if (!Array.isArray(models)) throw new RequestError("Daftar model Codex belum bisa dibaca.", 502, "agent_failed");
  return models.flatMap((model) =>
    typeof model?.model === "string" && modelId.test(model.model)
      ? [{ id: model.model, name: typeof model.displayName === "string" ? model.displayName : model.model }]
      : []
  );
}

async function readAgentLimits(agent: Agent, language: Language) {
  if (agent !== "codex" && agent !== "agy" && agent !== "cursor")
    throw new RequestError("Kuota agent ini bisa dicek di layanan asalnya.", 404, "not_found");
  const cursor = agent === "cursor" ? cursorCommand() : null;
  const binary = agent === "cursor" ? cursor?.[0] : agentBinary(agent);
  if (!binary && agent === "cursor") return [];
  if (!binary) throw new RequestError(`${agents[agent].name} belum ada di PATH server.`, 503, "agent_missing");
  try {
    if (agent === "codex") {
      // Story turns use Codex's built-in OpenAI provider, ignoring any configured default provider.
      const result = await codexRead(binary, "account/rateLimits/read", undefined, ["-c", 'model_provider="openai"']);
      return codexLimits(result, language);
    }
    const args = agent === "cursor" ? ["usage", "--provider", "cursor", "--format", "json"] : ["usage", "--json"];
    const child = Bun.spawn([...(cursor ?? [binary]), ...args], {
      windowsHide: true,
      cwd: tmpdir(),
      stdin: "ignore",
      stdout: "pipe",
      stderr: "ignore",
      timeout: 15_000,
      killSignal: "SIGKILL"
    });
    const [stdout, code] = await Promise.all([new Response(child.stdout).text(), child.exited]);
    if (code === 0) return (agent === "cursor" ? cursorLimits : antigravityLimits)(JSON.parse(Bun.stripANSI(stdout)), language);
  } catch {
    // The panel shows the provider's check instructions when no verified result is available.
  }
  return [];
}

const cliArgs = {
  codex: [
    "--skip-git-repo-check",
    "--ignore-user-config",
    "--ignore-rules",
    "--json",
    "-c",
    "mcp_servers={}",
    "-c",
    'sandbox_mode="read-only"',
    "-c",
    'approval_policy="never"'
  ],
  claude: [
    "-p",
    "--output-format",
    "json",
    "--tools",
    "",
    "--strict-mcp-config",
    "--mcp-config",
    '{"mcpServers":{}}',
    "--disable-slash-commands"
  ],
  agy: [
    "--mode",
    "plan",
    "--input-format",
    "stream-json",
    "--output-format",
    "stream-json",
    "--settings",
    JSON.stringify({
      permissions: { deny: ["read_file(*)", "write_file(*)", "read_url(*)", "execute_url(*)", "command(*)", "mcp(*)"] }
    })
  ],
  opencode: ["--standalone", "run", "--archived", "--format", "json"],
  cursor: ["--print", "--mode", "ask", "--sandbox", "enabled", "--trust", "--output-format", "stream-json"]
} satisfies Record<HeadlessAgent, string[]>;
const sessionFlags = { claude: "--resume", agy: "--conversation", opencode: "--session", cursor: "--resume" } as const;
const sessionId = /^[a-z0-9][a-z0-9_-]{0,199}$/i;

function turnArgs(agent: HeadlessAgent, model?: string, resume?: string) {
  const args = [...cliArgs[agent], ...(model ? ["--model", model] : [])];
  if (agent === "codex") {
    return ["exec", "--color", "never", ...(resume ? ["resume"] : []), ...args, ...(resume ? [resume] : []), "-"];
  }
  return [...args, ...(resume ? [sessionFlags[agent], resume] : [])];
}

async function readJsonLine(
  stream: ReadableStream<Uint8Array>,
  matches: (event: { type?: string; id?: number }) => boolean,
  allowPlainText = false
) {
  const matchesLine = (line: string) => {
    if (!line.trim()) return false;
    let event;
    try {
      event = JSON.parse(line);
    } catch (error) {
      if (allowPlainText) return false;
      throw error;
    }
    return event && typeof event === "object" && matches(event);
  };
  const decoder = new TextDecoder();
  let line = "";
  for await (const chunk of stream) {
    const lines = (line + decoder.decode(chunk, { stream: true })).split("\n");
    line = lines.pop()!;
    for (const event of lines) {
      if (matchesLine(event)) return event;
    }
  }
  line += decoder.decode();
  return matchesLine(line) ? line : "";
}

function agentReply(agent: HeadlessAgent, output: string) {
  let id: unknown, text: unknown;
  if (agent === "cursor" || agent === "claude") {
    const reply = JSON.parse(output);
    if (reply.is_error) throw new Error("CLI result failed");
    ({ session_id: id, result: text } = reply);
  } else {
    const events = output
      .trim()
      .split("\n")
      .filter(Boolean)
      .map((line) => JSON.parse(line));
    if (agent === "agy") {
      const reply = events.findLast((event) => event.event === "result")?.result;
      if (reply?.status !== "SUCCESS") throw new Error("AGY result failed");
      ({ conversation_id: id, response: text } = reply);
    } else if (agent === "opencode") {
      if (events.some((event) => event.type === "error")) throw new Error("OpenCode run failed");
      id = events.find((event) => event.sessionID)?.sessionID;
      text = events
        .filter((event) => event.type === "text")
        .map((event) => event.part.text)
        .join("\n");
    } else {
      id = events.find((event) => event.type === "thread.started")?.thread_id;
      text = events.findLast((event) => event.type === "item.completed" && event.item?.type === "agent_message")?.item.text;
    }
  }
  if (typeof id !== "string" || !sessionId.test(id) || typeof text !== "string") throw new Error("Incomplete CLI reply");
  return { text, session: { agent, id } };
}

async function runCli<T>(
  agent: HeadlessAgent,
  binary: string,
  work: string,
  fullPrompt: string | (() => Promise<string>),
  model: string | undefined,
  resume: string | undefined,
  parse: (text: string) => T,
  invalidReply: string,
  options: { resumePrompt?: string; timeoutMs?: number } = {}
): Promise<{ value: T; session: AgentSession }> {
  if (agent === "opencode") {
    await Bun.write(
      join(work, "opencode.json"),
      JSON.stringify({ policies: [{ action: "tool.use", resource: "*", effect: "deny" }] })
    );
  }
  if (agent === "cursor") {
    await Bun.write(
      join(work, ".cursor", "cli.json"),
      JSON.stringify({
        permissions: { allow: [], deny: ["Read(**)", "Write(**)", "Shell(**)", "WebFetch(**)", "Mcp(*:*)"] }
      })
    );
  }
  const prompt =
    resume && options.resumePrompt !== undefined
      ? options.resumePrompt
      : typeof fullPrompt === "function"
        ? await fullPrompt()
        : fullPrompt;
  const input = agent === "agy" ? JSON.stringify({ event: "user", message: { content: prompt } }) + "\n" : prompt;
  const args = turnArgs(agent, model, resume);
  const child = Bun.spawn([binary, ...args], {
    cwd: work,
    stdin: new Blob([input]),
    stdout: "pipe",
    stderr: "pipe"
  });
  const timeoutMs = options.timeoutMs ?? cliTimeoutMs;
  let timedOut = false;
  const deadline = setTimeout(() => {
    timedOut = true;
    child.kill("SIGKILL");
  }, timeoutMs);
  const [output, error, code] = await Promise.all([
    agent === "cursor"
      ? readJsonLine(child.stdout, (event) => event.type === "result", true)
          .then((result) => {
            // Cursor can keep its session open after emitting the final result.
            if (result && child.exitCode === null) child.kill();
            return result;
          })
          .catch(() => {
            if (child.exitCode === null) child.kill();
            return "";
          })
      : new Response(child.stdout).text(),
    new Response(child.stderr).text(),
    child.exited.finally(() => clearTimeout(deadline))
  ]);
  if (timedOut && !(agent === "cursor" && output)) {
    throw new RequestError(`${agents[agent].name} kehabisan waktu setelah ${timeoutMs / 1000} detik.`, 504, "timeout");
  }
  const lostSession =
    /(?:no (?:conversation|session|thread) found|(?:conversation|session|thread)[^\n]{0,120}(?:not found|does not exist)|(?:could not|failed to) find (?:the )?(?:conversation|session|thread))/iu;
  if (resume && (lostSession.test(error) || (code !== 0 && lostSession.test(output)))) {
    return runCli(agent, binary, work, fullPrompt, model, undefined, parse, invalidReply, options);
  }
  if (code !== 0 && !(agent === "cursor" && output)) {
    console.error(`[${agent} exit ${code}] ${error.slice(-1500)}`);
    const retry = model ? `Cek akses ke model ${model} atau coba Default CLI.` : "Cek login dan log terminal, lalu coba lagi.";
    throw new RequestError(
      `${agents[agent].name} berhenti sebelum hasil diterima (kode ${code}). ${retry}`,
      502,
      "agent_failed"
    );
  }
  try {
    const reply = agentReply(agent, output);
    return { value: parse(reply.text), session: reply.session };
  } catch (error) {
    if (error instanceof DraftError) throw error;
    if (resume && lostSession.test(output)) {
      return runCli(agent, binary, work, fullPrompt, model, undefined, parse, invalidReply, options);
    }
    console.warn("Invalid CLI reply", (error as Error).message);
    throw new DraftError(`Agent mengembalikan ${invalidReply}. Coba kirim lagi.`, 502, "agent_invalid");
  }
}

export {
  type Agent,
  type AgentSession,
  agentBinary,
  agents,
  sessionId,
  runCli,
  cliTimeoutMs,
  agentFrom,
  modelFrom,
  listModels,
  readAgentLimits
};
