import { paceArgument } from "../public/story-brief.js";

export function parseCommand(text: string) {
  const input = text.trim();
  const simple = input.match(/^\/?(status|recap)\s*[.!?]*$/i);
  if (simple) return { kind: simple[1]!.toLowerCase() as "status" | "recap" };
  const pace = paceArgument(input);
  if (pace) return { kind: "pace" as const, value: pace };
  const ooc = input.match(/^ooc:([\s\S]*)$/i);
  if (ooc) return { kind: "ooc" as const, value: ooc[1]! };
}
