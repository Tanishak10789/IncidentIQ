import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { PieChart, Pie, Cell, ResponsiveContainer, Tooltip, BarChart, Bar, XAxis, YAxis, CartesianGrid } from "recharts";
import { api, errorMessage } from "../services/api.js";
import { PageHeader, SeverityBadge, StatusBadge, DemoBadge, ErrorBox, Empty, formatDate, SEVERITY_COLORS, Spinner } from "../components/ui.jsx";

function Stat({ label, value, accent }) {
  return (
    <div className="card">
      <div className="text-xs uppercase tracking-wide text-slate-400">{label}</div>
      <div className={`mt-2 text-3xl font-semibold ${accent}`}>{value}</div>
    </div>
  );
}

const tooltipStyle = { background: "#0e1629", border: "1px solid #1e293b", borderRadius: 8, color: "#e2e8f0", fontSize: 12 };

export default function Dashboard() {
  const [stats, setStats] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const load = () => api.stats().then(setStats).catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
  }, []);

  const demo = async (action) => {
    setBusy(true);
    try {
      await (action === "seed" ? api.seedDemo() : api.clearDemo());
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy(false);
    }
  };

  const t = stats?.totals;
  const severityData = stats?.bySeverity.filter((s) => s.value > 0) || [];

  return (
    <div>
      <PageHeader
        title="Dashboard"
        subtitle="All figures are computed from your saved investigations."
        actions={
          <>
            {t?.demoRecords > 0 ? (
              <button className="btn-secondary" disabled={busy} onClick={() => demo("clear")}>Remove demo data</button>
            ) : (
              <button className="btn-secondary" disabled={busy} onClick={() => demo("seed")}>Load demo data</button>
            )}
            <Link to="/investigate" className="btn-primary">New investigation</Link>
          </>
        }
      />
      <ErrorBox message={error} />
      {!stats && !error && <div className="flex justify-center py-20 text-slate-400"><Spinner className="h-6 w-6" /></div>}

      {stats && (
        <>
          {t.demoRecords > 0 && (
            <div className="mb-4 rounded-lg border border-amber-500/30 bg-amber-500/10 px-4 py-2 text-sm text-amber-200">
              Includes {t.demoRecords} demo record(s) generated from sample logs. They are marked with a DEMO badge.
            </div>
          )}
          <div className="grid grid-cols-2 gap-4 lg:grid-cols-4">
            <Stat label="Total investigations" value={t.investigations} accent="text-white" />
            <Stat label="Critical incidents" value={t.critical} accent="text-red-400" />
            <Stat label="High severity" value={t.high} accent="text-orange-400" />
            <Stat label="Resolved" value={t.resolved} accent="text-emerald-400" />
          </div>
          {t.awaitingApproval > 0 && (
            <Link to="/history?status=awaiting_approval" className="mt-4 block rounded-lg border border-purple-500/40 bg-purple-500/10 px-4 py-2 text-sm text-purple-200">
              {t.awaitingApproval} investigation(s) waiting for your approval →
            </Link>
          )}

          <div className="mt-6 grid gap-5 lg:grid-cols-2">
            <div className="card">
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-400">Severity distribution</h3>
              {severityData.length ? (
                <ResponsiveContainer width="100%" height={240}>
                  <PieChart>
                    <Pie data={severityData} dataKey="value" nameKey="name" innerRadius={55} outerRadius={90} paddingAngle={2}>
                      {severityData.map((s) => <Cell key={s.name} fill={SEVERITY_COLORS[s.name]} stroke="#0e1629" />)}
                    </Pie>
                    <Tooltip contentStyle={tooltipStyle} />
                  </PieChart>
                </ResponsiveContainer>
              ) : (
                <Empty>No investigations yet.</Empty>
              )}
              <div className="mt-2 flex flex-wrap justify-center gap-4 text-xs text-slate-400">
                {severityData.map((s) => (
                  <span key={s.name} className="flex items-center gap-1.5">
                    <span className="h-2 w-2 rounded-full" style={{ background: SEVERITY_COLORS[s.name] }} />{s.name} ({s.value})
                  </span>
                ))}
              </div>
            </div>
            <div className="card">
              <h3 className="mb-4 text-sm font-semibold uppercase tracking-wide text-slate-400">Incidents by category</h3>
              {stats.byCategory.length ? (
                <ResponsiveContainer width="100%" height={260}>
                  <BarChart data={stats.byCategory} layout="vertical" margin={{ left: 20 }}>
                    <CartesianGrid stroke="#1e293b" horizontal={false} />
                    <XAxis type="number" allowDecimals={false} stroke="#64748b" fontSize={12} />
                    <YAxis type="category" dataKey="name" stroke="#94a3b8" fontSize={12} width={120} />
                    <Tooltip contentStyle={tooltipStyle} cursor={{ fill: "#1a274433" }} />
                    <Bar dataKey="value" fill="#3b82f6" radius={[0, 4, 4, 0]} />
                  </BarChart>
                </ResponsiveContainer>
              ) : (
                <Empty>No categorized incidents yet.</Empty>
              )}
            </div>
          </div>

          <div className="mt-6 grid gap-5 lg:grid-cols-3">
            <div className="card lg:col-span-2">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Recent investigations</h3>
              {stats.recent.length ? (
                <ul className="divide-y divide-slate-800">
                  {stats.recent.map((i) => (
                    <li key={i._id}>
                      <Link to={`/history/${i._id}`} className="flex items-center justify-between gap-3 py-3 hover:opacity-80">
                        <div className="min-w-0">
                          <div className="flex items-center gap-2">
                            {i.isDemo && <DemoBadge />}
                            <span className="truncate text-sm text-slate-200">{i.title}</span>
                          </div>
                          <div className="text-xs text-slate-500">{i.category || "-"} · {formatDate(i.createdAt)}</div>
                        </div>
                        <div className="flex shrink-0 items-center gap-2">
                          <StatusBadge status={i.status} />
                          <SeverityBadge severity={i.severity} />
                        </div>
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>
                  No investigations yet. <Link to="/investigate" className="text-blue-400">Run your first one</Link> or load demo data.
                </Empty>
              )}
            </div>
            <div className="card">
              <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Recent activity</h3>
              {stats.activity.length ? (
                <ul className="space-y-3">
                  {stats.activity.map((a, idx) => (
                    <li key={idx} className="text-xs">
                      <Link to={`/history/${a.incidentId}`} className="text-slate-300 hover:text-white">{a.text}</Link>
                      <div className="text-slate-500">{formatDate(a.at)}</div>
                    </li>
                  ))}
                </ul>
              ) : (
                <Empty>No activity yet.</Empty>
              )}
            </div>
          </div>
        </>
      )}
    </div>
  );
}
