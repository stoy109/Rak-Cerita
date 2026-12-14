import { test, expect } from "bun:test";
import { parseCommand } from "./server/commands";
const storyCommand = (text: string) => parseCommand(text)?.kind;

test("only standalone commands are intercepted", () => {
  expect(storyCommand(" /STATUS! ")).toBe("status");
  expect(storyCommand("recap ?")).toBe("recap");
  expect(storyCommand("Status quo? Aku tetap di sini")).toBeUndefined();
  expect(storyCommand("Recap dulu")).toBeUndefined();
  expect(parseCommand("/pace：fast paced")).toEqual({ kind: "pace", value: "fast paced" });
  expect(parseCommand("pacefast")).toEqual({kind:"pace", value:"fast"});
  expect(parseCommand("ooc: why")).toEqual({ kind: "ooc", value: " why" });
});

import { responseBody } from "./public/api.js";
import { customValue } from "./public/story-brief.js";

test("proxy errors retain status and custom inputs survive retries", async () => {
  await expect(responseBody(new Response("<html>", { status: 502 }), "en")).rejects.toMatchObject({ status: 502 });
  for (const disabled of [true, false]) {
    expect(customValue("custom", { disabled, value: " BL " })).toBe("BL");
    expect(customValue("auto", { disabled, value: " BL " })).toBe("auto");
  }
});
