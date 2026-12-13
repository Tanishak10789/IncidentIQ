// IncidentIQ MCP Server (stdio transport).
// Runs as a SEPARATE process. The backend starts it as a managed child process
// (see mcp/client.js) and talks to it over stdin/stdout using the MCP protocol.
// IMPORTANT: never console.log() here - stdout is the protocol channel. Use console.error for logs.
import { McpServer } from "@modelcontextprotocol/server";
import { StdioServerTransport } from "@modelcontextprotocol/server/stdio";
import { z } from "zod";
import { lookupError } from "./errorCatalog.js";
import { analyzeLogs } from "../lib/logParser.js";

const server = new McpServer({ name: "incidentiq-mcp", version: "1.0.0" });

const asText = (obj) => ({ content: [{ type: "text", text: JSON.stringify(obj, null, 2) }] });

server.registerTool(
  "get_error_details",
  {
    description:
      "Look up a known error signature (e.g. 'MongoServerSelectionError', 'ECONNREFUSED', 'heap out of memory') and return what it means, common causes and diagnostic checks.",
    inputSchema: z.object({
      error_signature: z.string().min(2).max(300).describe("The error type or message to look up"),
    }),
  },
  async ({ error_signature }) => {
    const matches = lookupError(error_signature);
    if (matches.length === 0) {
      return asText({
        error_signature,
        matched: false,
        guidance: "No catalog entry. Inspect the full stack trace, recent deployments and dependency health.",
      });
    }
    return asText({ error_signature, matched: true, entries: matches.slice(0, 2) });
  }
);

server.registerTool(
  "analyze_incident_metrics",
  {
    description:
      "Compute incident metrics from the raw logs of the current investigation: error rate, HTTP status distribution, affected endpoints, error bursts and time span.",
    inputSchema: z.object({
      log_text: z.string().min(1).max(400000).describe("Raw log text (injected automatically by the backend)"),
      focus: z.string().max(200).optional().describe("Optional error type or endpoint to focus on"),
    }),
  },
  async ({ log_text, focus }) => {
    const a = analyzeLogs(log_text, { maxErrorLines: 5000 });

    // Burst detection: count errors per minute where timestamps exist
    const perMinute = {};
    for (const l of a.errorLines) {
      if (!l.timestamp) continue;
      const minute = l.timestamp.replace("T", " ").slice(0, 16);
      perMinute[minute] = (perMinute[minute] || 0) + 1;
    }
    const minutes = Object.entries(perMinute).sort((x, y) => y[1] - x[1]);

    let durationMinutes = null;
    if (a.timeRange) {
      const t1 = Date.parse(a.timeRange.first.replace(" ", "T"));
      const t2 = Date.parse(a.timeRange.last.replace(" ", "T"));
      if (!Number.isNaN(t1) && !Number.isNaN(t2)) durationMinutes = +((t2 - t1) / 60000).toFixed(1);
    }

    const focusMatches = focus
      ? a.errorLines.filter((l) => l.text.toLowerCase().includes(focus.toLowerCase())).length
      : undefined;

    return asText({
      totalLines: a.totalLines,
      errorLines: a.errorCount,
      warningLines: a.warningCount,
      errorRate: a.totalLines ? +(a.errorCount / a.totalLines).toFixed(3) : 0,
      httpRequests: a.requestCount,
      httpStatusDistribution: a.statusCodes,
      serverErrorRatio: a.serverErrorRatio,
      affectedEndpoints: a.topEndpoints.slice(0, 5),
      topErrorTypes: a.topErrorTypes.slice(0, 5),
      timeRange: a.timeRange,
      durationMinutes,
      peakErrorMinute: minutes[0] ? { minute: minutes[0][0], errors: minutes[0][1] } : null,
      ...(focus ? { focus, focusMatches } : {}),
    });
  }
);

const transport = new StdioServerTransport();
await server.connect(transport);
console.error("[mcp-server] IncidentIQ MCP server running on stdio");
