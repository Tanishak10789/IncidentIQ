import { useState } from "react";
import { useSearchParams } from "react-router-dom";
import { api, errorMessage } from "../services/api.js";
import { PageHeader, ErrorBox, Spinner } from "../components/ui.jsx";
import InvestigationDetail from "../components/InvestigationDetail.jsx";
import { useInvestigation } from "../components/useInvestigation.js";

const EXAMPLE = `2026-11-20T09:15:05.004Z ERROR [db] MongoServerSelectionError: connection timed out
2026-11-20T09:15:05.010Z ERROR [api] POST /api/users returned 500 Internal Server Error in 30012ms
2026-11-20T09:15:05.011Z ERROR [api] Database connection failed: unable to connect to cluster0.abcde.mongodb.net
2026-11-20T09:15:07.442Z ERROR [db] MongoServerSelectionError: connection timed out
2026-11-20T09:15:07.450Z ERROR [api] GET /api/orders/6650f1a2 returned 500 Internal Server Error in 30008ms`;

export default function Investigate() {
  const [params, setParams] = useSearchParams();
  const id = params.get("id");
  const [logs, setLogs] = useState("");
  const [question, setQuestion] = useState("");
  const [file, setFile] = useState(null);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState("");
  const { incident, setIncident, error: loadError } = useInvestigation(id);

  const submit = async (e) => {
    e.preventDefault();
    setError("");
    if (!file && !logs.trim()) return setError("Paste some logs or choose a .log/.txt file.");
    setSubmitting(true);
    try {
      const res = await api.startInvestigation({ logs, question, file });
      setParams({ id: res.id });
    } catch (err) {
      setError(errorMessage(err));
    } finally {
      setSubmitting(false);
    }
  };

  const reset = () => {
    setParams({});
    setLogs("");
    setFile(null);
    setQuestion("");
  };

  return (
    <div>
      <PageHeader
        title="Investigate incident"
        subtitle="Upload or paste logs. The agent analyses them, searches the knowledge base, calls MCP tools and asks for your approval before saving a report."
        actions={id && <button className="btn-secondary" onClick={reset}>New investigation</button>}
      />

      {!id && (
        <form onSubmit={submit} className="card space-y-4">
          <div className="grid gap-4 md:grid-cols-2">
            <div>
              <label className="label" htmlFor="file">Upload log file (.log, .txt, max 2 MB)</label>
              <input
                id="file"
                type="file"
                accept=".log,.txt"
                onChange={(e) => setFile(e.target.files?.[0] || null)}
                className="block w-full text-sm text-slate-400 file:mr-3 file:rounded-lg file:border-0 file:bg-blue-600 file:px-3 file:py-2 file:text-sm file:text-white hover:file:bg-blue-500"
              />
              {file && <p className="mt-1 text-xs text-slate-400">{file.name} ({Math.round(file.size / 1024)} KB) - the file is used instead of pasted text.</p>}
            </div>
            <div>
              <label className="label" htmlFor="q">Investigation question (optional)</label>
              <input id="q" className="input" placeholder="e.g. Why are user signups failing since 09:15?" value={question} onChange={(e) => setQuestion(e.target.value)} maxLength={1000} />
            </div>
          </div>
          <div>
            <div className="flex items-center justify-between">
              <label className="label" htmlFor="logs">Or paste logs</label>
              <button type="button" className="text-xs text-blue-400 hover:text-blue-300" onClick={() => setLogs(EXAMPLE)}>Insert example</button>
            </div>
            <textarea id="logs" className="input font-mono text-xs" rows={12} placeholder="Paste application logs here..." value={logs} onChange={(e) => setLogs(e.target.value)} disabled={!!file} />
          </div>
          <ErrorBox message={error} />
          <button className="btn-primary" disabled={submitting}>
            {submitting && <Spinner />} Investigate
          </button>
        </form>
      )}

      {id && (
        <>
          <ErrorBox message={loadError} />
          {!incident && !loadError && <div className="flex justify-center py-20 text-slate-400"><Spinner className="h-6 w-6" /></div>}
          {incident && <InvestigationDetail incident={incident} onUpdated={setIncident} />}
        </>
      )}
    </div>
  );
}
