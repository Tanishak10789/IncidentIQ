import { useEffect, useState } from "react";
import { Link, useParams, useSearchParams, useNavigate } from "react-router-dom";
import { api, errorMessage } from "../services/api.js";
import { PageHeader, SeverityBadge, StatusBadge, DemoBadge, ErrorBox, Empty, Spinner, formatDate } from "../components/ui.jsx";
import InvestigationDetail from "../components/InvestigationDetail.jsx";
import { useInvestigation } from "../components/useInvestigation.js";

function Detail({ id }) {
  const { incident, setIncident, error } = useInvestigation(id);
  return (
    <div>
      <PageHeader title="Investigation details" actions={<Link to="/history" className="btn-secondary">← Back to history</Link>} />
      <ErrorBox message={error} />
      {!incident && !error && <Spinner className="h-6 w-6" />}
      {incident && <InvestigationDetail incident={incident} onUpdated={setIncident} />}
    </div>
  );
}

export default function IncidentHistory() {
  const { id } = useParams();
  const navigate = useNavigate();
  const [params, setParams] = useSearchParams();
  const [search, setSearch] = useState(params.get("search") || "");
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const severity = params.get("severity") || "";
  const status = params.get("status") || "";
  const page = Number(params.get("page") || 1);

  useEffect(() => {
    if (id) return;
    setData(null);
    api
      .listInvestigations({ search: params.get("search") || undefined, severity: severity || undefined, status: status || undefined, page, limit: 15 })
      .then(setData)
      .catch((e) => setError(errorMessage(e)));
  }, [id, params, severity, status, page]);

  if (id) return <Detail id={id} />;

  const setParam = (key, value) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    if (key !== "page") next.delete("page");
    setParams(next);
  };

  const remove = async (incidentId) => {
    if (!window.confirm("Delete this investigation permanently?")) return;
    try {
      await api.deleteInvestigation(incidentId);
      setData((d) => ({ ...d, items: d.items.filter((i) => i._id !== incidentId), total: d.total - 1 }));
    } catch (e) {
      setError(errorMessage(e));
    }
  };

  const pages = data ? Math.max(1, Math.ceil(data.total / data.limit)) : 1;

  return (
    <div>
      <PageHeader title="Incident history" subtitle="Your saved investigations. Records are tied to this browser." />
      <div className="card mb-4 flex flex-wrap gap-3">
        <form
          className="flex min-w-[240px] flex-1 gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            setParam("search", search.trim());
          }}
        >
          <input className="input" placeholder="Search title, category, question or log text" value={search} onChange={(e) => setSearch(e.target.value)} />
          <button className="btn-secondary">Search</button>
        </form>
        <select className="input w-auto" value={severity} onChange={(e) => setParam("severity", e.target.value)}>
          <option value="">All severities</option>
          {["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((s) => <option key={s}>{s}</option>)}
        </select>
        <select className="input w-auto" value={status} onChange={(e) => setParam("status", e.target.value)}>
          <option value="">All statuses</option>
          {["awaiting_approval", "completed", "resolved", "rejected", "no_incident", "failed", "running"].map((s) => (
            <option key={s} value={s}>{s.replace("_", " ")}</option>
          ))}
        </select>
      </div>
      <ErrorBox message={error} />

      <div className="card overflow-x-auto p-0">
        {!data ? (
          <div className="p-6"><Spinner /></div>
        ) : data.items.length === 0 ? (
          <div className="p-5"><Empty>No investigations match these filters.</Empty></div>
        ) : (
          <table className="w-full text-sm">
            <thead className="border-b border-slate-800 text-left text-xs uppercase text-slate-500">
              <tr>
                <th className="px-5 py-3">Incident</th>
                <th className="px-3 py-3">Severity</th>
                <th className="px-3 py-3">Status</th>
                <th className="px-3 py-3">Report</th>
                <th className="px-3 py-3">Created</th>
                <th className="px-5 py-3"></th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-800">
              {data.items.map((i) => (
                <tr key={i._id} className="cursor-pointer hover:bg-navy-800/50" onClick={() => navigate(`/history/${i._id}`)}>
                  <td className="px-5 py-3">
                    <div className="flex items-center gap-2">
                      {i.isDemo && <DemoBadge />}
                      <span className="text-slate-200">{i.title}</span>
                    </div>
                    <div className="text-xs text-slate-500">{i.category || "-"}</div>
                  </td>
                  <td className="px-3"><SeverityBadge severity={i.severity} /></td>
                  <td className="px-3"><StatusBadge status={i.status} /></td>
                  <td className="px-3 text-xs text-slate-400">{i.report?.reportId || "-"}</td>
                  <td className="px-3 text-xs text-slate-400">{formatDate(i.createdAt)}</td>
                  <td className="px-5 text-right">
                    <button
                      className="text-xs text-red-400 hover:text-red-300"
                      onClick={(e) => {
                        e.stopPropagation();
                        remove(i._id);
                      }}
                    >
                      Delete
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
      {data && pages > 1 && (
        <div className="mt-4 flex items-center justify-end gap-2 text-sm text-slate-400">
          <button className="btn-secondary px-3 py-1" disabled={page <= 1} onClick={() => setParam("page", String(page - 1))}>Prev</button>
          Page {page} of {pages}
          <button className="btn-secondary px-3 py-1" disabled={page >= pages} onClick={() => setParam("page", String(page + 1))}>Next</button>
        </div>
      )}
    </div>
  );
}
