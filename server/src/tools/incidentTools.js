// The five custom LangChain tools. Each validates its input with Zod and computes
// its output from the actual data - nothing is hardcoded.
import { tool } from "@langchain/core/tools";
import { z } from "zod";
import { analyzeLogs, groupErrors } from "../lib/logParser.js";
import { calculateSeverity } from "../lib/severity.js";
import { retrieve } from "../rag/retriever.js";

export const analyzeLogsTool = tool(
  async ({ log_text }) => {
    const a = analyzeLogs(log_text);
    return JSON.stringify(a);
  },
  {
    name: "analyze_logs",
    description: "Parse raw application logs: count log levels, extract error lines, HTTP status codes, endpoints and error types.",
    schema: z.object({ log_text: z.string().min(1).max(400000).describe("Raw log text") }),
  }
);

const errorLineSchema = z.object({
  lineNo: z.number(),
  text: z.string(),
  level: z.string(),
  timestamp: z.string().nullable().optional(),
  status: z.number().nullable().optional(),
  endpoint: z.string().nullable().optional(),
  errorTypes: z.array(z.string()).default([]),
});

export const groupErrorsTool = tool(
  async ({ error_lines }) => JSON.stringify(groupErrors(error_lines)),
  {
    name: "group_errors",
    description: "Group similar error lines into signatures (numbers, ids, IPs and timestamps are normalized).",
    schema: z.object({ error_lines: z.array(errorLineSchema).max(5000) }),
  }
);

export const calculateSeverityTool = tool(
  async ({ analysis, category }) => JSON.stringify(calculateSeverity({ analysis, category })),
  {
    name: "calculate_severity",
    description: "Compute incident severity (LOW/MEDIUM/HIGH/CRITICAL) from log analysis using transparent point-based rules.",
    schema: z.object({
      analysis: z.object({
        errorCount: z.number(),
        levelCounts: z.record(z.string(), z.number()),
        serverErrorCount: z.number(),
        serverErrorRatio: z.number(),
        requestCount: z.number(),
        errorLines: z.array(errorLineSchema),
      }).passthrough(),
      category: z.string(),
    }),
  }
);

export const searchKnowledgeBaseTool = tool(
  async ({ query, k }) => {
    const { results, method } = await retrieve(query, k);
    return JSON.stringify({
      method,
      results: results.map((r) => ({ source: r.docName, score: r.score, content: r.content.slice(0, 700) })),
    });
  },
  {
    name: "search_knowledge_base",
    description: "Search the technical knowledge base (runbooks and uploaded documentation) for content relevant to an error or question.",
    schema: z.object({
      query: z.string().min(2).max(500).describe("What to search for, e.g. 'MongoDB connection timeout troubleshooting'"),
      k: z.number().int().min(1).max(8).default(4),
    }),
  }
);

const reportInputSchema = z.object({
  incidentId: z.string(),
  title: z.string(),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]),
  category: z.string(),
  summary: z.string(),
  rootCauses: z.array(z.object({ hypothesis: z.string(), confidence: z.number().min(0).max(1).optional(), reasoning: z.string().optional() })),
  evidence: z.array(z.object({ text: z.string(), verified: z.boolean(), lineNo: z.number().nullable().optional() })),
  recommendations: z.array(z.string()),
  sources: z.array(z.string()).default([]),
  metrics: z.record(z.string(), z.any()).optional(),
  approvedBy: z.string().optional(),
  aiMode: z.string(),
});

export function buildReport(input) {
  const data = reportInputSchema.parse(input);
  const now = new Date().toISOString();
  const verified = data.evidence.filter((e) => e.verified);
  const unverified = data.evidence.filter((e) => !e.verified);
  const lines = [
    `# Incident Report: ${data.title}`,
    "",
    `- **Incident ID:** ${data.incidentId}`,
    `- **Severity:** ${data.severity}`,
    `- **Category:** ${data.category}`,
    `- **Generated:** ${now}`,
    `- **Analysis mode:** ${data.aiMode}`,
    `- **Approved by:** ${data.approvedBy || "reviewer"}`,
    "",
    "## Summary",
    data.summary,
    "",
    "## Confirmed Evidence (found in the logs)",
    ...(verified.length ? verified.map((e) => `- ${e.lineNo ? `[line ${e.lineNo}] ` : ""}\`${e.text}\``) : ["- None"]),
    "",
    "## Possible Root Causes (AI/rule hypotheses - not confirmed)",
    ...data.rootCauses.map(
      (r, i) =>
        `${i + 1}. ${r.hypothesis}${r.confidence !== undefined ? ` _(estimated confidence ${Math.round(r.confidence * 100)}%, not calibrated)_` : ""}${r.reasoning ? `\n   - Reasoning: ${r.reasoning}` : ""}`
    ),
    "",
    ...(unverified.length
      ? ["## Unverified Claims (could not be matched to log lines)", ...unverified.map((e) => `- ${e.text}`), ""]
      : []),
    "## Recommended Actions",
    ...data.recommendations.map((r, i) => `${i + 1}. ${r}`),
    "",
    "## Knowledge Sources",
    ...(data.sources.length ? data.sources.map((s) => `- ${s}`) : ["- No knowledge base documents matched"]),
  ];
  if (data.metrics) {
    lines.push("", "## Metrics", "```json", JSON.stringify(data.metrics, null, 2), "```");
  }
  return {
    reportId: `RPT-${data.incidentId.slice(0, 8).toUpperCase()}`,
    generatedAt: now,
    markdown: lines.join("\n"),
  };
}

export const generateIncidentReportTool = tool(async (input) => JSON.stringify(buildReport(input)), {
  name: "generate_incident_report",
  description: "Generate the final markdown incident report from a completed, approved investigation.",
  schema: reportInputSchema,
});

export const localTools = {
  analyze_logs: analyzeLogsTool,
  group_errors: groupErrorsTool,
  calculate_severity: calculateSeverityTool,
  search_knowledge_base: searchKnowledgeBaseTool,
  generate_incident_report: generateIncidentReportTool,
};
