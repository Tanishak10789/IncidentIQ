// LangGraph nodes. Each node:
//  1. marks its workflow step as running (real status, shown in the UI)
//  2. does its work using the custom tools / MCP / RAG / LLM
//  3. persists results to the incident record and returns a state update
import { interrupt } from "@langchain/langgraph";
import { ToolMessage, SystemMessage, HumanMessage } from "@langchain/core/messages";
import { z } from "zod";
import {
  analyzeLogsTool,
  groupErrorsTool,
  calculateSeverityTool,
  searchKnowledgeBaseTool,
  generateIncidentReportTool,
} from "../tools/incidentTools.js";
import { classifyIncident } from "../lib/classifier.js";
import { verifyEvidence } from "../lib/logParser.js";
import { reconcileSeverity } from "../lib/severity.js";
import { retrieve } from "../rag/retriever.js";
import { getMcpToolsForLLM, callMcpTool, isMcpTool, mcpStatus } from "../mcp/client.js";
import { getChatModel, extractJson, llmLabel } from "../services/llm.js";
import { IncidentModel } from "../models/incidentModel.js";
import { tracker } from "../services/workflowTracker.js";

const MAX_AGENT_ITERATIONS = 3; // caps LLM calls per investigation (cost control)

// ---------- 1. Log Analyzer ----------
export async function logAnalyzerNode(state) {
  const id = state.incidentId;
  await tracker.start(id, "log_analysis");
  const analysis = JSON.parse(await analyzeLogsTool.invoke({ log_text: state.logs }));
  const groups = JSON.parse(await groupErrorsTool.invoke({ error_lines: analysis.errorLines }));
  const { errorLines, ...stats } = analysis;
  await IncidentModel.update(id, { logStats: stats, groups: groups.slice(0, 15) });
  await tracker.complete(id, "log_analysis", `${analysis.totalLines} lines, ${analysis.errorCount} errors, ${groups.length} error groups`);
  return { analysis, groups };
}

// ---------- 2. Incident Classifier ----------
export async function classifierNode(state) {
  const id = state.incidentId;
  await tracker.start(id, "classification");
  const classification = classifyIncident(state.analysis, state.groups);
  const severity = JSON.parse(
    await calculateSeverityTool.invoke({ analysis: state.analysis, category: classification.category })
  );
  severity.ruleLevel = severity.level;
  await IncidentModel.update(id, {
    classification,
    category: classification.category,
    severity: severity.level,
    severityDetails: severity,
  });
  await tracker.complete(id, "classification", `${classification.category} / ${severity.level} (score ${severity.score})`);
  return { classification, severity };
}

// ---------- 3. Knowledge Retriever (RAG) ----------
export function buildRetrievalQuery(state) {
  const parts = [
    state.question,
    state.classification?.category,
    ...(state.analysis?.topErrorTypes || []).slice(0, 4).map((e) => e.name),
    ...(state.groups || []).slice(0, 2).map((g) => g.signature.slice(0, 120)),
  ];
  return parts.filter(Boolean).join(" ").slice(0, 600);
}

export async function knowledgeRetrieverNode(state) {
  const id = state.incidentId;
  await tracker.start(id, "knowledge_retrieval");
  if (!state.analysis.errorCount && !state.question) {
    await tracker.skip(id, "knowledge_retrieval", "No errors found in logs");
    return { retrieval: { method: "none", results: [] } };
  }
  const query = buildRetrievalQuery(state);
  const retrieval = await retrieve(query, 4);
  retrieval.query = query;
  await IncidentModel.update(id, {
    retrieval: { ...retrieval, results: retrieval.results.map((r) => ({ ...r, content: r.content.slice(0, 1200) })) },
  });
  await tracker.complete(
    id,
    "knowledge_retrieval",
    retrieval.results.length ? `${retrieval.results.length} chunks via ${retrieval.method}` : `No matching documents (${retrieval.method})`
  );
  return { retrieval };
}

// ---------- 4. Investigation Agent (LLM + tools + MCP) ----------
const investigationSchema = z.object({
  title: z.string().min(3).max(120),
  summary: z.string().min(5),
  rootCauses: z
    .array(
      z.object({
        hypothesis: z.string(),
        confidence: z.coerce.number().min(0).max(1).catch(0.5),
        reasoning: z.string().optional().default(""),
      })
    )
    .min(1)
    .max(5),
  evidence: z.array(z.string()).max(10).default([]),
  recommendations: z.array(z.string()).min(1).max(8),
  suggestedSeverity: z.string().optional(),
  severityReason: z.string().optional(),
});

const SYSTEM_PROMPT = `You are IncidentIQ, a senior site-reliability engineer investigating a production incident.
You have tools:
- analyze_incident_metrics (MCP): metrics computed from the incident's raw logs. Call it once.
- get_error_details (MCP): explains a known error signature. Call it for the most important error type.
- search_knowledge_base: searches runbooks/documentation. Use only if the provided context is insufficient.

Rules:
- Base conclusions ONLY on the provided log analysis, tool results and documentation.
- "evidence" must be short EXACT substrings copied from the log lines shown to you. Never invent log lines.
- Root causes are hypotheses; give each a confidence between 0 and 1.
- suggestedSeverity must be one of LOW, MEDIUM, HIGH, CRITICAL.
When finished with tools, reply with ONLY this JSON (no markdown):
{"title": "...", "summary": "...", "rootCauses": [{"hypothesis": "...", "confidence": 0.7, "reasoning": "..."}],
 "evidence": ["exact log substring"], "recommendations": ["..."], "suggestedSeverity": "HIGH", "severityReason": "..."}`;

function buildUserPrompt(state) {
  const a = state.analysis;
  const groups = (state.groups || []).slice(0, 8).map((g) => `- (${g.count}x, ${g.level}) ${g.sample.slice(0, 220)}`);
  const docs = (state.retrieval?.results || []).map((r, i) => `[${i + 1}] ${r.docName}: ${r.content.slice(0, 600)}`);
  return [
    `User question: ${state.question || "What is the root cause of these errors?"}`,
    ``,
    `Log analysis: ${a.totalLines} lines, ${a.errorCount} errors, ${a.warningCount} warnings, HTTP status codes ${JSON.stringify(a.statusCodes)}.`,
    `Top error types: ${a.topErrorTypes.slice(0, 6).map((e) => `${e.name} (${e.count})`).join(", ") || "none"}`,
    `Error groups (sample lines):`,
    ...groups,
    ``,
    `Rule-based classification: ${state.classification.category} (confidence ${state.classification.confidence})`,
    `Rule-based severity: ${state.severity.level} because: ${state.severity.reasons.join("; ")}`,
    ``,
    `Retrieved documentation:`,
    ...(docs.length ? docs : ["(no documents matched)"]),
  ].join("\n");
}

async function executeToolCall(call, state) {
  const started = Date.now();
  const record = { name: call.name, args: call.args, source: "local", ok: true, durationMs: 0, resultPreview: "", error: null };
  let content;
  try {
    if (await isMcpTool(call.name)) {
      record.source = "mcp";
      const { text } = await callMcpTool(call.name, call.args, { logText: state.logs });
      content = text;
    } else if (call.name === "search_knowledge_base") {
      content = await searchKnowledgeBaseTool.invoke(call.args);
    } else {
      throw new Error(`Tool ${call.name} is not available to the agent`);
    }
  } catch (err) {
    record.ok = false;
    record.error = err.message;
    content = JSON.stringify({ error: err.message });
  }
  record.durationMs = Date.now() - started;
  record.resultPreview = String(content).slice(0, 600);
  if (record.ok && call.name === "analyze_incident_metrics") {
    try { record.result = JSON.parse(content); } catch { /* keep preview only */ }
  }
  return { record, content: String(content).slice(0, 2500) }; // small tool payloads keep Groq free-tier token usage low
}

async function runLlmInvestigation(state, model) {
  const id = state.incidentId;
  const toolCalls = [];
  let mcpStarted = false;

  const mcpTools = mcpStatus().status === "connected" ? await getMcpToolsForLLM().catch(() => []) : [];
  const modelWithTools = model.bindTools([...mcpTools, searchKnowledgeBaseTool]);
  const messages = [new SystemMessage(SYSTEM_PROMPT), new HumanMessage(buildUserPrompt(state))];

  let response = null;
  for (let i = 0; i < MAX_AGENT_ITERATIONS; i++) {
    response = await modelWithTools.invoke(messages);
    messages.push(response);
    const calls = response.tool_calls || [];
    if (!calls.length) break;
    for (const call of calls.slice(0, 4)) {
      if (!mcpStarted && (await isMcpTool(call.name))) {
        mcpStarted = true;
        await tracker.start(id, "mcp_tools");
      }
      const { record, content } = await executeToolCall(call, state);
      toolCalls.push(record);
      messages.push(new ToolMessage({ tool_call_id: call.id, name: call.name, content }));
    }
    response = null;
  }

  // If the loop ended while the model still wanted tools, ask for the final answer without tools
  if (!response) {
    messages.push(new HumanMessage("Stop calling tools. Return the final JSON answer now."));
    response = await model.invoke(messages);
  }

  let parsed;
  try {
    parsed = investigationSchema.parse(extractJson(response.content));
  } catch (firstErr) {
    messages.push(response, new HumanMessage("Your answer was not valid JSON for the required schema. Return ONLY the JSON object."));
    const retry = await model.invoke(messages);
    parsed = investigationSchema.parse(extractJson(retry.content));
  }
  return { parsed, toolCalls };
}

async function runRuleBasedInvestigation(state, reason) {
  const id = state.incidentId;
  const toolCalls = [];
  const a = state.analysis;
  const topTypes = a.topErrorTypes.slice(0, 2).map((e) => e.name);
  if (!topTypes.length && state.groups?.[0]) topTypes.push(state.groups[0].signature.slice(0, 200));

  // The rule-based path still uses the MCP server for error knowledge and metrics
  await tracker.start(id, "mcp_tools");
  const catalog = [];
  for (const sig of topTypes) {
    const { record, content } = await executeToolCall({ name: "get_error_details", args: { error_signature: sig } }, state);
    toolCalls.push(record);
    try {
      const data = JSON.parse(content);
      if (data.matched) catalog.push(...data.entries);
    } catch { /* tool error already recorded */ }
  }

  const unique = [...new Map(catalog.map((c) => [c.id, c])).values()].slice(0, 2);
  const rootCauses = unique.length
    ? unique.flatMap((entry, idx) =>
        entry.commonCauses.slice(0, 2).map((cause, j) => ({
          hypothesis: cause,
          confidence: +(0.6 - idx * 0.15 - j * 0.1).toFixed(2),
          reasoning: `Common cause of "${entry.title}" (error catalog match)`,
        }))
      )
    : [{ hypothesis: `Unclassified ${state.classification.category} failure - manual review needed`, confidence: 0.3, reasoning: "No catalog match" }];

  const recommendations = unique.length
    ? [...new Set(unique.flatMap((e) => e.checks))].slice(0, 6)
    : ["Review the full stack traces", "Check recent deployments", "Verify health of dependent services"];

  const docs = state.retrieval?.results || [];
  if (docs.length) recommendations.push(`Follow the runbook guidance in "${docs[0].docName}"`);

  return {
    parsed: {
      title: unique[0]?.title || `${state.classification.category} incident`,
      summary: `Rule-based analysis (${reason}). Detected ${a.errorCount} error lines in ${state.groups.length} groups. ` +
        `Most frequent: "${state.groups[0]?.sample.slice(0, 160) || "n/a"}". Category ${state.classification.category}, severity ${state.severity.level}.`,
      rootCauses,
      evidence: state.groups.slice(0, 4).map((g) => g.sample.slice(0, 200)),
      recommendations,
    },
    toolCalls,
  };
}

export async function investigationAgentNode(state) {
  const id = state.incidentId;
  if (!state.analysis.errorCount) {
    await tracker.skip(id, "ai_investigation", "No errors to investigate");
    await tracker.skip(id, "mcp_tools", "No errors to investigate");
    return { investigation: null, toolCalls: [] };
  }
  await tracker.start(id, "ai_investigation", llmLabel());

  const model = getChatModel();
  let result;
  let aiMode;
  if (model) {
    try {
      result = await runLlmInvestigation(state, model);
      aiMode = `llm (${llmLabel()})`;
    } catch (err) {
      const short = String(err.message || err).slice(0, 160);
      console.warn("[agent] LLM investigation failed, using rule-based fallback:", short);
      result = await runRuleBasedInvestigation(state, `LLM unavailable: ${short}`);
      aiMode = `rule-based fallback (LLM error: ${short})`;
    }
  } else {
    result = await runRuleBasedInvestigation(state, "no LLM key configured");
    aiMode = "rule-based (no LLM key configured)";
  }

  let { parsed, toolCalls } = result;

  // Guarantee incident metrics: if the LLM skipped the MCP metrics tool, the backend calls it
  if (!toolCalls.some((t) => t.name === "analyze_incident_metrics")) {
    if (!toolCalls.some((t) => t.source === "mcp")) await tracker.start(id, "mcp_tools");
    const { record } = await executeToolCall({ name: "analyze_incident_metrics", args: {} }, state);
    record.source = record.source === "mcp" ? "mcp (auto)" : record.source;
    toolCalls.push(record);
  }

  const mcpCalls = toolCalls.filter((t) => t.source.startsWith("mcp"));
  const mcpOk = mcpCalls.filter((t) => t.ok);
  if (mcpCalls.length && mcpOk.length === 0) await tracker.fail(id, "mcp_tools", mcpCalls[0].error);
  else await tracker.complete(id, "mcp_tools", `${mcpOk.length}/${mcpCalls.length} MCP calls: ${[...new Set(mcpCalls.map((t) => t.name))].join(", ")}`);

  const metrics = toolCalls.find((t) => t.name === "analyze_incident_metrics" && t.ok)?.result || null;

  // Grounding: mark each evidence item as verified (found in logs) or unverified (AI claim)
  const evidence = parsed.evidence.map((text) => ({ text, ...verifyEvidence(text, state.logs) }));

  const recon = reconcileSeverity(state.severity.level, parsed.suggestedSeverity, parsed.severityReason);
  const severity = { ...state.severity, level: recon.final, aiSuggested: parsed.suggestedSeverity || null, reconciliation: recon.note };

  const investigation = {
    title: parsed.title,
    summary: parsed.summary,
    rootCauses: parsed.rootCauses,
    evidence,
    recommendations: parsed.recommendations,
    metrics,
    aiMode,
    groundingRate: evidence.length ? +(evidence.filter((e) => e.verified).length / evidence.length).toFixed(2) : null,
  };

  await IncidentModel.update(id, {
    title: parsed.title,
    investigation,
    toolCalls,
    severity: severity.level,
    severityDetails: severity,
    aiMode,
  });
  await tracker.complete(id, "ai_investigation", `${aiMode}; ${parsed.rootCauses.length} hypotheses, ${evidence.filter((e) => e.verified).length}/${evidence.length} evidence verified`);
  return { investigation, toolCalls, severity };
}

// ---------- Conditional decision ----------
export function routeAfterInvestigation(state) {
  return state.analysis?.errorCount > 0 && state.investigation ? "human_approval" : "__end__";
}

// ---------- 5. Human Approval (interrupt / resume) ----------
export async function humanApprovalNode(state) {
  const id = state.incidentId;
  const proposedAction = {
    action: "save_incident_report",
    description: `Generate and save the incident report "${state.investigation.title}" (${state.severity.level}, ${state.classification.category}).`,
    reason: `${state.analysis.errorCount} error lines analysed; ${state.investigation.rootCauses.length} root-cause hypotheses; ` +
      `${state.investigation.evidence.filter((e) => e.verified).length}/${state.investigation.evidence.length} evidence items verified against the logs.`,
  };

  // NOTE: code before interrupt() runs again on resume, so these writes are idempotent:
  // the transition only happens while status is still "running".
  const moved = await IncidentModel.transition(id, "running", "awaiting_approval", { approval: { ...proposedAction, decision: null } });
  if (moved) await tracker.waiting(id, "approval", "Waiting for reviewer decision");

  const answer = interrupt({ type: "approval_required", incidentId: id, ...proposedAction });

  const decision = String(answer?.decision || "").toLowerCase() === "approved" ? "approved" : "rejected";
  const approval = {
    ...proposedAction,
    decision,
    comment: answer?.comment || "",
    reviewer: answer?.reviewer || "reviewer",
    decidedAt: new Date().toISOString(),
  };
  await IncidentModel.update(id, { approval });
  await tracker.complete(id, "approval", decision === "approved" ? "Approved by reviewer" : `Rejected${approval.comment ? `: ${approval.comment}` : ""}`);
  return { approval };
}

export function routeAfterApproval(state) {
  return state.approval?.decision === "approved" ? "report_generator" : "__end__";
}

// ---------- 6. Report Generator ----------
export async function reportGeneratorNode(state) {
  const id = state.incidentId;
  const existing = await IncidentModel.findById(id);
  if (existing?.report) {
    // Idempotency: a report already exists (e.g. duplicate resume) - never create a second one
    await tracker.complete(id, "report_generation", "Report already existed - duplicate prevented");
    return { report: existing.report };
  }
  await tracker.start(id, "report_generation");
  const inv = state.investigation;
  const report = JSON.parse(
    await generateIncidentReportTool.invoke({
      incidentId: id,
      title: inv.title,
      severity: state.severity.level,
      category: state.classification.category,
      summary: inv.summary,
      rootCauses: inv.rootCauses,
      evidence: inv.evidence.map((e) => ({ text: e.text, verified: e.verified, lineNo: e.lineNo ?? null })),
      recommendations: inv.recommendations,
      sources: [...new Set((state.retrieval?.results || []).map((r) => r.docName))],
      metrics: inv.metrics || undefined,
      approvedBy: state.approval?.reviewer,
      aiMode: inv.aiMode,
    })
  );
  const saved = await IncidentModel.saveReportOnce(id, report);
  await tracker.complete(id, "report_generation", saved ? `Report ${report.reportId} saved` : "Report already existed - duplicate prevented");
  return { report };
}
