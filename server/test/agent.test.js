// Tests the LangGraph workflow end-to-end with a scripted fake chat model, so the
// LLM tool-calling path (MCP + RAG tools, JSON parsing, grounding, interrupt/resume)
// is exercised without spending API credits. Run: npm test
import { test, before, after } from "node:test";
import assert from "node:assert/strict";
import { AIMessage } from "@langchain/core/messages";
import { Command, MemorySaver } from "@langchain/langgraph";
import { connectDatabase } from "../src/config/db.js";
import { initMcp, closeMcp } from "../src/mcp/client.js";
import { setChatModelOverride } from "../src/services/llm.js";
import { buildGraph } from "../src/agents/graph.js";
import { IncidentModel } from "../src/models/incidentModel.js";

const LOGS = `2026-01-01T10:00:01Z ERROR MongoServerSelectionError: connection timed out
2026-01-01T10:00:01Z INFO POST /api/users returned 500
2026-01-01T10:00:02Z ERROR Database connection failed`;

class ScriptedModel {
  constructor(script) { this.script = script; this.calls = 0; this.boundTools = []; }
  bindTools(tools) { this.boundTools = tools; return this; }
  async invoke() {
    const step = this.script[this.calls++];
    if (step instanceof Error) throw step;
    return step;
  }
}

before(async () => {
  await connectDatabase();
  await initMcp();
});
after(async () => {
  setChatModelOverride(null);
  await closeMcp();
});

async function newIncident() {
  return IncidentModel.create({ ownerId: "test-client-1", question: "why?", source: { type: "paste" }, logExcerpt: LOGS, logSize: LOGS.length });
}

test("LLM agent calls MCP tools, verifies evidence, pauses for approval and resumes once", async () => {
  const model = new ScriptedModel([
    new AIMessage({
      content: "",
      tool_calls: [
        { id: "c1", name: "analyze_incident_metrics", args: {} },
        { id: "c2", name: "get_error_details", args: { error_signature: "MongoServerSelectionError" } },
      ],
    }),
    new AIMessage({
      content: "```json\n" + JSON.stringify({
        title: "Database Connectivity Failure",
        summary: "The API cannot reach MongoDB.",
        rootCauses: [{ hypothesis: "MongoDB unreachable", confidence: 0.85, reasoning: "timeouts" }],
        evidence: ["MongoServerSelectionError: connection timed out", "Redis cluster exploded"],
        recommendations: ["Verify MongoDB availability"],
        suggestedSeverity: "CRITICAL",
        severityReason: "All writes failing",
      }) + "\n```",
    }),
  ]);
  setChatModelOverride(model);
  const graph = buildGraph(new MemorySaver());
  const incident = await newIncident();
  const cfg = { configurable: { thread_id: incident._id } };

  const r1 = await graph.invoke({ incidentId: incident._id, logs: LOGS, question: "why?" }, cfg);
  assert.ok(r1.__interrupt__?.length, "graph should pause at human approval");

  const names = model.boundTools.map((t) => t.function?.name || t.name);
  assert.ok(names.includes("analyze_incident_metrics") && names.includes("get_error_details"), "MCP tools must be bound dynamically");
  assert.ok(names.includes("search_knowledge_base"));

  const mcpCalls = r1.toolCalls.filter((t) => t.source === "mcp");
  assert.equal(mcpCalls.length, 2);
  assert.ok(mcpCalls.every((t) => t.ok));
  assert.equal(r1.investigation.evidence[0].verified, true);
  assert.equal(r1.investigation.evidence[1].verified, false, "fabricated evidence must be flagged");
  assert.equal(r1.severity.level, "CRITICAL", "AI may raise HIGH -> CRITICAL (one level)");
  assert.equal((await IncidentModel.findById(incident._id)).status, "awaiting_approval");

  await IncidentModel.transition(incident._id, "awaiting_approval", "resuming");
  const r2 = await graph.invoke(new Command({ resume: { decision: "approved", reviewer: "tester" } }), cfg);
  assert.ok(r2.report?.markdown.includes("Database Connectivity Failure"));
  assert.ok(r2.report.markdown.includes("Unverified Claims"));
  const saved = await IncidentModel.findById(incident._id);
  assert.equal(saved.report.reportId, r2.report.reportId);
  assert.equal(await IncidentModel.saveReportOnce(incident._id, { reportId: "dup" }), false, "second report must be blocked");
});

test("LLM failure (e.g. Groq 429) falls back to rule-based investigation", async () => {
  setChatModelOverride(new ScriptedModel([Object.assign(new Error("429 Rate limit reached"), { status: 429 })]));
  const graph = buildGraph(new MemorySaver());
  const incident = await newIncident();
  const r = await graph.invoke({ incidentId: incident._id, logs: LOGS }, { configurable: { thread_id: incident._id } });
  assert.match(r.investigation.aiMode, /rule-based fallback/);
  assert.ok(r.toolCalls.some((t) => t.source.startsWith("mcp") && t.ok));
  assert.ok(r.__interrupt__?.length);
});

test("rejection ends the workflow without a report", async () => {
  setChatModelOverride(null);
  const graph = buildGraph(new MemorySaver());
  const incident = await newIncident();
  const cfg = { configurable: { thread_id: incident._id } };
  await graph.invoke({ incidentId: incident._id, logs: LOGS }, cfg);
  const r = await graph.invoke(new Command({ resume: { decision: "rejected" } }), cfg);
  assert.equal(r.approval.decision, "rejected");
  assert.equal(r.report, undefined);
  assert.equal((await IncidentModel.findById(incident._id)).report, null);
});
