import { useEffect, useState } from "react";
import { Link, useSearchParams } from "react-router-dom";
import { api, errorMessage } from "../services/api.js";
import { PageHeader, ErrorBox, Empty, Spinner, StatusBadge, SeverityBadge } from "../components/ui.jsx";
import WorkflowSteps from "../components/WorkflowSteps.jsx";
import { useInvestigation } from "../components/useInvestigation.js";

const GRAPH = [
  ["START", ""],
  ["log_analyzer", "analyze_logs + group_errors tools"],
  ["incident_classifier", "rule-based category + calculate_severity tool"],
  ["knowledge_retriever", "search_knowledge_base (Qdrant / BM25)"],
  ["investigation_agent", "LLM + bound MCP tools, max 3 iterations"],
  ["conditional decision", "errors found? -> approval, else END"],
  ["human_approval", "LangGraph interrupt() / Command({resume})"],
  ["conditional decision", "approved? -> report, else END"],
  ["report_generator", "generate_incident_report tool, saved once"],
  ["END", ""],
];

function McpPlayground() {
  const [tools, setTools] = useState(null);
  const [error, setError] = useState("");
  const [name, setName] = useState("get_error_details");
  const [args, setArgs] = useState('{ "error_signature": "ECONNREFUSED" }');
  const [logText, setLogText] = useState("");
  const [result, setResult] = useState(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api.mcpTools().then(setTools).catch((e) => setError(errorMessage(e)));
  }, []);

  const select = (t) => {
    setName(t.name);
    setResult(null);
    setArgs(t.name === "analyze_incident_metrics" ? '{ "focus": "MongoServerSelectionError" }' : '{ "error_signature": "ECONNREFUSED" }');
  };

  const run = async () => {
    setBusy(true);
    setError("");
    try {
      setResult(await api.callMcp({ name, arguments: JSON.parse(args || "{}"), logText: logText || undefined }));
    } catch (e) {
      setError(e instanceof SyntaxError ? "Arguments must be valid JSON" : errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="card">
      <h3 className="mb-1 text-sm font-semibold uppercase tracking-wide text-slate-400">MCP tools (discovered live)</h3>
      <p className="mb-3 text-xs text-slate-500">
        {tools ? `Server status: ${tools.status.status} via ${tools.status.transport}` : "Loading..."}
      </p>
      <ErrorBox message={error} />
      {tools && (
        <div className="space-y-2">
          {tools.tools.map((t) => (
            <button key={t.name} onClick={() => select(t)} className={`block w-full rounded-lg border p-3 text-left ${name === t.name ? "border-blue-500 bg-blue-500/10" : "border-slate-800 bg-navy-900"}`}>
              <div className="font-mono text-sm text-slate-200">{t.name}</div>
              <div className="mt-0.5 text-xs text-slate-400">{t.description}</div>
              <div className="mt-1 text-[11px] text-slate-500">params: {Object.keys(t.inputSchema?.properties || {}).join(", ")}</div>
            </button>
          ))}
          <label className="label mt-3">Arguments (JSON)</label>
          <textarea className="input font-mono text-xs" rows={2} value={args} onChange={(e) => setArgs(e.target.value)} />
          {name === "analyze_incident_metrics" && (
            <>
              <label className="label">log_text (injected by backend)</label>
              <textarea className="input font-mono text-xs" rows={4} value={logText} onChange={(e) => setLogText(e.target.value)} placeholder="Paste logs to analyse" />
            </>
          )}
          <button className="btn-primary" onClick={run} disabled={busy}>{busy && <Spinner />} Execute via callTool()</button>
          {result && (
            <pre className="mt-2 max-h-80 overflow-auto rounded-lg bg-navy-950 p-3 text-xs text-slate-300">
              {`// ${result.name} - ${result.durationMs} ms\n`}{JSON.stringify(result.result, null, 2)}
            </pre>
          )}
        </div>
      )}
    </div>
  );
}

export default function AgentWorkflow() {
  const [params, setParams] = useSearchParams();
  const [recent, setRecent] = useState(null);
  const id = params.get("id") || recent?.[0]?._id;
  const { incident } = useInvestigation(id);

  useEffect(() => {
    api.listInvestigations({ limit: 10 }).then((d) => setRecent(d.items.filter((i) => !i.isDemo))).catch(() => setRecent([]));
  }, []);

  return (
    <div>
      <PageHeader title="Agent workflow" subtitle="Live status of the LangGraph nodes for a real investigation, plus the MCP tools discovered at runtime." />
      <div className="grid gap-5 lg:grid-cols-3">
        <div className="card">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Graph</h3>
          <ol className="space-y-1.5">
            {GRAPH.map(([node, desc], i) => (
              <li key={i} className="text-xs">
                <span className={`font-mono ${node === node.toUpperCase() ? "text-slate-500" : node.includes("decision") ? "text-purple-300" : "text-blue-300"}`}>{node}</span>
                {desc && <span className="block text-slate-500">{desc}</span>}
                {i < GRAPH.length - 1 && <span className="block text-slate-700">↓</span>}
              </li>
            ))}
          </ol>
        </div>

        <div className="card">
          <div className="mb-3 flex items-center justify-between gap-2">
            <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">Execution status</h3>
            {recent?.length > 0 && (
              <select className="input w-40 py-1 text-xs" value={id || ""} onChange={(e) => setParams({ id: e.target.value })}>
                {recent.map((r) => <option key={r._id} value={r._id}>{r.title.slice(0, 40)}</option>)}
              </select>
            )}
          </div>
          {recent && recent.length === 0 && !params.get("id") && (
            <Empty>Run an investigation to see real node execution. <Link to="/investigate" className="text-blue-400">Start one</Link></Empty>
          )}
          {incident && (
            <>
              <div className="mb-4 flex flex-wrap items-center gap-2">
                <StatusBadge status={incident.status} />
                <SeverityBadge severity={incident.severity} />
                <Link to={`/history/${incident._id}`} className="text-xs text-blue-400">open details →</Link>
              </div>
              <WorkflowSteps steps={incident.steps} />
            </>
          )}
        </div>

        <McpPlayground />
      </div>
    </div>
  );
}
