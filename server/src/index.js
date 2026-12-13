// Entry point: connect DB -> start MCP server (child process) -> start HTTP server.
import { env, describeConfig } from "./config/env.js";
import { connectDatabase, closeDatabase, collection } from "./config/db.js";
import { initMcp, closeMcp } from "./mcp/client.js";
import { createApp } from "./app.js";

async function recoverInterruptedRuns() {
  // If the server restarted mid-run (deploy, free-tier sleep), those runs can never finish.
  const incidents = collection("incidents");
  const stuck = await incidents.find({ status: { $in: ["running", "resuming"] } }).limit(500).toArray();
  for (const i of stuck) {
    await incidents.updateOne(
      { _id: i._id },
      { $set: { status: "failed", error: "Server restarted while this investigation was running. Please run it again." } }
    );
  }
  if (stuck.length) console.warn(`[startup] Marked ${stuck.length} interrupted investigation(s) as failed`);
}

async function main() {
  console.log("[startup] Config:", describeConfig());
  await connectDatabase();
  await recoverInterruptedRuns();
  await initMcp(); // failure is logged and reported in /api/health; the API still starts

  const app = createApp();
  const server = app.listen(env.port, () => {
    console.log(`[startup] IncidentIQ API listening on port ${env.port}`);
    console.log(`[startup] Allowed frontend origins: ${env.clientUrls.join(", ")}`);
  });
  // Longer than typical proxy idle timeouts to avoid ECONNRESET behind Render's load balancer
  server.keepAliveTimeout = 65_000;
  server.headersTimeout = 66_000;

  const shutdown = async (signal) => {
    console.log(`[shutdown] ${signal} received`);
    server.close();
    await closeMcp();
    await closeDatabase();
    process.exit(0);
  };
  process.on("SIGTERM", () => shutdown("SIGTERM"));
  process.on("SIGINT", () => shutdown("SIGINT"));
}

main().catch((err) => {
  console.error("[startup] Fatal:", err.message);
  process.exit(1);
});
