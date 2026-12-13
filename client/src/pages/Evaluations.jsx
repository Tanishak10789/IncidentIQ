import { useEffect, useState } from "react";
import { api, errorMessage } from "../services/api.js";
import { PageHeader, ErrorBox, Spinner, SeverityBadge, Empty, formatDate } from "../components/ui.jsx";

const Mark = ({ ok }) => (ok === null ? <span className="text-slate-500">n/a</span> : ok ? <span className="text-emerald-400">✓</span> : <span className="text-red-400">✕</span>);

function Metric({ label, value }) {
  return (
    <div className="card">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className="mt-2 text-2xl font-semibold text-white">{value === null || value === undefined ? "n/a" : `${value}%`}</div>
    </div>
  );
}

export default function Evaluations() {
  const [run, setRun] = useState(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    api.evaluationLatest().then((d) => d.results && setRun(d)).catch(() => {});
  }, []);

  const execute = async () => {
    setBusy(true);
    setError("");
    try {
      setRun(await api.runEvaluation());
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div>
      <PageHeader
        title="Evaluation"
        subtitle="Small development evaluation - 10 hand-written test cases. Not a production benchmark."
        actions={<button className="btn-primary" onClick={execute} disabled={busy}>{busy && <Spinner />} Run evaluation</button>}
      />
      <div className="mb-4 rounded-lg border border-slate-700 bg-navy-850 px-4 py-3 text-xs text-slate-400">
        Scores the deterministic pipeline (log analysis, classification, severity rules, retrieval and the evidence-grounding checker).
        LLM answers are not scored here, so running it costs no API credits. The severity rules were tuned on these same cases, so the
        numbers are optimistic. For a meaningful retrieval score, index the built-in runbooks in the Knowledge Base first.
      </div>
      <ErrorBox message={error} />
      {!run && !busy && <Empty>Click "Run evaluation" to score the 10 test cases.</Empty>}
      {run && (
        <>
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-5">
            <Metric label="Classification accuracy" value={run.metrics.classificationAccuracy} />
            <Metric label="Severity exact" value={run.metrics.severityExactAccuracy} />
            <Metric label="Severity within 1 level" value={run.metrics.severityWithinOneLevel} />
            <Metric label="Retrieval hit@3" value={run.metrics.retrievalHitRateAt3} />
            <Metric label="Grounding checker" value={run.metrics.groundingCheckerAccuracy} />
          </div>
          <p className="mt-3 text-xs text-slate-500">Ran {formatDate(run.ranAt)} in {run.durationMs} ms · retrieval: {run.retrievalMethod}</p>
          <div className="card mt-4 overflow-x-auto p-0">
            <table className="w-full text-sm">
              <thead className="border-b border-slate-800 text-left text-xs uppercase text-slate-500">
                <tr>
                  <th className="px-4 py-3">Case</th>
                  <th className="px-3 py-3">Category (exp → got)</th>
                  <th className="px-3 py-3">Severity (exp → got)</th>
                  <th className="px-3 py-3">Expected doc retrieved</th>
                  <th className="px-3 py-3">Grounding</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-800">
                {run.results.map((r) => (
                  <tr key={r.id}>
                    <td className="px-4 py-3"><div className="text-slate-200">{r.id}</div><div className="text-xs text-slate-500">{r.name}</div></td>
                    <td className="px-3 text-xs"><Mark ok={r.categoryCorrect} /> {r.expectedCategory} → <span className="text-slate-200">{r.predictedCategory}</span></td>
                    <td className="px-3 text-xs">
                      <div className="flex items-center gap-1.5"><Mark ok={r.severityExact} /><SeverityBadge severity={r.expectedSeverity} /> → <SeverityBadge severity={r.predictedSeverity} /></div>
                    </td>
                    <td className="px-3 text-xs"><Mark ok={r.retrievalHit} /> <span className="text-slate-500">{r.expectedDoc || "-"}</span></td>
                    <td className="px-3 text-xs">
                      <Mark ok={r.groundingCorrect} /> real {r.groundingRealVerified}, fake {r.groundingFabricatedRejected ? "rejected" : "accepted"}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      )}
    </div>
  );
}
