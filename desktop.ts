// This entry point is staged next to the server modules by scripts/desktop.ts.
if (!process.env.STORY_DIR || !process.env.PANGGUNG_PREBUILT) throw new Error("Gunakan bun run desktop:dev.");
const { app } = await import("./server/http");

const serve = (port: number) => Bun.serve({ ...app, hostname: "127.0.0.1", port });
let server;
// Keep WebKit localStorage stable across launches when this port is available.
try {
  server = serve(30471);
} catch (error) {
  if ((error as NodeJS.ErrnoException).code !== "EADDRINUSE") throw error;
  server = serve(0);
}
console.log("READY " + server.port);
process.stdin.resume();
process.stdin.on("end", () => process.exit(0));
