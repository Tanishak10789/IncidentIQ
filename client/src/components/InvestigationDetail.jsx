// Full view of one investigation: severity/category, hypotheses vs confirmed evidence,
// recommendations, RAG sources, MCP/tool calls, approval panel and the final report.
import { useState } from "react";
import { api, errorMessage, ACTIVE_STATUSES } from "../services/api.js";
import { SeverityBadge, StatusBadge, DemoBadge, ErrorBox, Spinner, formatDate } from "./ui.jsx";
import WorkflowSteps from "./WorkflowSteps.jsx";
import Markdown from "./Markdown.jsx";

function Section({ title, children, right }) {
  return (
    <div className="card">
      <div className="mb-3 flex items-center justify-between gap-2">
        <h3 className="text-sm font-semibold uppercase tracking-wide text-slate-400">{title}</h3>
        {right}
      </div>
      {children}
    </div>
  );
}

function ApprovalPanel({ incident, onUpdated }) {
  const [comment, setComment] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const decide = async (decision) => {
    setBusy(decision);
    setError("");
    try {
      onUpdated(await api.submitApproval(incident._id, { decision, comment, reviewer: "web-reviewer" }));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy("");
    }
  };
  const a = incident.approval || {};
  return (
    <div className="card border-purple-500/40 bg-purple-500/5">
      <div className="mb-2 flex items-center gap-2">
        <span className="h-2 w-2 animate-pulse rounded-full bg-purple-400" />
        <h3 className="text-sm font-semibold text-purple-200">Human approval required</h3>
      </div>
      <dl className="space-y-2 text-sm">
        <div>
          <dt className="label">Proposed action</dt>
          <dd className="text-slate-200">{a.description || a.action}</dd>
        </div>
        <div>
          <dt className="label">Reason</dt>
          <dd className="text-slate-300">{a.reason}</dd>
        </div>
      </dl>
      <textarea className="input mt-3" rows={2} placeholder="Optional comment for the record" value={comment} onChange={(e) => setComment(e.target.value)} />
      <div className="mt-3 flex gap-2">
        <button className="btn-success" disabled={!!busy} onClick={() => decide("approved")}>
          {busy === "approved" && <Spinner />} Approve & generate report
        </button>
        <button className="btn-danger" disabled={!!busy} onClick={() => decide("rejected")}>
          {busy === "rejected" && <Spinner />} Reject
        </button>
      </div>
      <div className="mt-3"><ErrorBox message={error} /></div>
    </div>
  );
}

export default function InvestigationDetail({ incident, onUpdated, showWorkflow = true }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const inv = incident.investigation;
  const active = ACTIVE_STATUSES.includes(incident.status);
  const sev = incident.severityDetails;

  const resolve = async () => {
    setBusy(true);
    try {
      onUpdated(await api.resolveInvestigation(incident._id));
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-5">
      <div className="card">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              {incident.isDemo && <DemoBadge />}
              <StatusBadge status={incident.status} />
              {active && <Spinner className="h-3 w-3 text-blue-300" />}
            </div>
            <h2 className="mt-2 text-xl font-semibold text-white">{incident.title}</h2>
            <p className="mt-1 text-xs text-slate-500">
              {formatDate(incident.createdAt)} · {incident.source?.fileName || incident.source?.type} · {incident.aiMode || "analysis pending"}
            </p>
            {incident.question && <p className="mt-2 text-sm text-slate-300">Q: {incident.question}</p>}
          </div>
          <div className="flex flex-col items-end gap-2">
            <SeverityBadge severity={incident.severity} />
            {incident.category && <span className="text-sm text-slate-300">{incident.category}</span>}
            {incident.status === "completed" && (
              <button className="btn-success px-3 py-1.5 text-xs" disabled={busy} onClick={resolve}>Mark resolved</button>
            )}
          </div>
        </div>
        {incident.error && <div className="mt-3"><ErrorBox message={incident.error} /></div>}
        <div className="mt-3"><ErrorBox message={error} /></div>
      </div>

      {incident.status === "awaiting_approval" && <ApprovalPanel incident={incident} onUpdated={onUpdated} />}

      <div className="grid gap-5 lg:grid-cols-3">
        <div className="space-y-5 lg:col-span-2">
          {inv && (
            <Section title="AI analysis" right={<span className="text-xs text-slate-500">{inv.aiMode}</span>}>
              <p className="text-sm text-slate-200">{inv.summary}</p>

              <h4 className="label mt-4">Possible root causes (hypotheses)</h4>
              <ul className="space-y-2">
                {inv.rootCauses.map((r, i) => (
                  <li key={i} className="rounded-lg border border-slate-800 bg-navy-900 p-3">
                    <div className="flex items-start justify-between gap-3">
                      <span className="text-sm text-slate-100">{r.hypothesis}</span>
                      {r.confidence !== undefined && (
                        <span className="shrink-0 text-xs text-slate-400" title="Model-estimated, not calibrated">
                          ~{Math.round(r.confidence * 100)}%*
                        </span>
                      )}
                    </div>
                    {r.reasoning && <p className="mt-1 text-xs text-slate-400">{r.reasoning}</p>}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-slate-500">* Confidence values are estimates, not calibrated probabilities.</p>

              <h4 className="label mt-4">Evidence</h4>
              <ul className="space-y-1.5">
                {inv.evidence.map((e, i) => (
                  <li key={i} className="flex items-start gap-2 text-sm">
                    <span className={`mt-0.5 shrink-0 rounded px-1.5 text-[10px] font-bold uppercase ${e.verified ? "bg-emerald-500/20 text-emerald-300" : "bg-yellow-500/20 text-yellow-300"}`}>
                      {e.verified ? "confirmed" : "unverified"}
                    </span>
                    <code className="break-all text-xs text-slate-300">{e.text}</code>
                    {e.lineNo && <span className="shrink-0 text-xs text-slate-500">line {e.lineNo}</span>}
                  </li>
                ))}
              </ul>
              <p className="mt-1 text-[11px] text-slate-500">Confirmed = text found in the uploaded logs. Unverified = AI claim not found in the logs.</p>

              <h4 className="label mt-4">Recommended actions</h4>
              <ol className="list-decimal space-y-1 pl-5 text-sm text-slate-300">
                {inv.recommendations.map((r, i) => <li key={i}>{r}</li>)}
              </ol>
            </Section>
          )}

          {incident.report && (
            <Section title={`Incident report ${incident.report.reportId}`}>
              <Markdown source={incident.report.markdown} />
            </Section>
          )}

          {incident.groups?.length > 0 && (
            <Section title={`Error groups (${incident.groups.length})`}>
              <div className="space-y-2">
                {incident.groups.slice(0, 8).map((g, i) => (
                  <div key={i} className="flex gap-3 rounded-lg bg-navy-900 p-2.5">
                    <span className="shrink-0 rounded bg-red-500/15 px-2 py-0.5 text-xs font-semibold text-red-300">{g.count}x</span>
                    <code className="break-all text-xs text-slate-300">{g.sample}</code>
                  </div>
                ))}
              </div>
            </Section>
          )}
        </div>

        <div className="space-y-5">
          {showWorkflow && (
            <Section title="Agent workflow">
              <WorkflowSteps steps={incident.steps} />
            </Section>
          )}

          {sev && (
            <Section title="Severity reasoning">
              <ul className="space-y-1 text-xs text-slate-400">
                {sev.reasons?.map((r, i) => <li key={i}>{r}</li>)}
              </ul>
              <p className="mt-2 text-xs text-slate-500">Rule score {sev.score} · {sev.thresholds}</p>
              {sev.reconciliation && <p className="mt-2 text-xs text-slate-300">{sev.reconciliation}</p>}
            </Section>
          )}

          {incident.retrieval && (
            <Section title="Retrieved documentation">
              <p className="mb-2 text-xs text-slate-500">Method: {incident.retrieval.method}</p>
              {incident.retrieval.results?.length ? (
                <ul className="space-y-2">
                  {incident.retrieval.results.map((r, i) => (
                    <li key={i} className="rounded-lg bg-navy-900 p-2.5">
                      <div className="flex justify-between gap-2 text-xs">
                        <span className="font-medium text-blue-300">{r.docName}</span>
                        <span className="text-slate-500">score {r.score}</span>
                      </div>
                      <p className="mt-1 line-clamp-3 text-xs text-slate-400">{r.content}</p>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-xs text-slate-500">No documents matched. Add runbooks in the Knowledge Base.</p>
              )}
            </Section>
          )}

          {incident.toolCalls?.length > 0 && (
            <Section title="Tool calls">
              <ul className="space-y-2">
                {incident.toolCalls.map((t, i) => (
                  <li key={i} className="rounded-lg bg-navy-900 p-2.5 text-xs">
                    <div className="flex items-center justify-between gap-2">
                      <span className="font-mono text-slate-200">{t.name}</span>
                      <span className={t.ok ? "text-emerald-300" : "text-red-300"}>{t.ok ? "ok" : "error"} · {t.durationMs}ms</span>
                    </div>
                    <div className="mt-0.5 text-slate-500">source: {t.source} · args: {JSON.stringify(t.args)}</div>
                    {t.error && <div className="mt-1 text-red-300">{t.error}</div>}
                  </li>
                ))}
              </ul>
            </Section>
          )}

          {inv?.metrics && (
            <Section title="Incident metrics (MCP)">
              <dl className="grid grid-cols-2 gap-2 text-xs">
                <dt className="text-slate-500">Error rate</dt><dd className="text-slate-200">{Math.round(inv.metrics.errorRate * 100)}%</dd>
                <dt className="text-slate-500">5xx ratio</dt><dd className="text-slate-200">{Math.round(inv.metrics.serverErrorRatio * 100)}%</dd>
                <dt className="text-slate-500">Duration</dt><dd className="text-slate-200">{inv.metrics.durationMinutes ?? "-"} min</dd>
                <dt className="text-slate-500">Peak minute</dt><dd className="text-slate-200">{inv.metrics.peakErrorMinute ? `${inv.metrics.peakErrorMinute.errors} errors` : "-"}</dd>
              </dl>
              {inv.metrics.affectedEndpoints?.length > 0 && (
                <ul className="mt-2 space-y-0.5 text-xs text-slate-400">
                  {inv.metrics.affectedEndpoints.map((e) => <li key={e.name}>{e.name} ({e.count})</li>)}
                </ul>
              )}
            </Section>
          )}
        </div>
      </div>
    </div>
  );
}
