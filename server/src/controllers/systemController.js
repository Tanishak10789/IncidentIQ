import { z } from "zod";
import { dbHealth } from "../config/db.js";
import { describeConfig } from "../config/env.js";
import { qdrantHealth } from "../rag/vectorStore.js";
import { mcpStatus, listMcpTools, callMcpTool } from "../mcp/client.js";
import { llmLabel } from "../services/llm.js";
import { runEvaluation, getLastEvaluation, getTestCases } from "../evaluation/runEvaluation.js";

const startedAt = new Date().toISOString();

// Production health check (used by Render). Returns 200 while the API process and database are usable.
export async function health(req, res) {
  const [db, qdrant] = await Promise.all([dbHealth(), qdrantHealth()]);
  const mcp = mcpStatus();
  const ok = db.status === "ok";
  res.status(ok ? 200 : 503).json({
    status: ok ? "ok" : "degraded",
    uptimeSeconds: Math.round(process.uptime()),
    startedAt,
    services: { database: db, qdrant, mcp, llm: { model: llmLabel() } },
    config: describeConfig(),
  });
}

export async function getMcpTools(req, res) {
  const tools = await listMcpTools();
  res.json({ status: mcpStatus(), tools });
}

const callSchema = z.object({
  name: z.string().min(1).max(100),
  arguments: z.record(z.string(), z.any()).default({}),
  logText: z.string().max(400000).optional(),
});

export async function callMcp(req, res) {
  const { name, arguments: args, logText } = callSchema.parse(req.body || {});
  const started = Date.now();
  const result = await callMcpTool(name, args, { logText });
  res.json({ name, durationMs: Date.now() - started, result: result.data });
}

export const evaluationCases = (req, res) => res.json({ cases: getTestCases() });
export const evaluationLatest = (req, res) => res.json(getLastEvaluation() || { results: null });
export async function evaluationRun(req, res) {
  res.json(await runEvaluation());
}
