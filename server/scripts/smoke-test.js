// End-to-end smoke test for the IncidentIQ API.
// Usage:
//   node scripts/smoke-test.js                                  (defaults to http://localhost:5000/api)
//   node scripts/smoke-test.js https://your-api.onrender.com/api (test the deployed backend)
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const API = (process.argv[2] || process.env.API_URL || "http://localhost:5000/api").replace(/\/$/, "");
const CLIENT = randomUUID();
const LOGS = fs.readFileSync(path.resolve(__dirname, "../../sample-logs/sample-error.log"), "utf8");

let passed = 0;
let failed = 0;
const check = (name, cond, extra = "") => {
  if (cond) { passed++; console.log(`  PASS  ${name}${extra ? `  (${extra})` : ""}`); }
  else { failed++; console.log(`  FAIL  ${name}${extra ? `  (${extra})` : ""}`); }
};

async function call(method, url, body, isForm = false) {
  const res = await fetch(API + url, {
    method,
    headers: { "X-Client-Id": CLIENT, ...(body && !isForm ? { "Content-Type": "application/json" } : {}) },
    body: body ? (isForm ? body : JSON.stringify(body)) : undefined,
    signal: AbortSignal.timeout(120000), // free-tier backends may need time to wake up
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

async function waitFor(id, statuses, timeoutMs = 120000) {
  const end = Date.now() + timeoutMs;
  while (Date.now() < end) {
    const { data } = await call("GET", `/investigations/${id}`);
    if (statuses.includes(data.status)) return data;
    await new Promise((r) => setTimeout(r, 1500));
  }
  throw new Error(`Timed out waiting for ${statuses.join("/")}`);
}

console.log(`IncidentIQ smoke test against ${API}\n`);

const health = await call("GET", "/health");
check("health endpoint", health.status === 200, `db=${health.data.services?.database?.mode}, llm=${health.data.services?.llm?.model}`);
check("MCP server connected", health.data.services?.mcp?.status === "connected", health.data.services?.mcp?.tools?.join(", "));

const seed = await call("POST", "/knowledge/seed");
check("index built-in runbooks", seed.status === 200, seed.data.results?.map((r) => r.status).join(","));

const search = await call("POST", "/knowledge/search", { query: "MongoServerSelectionError connection timed out" });
check("knowledge search returns MongoDB runbook", search.data.results?.[0]?.docName === "runbook-mongodb-connectivity.txt", search.data.method);

const tools = await call("GET", "/mcp/tools");
check("MCP tool discovery", tools.data.tools?.length >= 2, tools.data.tools?.map((t) => t.name).join(", "));
const mcpCall = await call("POST", "/mcp/call", { name: "get_error_details", arguments: { error_signature: "ECONNREFUSED" } });
check("MCP callTool get_error_details", mcpCall.data.result?.matched === true);

// Investigation with file upload -> approve
const form = new FormData();
form.append("logFile", new Blob([LOGS], { type: "text/plain" }), "sample-error.log");
form.append("question", "Why are user signups failing?");
const created = await call("POST", "/investigations", form, true);
check("start investigation (file upload)", created.status === 202, created.data.id);
const awaiting = await waitFor(created.data.id, ["awaiting_approval", "failed", "no_incident"]);
check("workflow reached human approval", awaiting.status === "awaiting_approval", `${awaiting.category} / ${awaiting.severity} / ${awaiting.aiMode}`);
check("MCP tools executed in workflow", awaiting.toolCalls?.some((t) => t.source.startsWith("mcp") && t.ok));
check("knowledge retrieved in workflow", awaiting.retrieval?.results?.length > 0, awaiting.retrieval?.method);
check("no report before approval", awaiting.report === null);

const approved = await call("POST", `/investigations/${created.data.id}/approval`, { decision: "approved", reviewer: "smoke-test" });
check("approve -> report generated", approved.data.status === "completed" && !!approved.data.report?.markdown, approved.data.report?.reportId);
const again = await call("POST", `/investigations/${created.data.id}/approval`, { decision: "approved" });
check("duplicate approval rejected (409)", again.status === 409);

// Second investigation (pasted logs) -> reject
const second = await call("POST", "/investigations", { logs: "2026-01-01T00:00:00Z ERROR TypeError: Cannot read properties of undefined (reading 'id')\n2026-01-01T00:00:01Z INFO GET /api/x returned 500" });
await waitFor(second.data.id, ["awaiting_approval", "failed"]);
const rejected = await call("POST", `/investigations/${second.data.id}/approval`, { decision: "rejected", comment: "needs more data" });
check("reject -> no report created", rejected.data.status === "rejected" && rejected.data.report === null);

const resolve = await call("PATCH", `/investigations/${created.data.id}/resolve`);
check("mark incident resolved", resolve.data.status === "resolved");

const list = await call("GET", "/investigations?severity=" + awaiting.severity);
check("history filter by severity", list.data.items?.some((i) => i._id === created.data.id));
const stats = await call("GET", "/dashboard/stats");
check("dashboard stats", stats.data.totals?.investigations === 2, JSON.stringify(stats.data.totals));

const evalRun = await call("POST", "/evaluation/run");
check("evaluation run", evalRun.data.metrics?.cases === 10, JSON.stringify(evalRun.data.metrics));

const del = await call("DELETE", `/investigations/${second.data.id}`);
check("delete own record", del.data.deleted === true);
const other = await fetch(`${API}/investigations/${created.data.id}`, { headers: { "X-Client-Id": randomUUID() } });
check("other clients cannot read my record", other.status === 404);

console.log(`\n${passed} passed, ${failed} failed`);
process.exit(failed ? 1 : 0);
