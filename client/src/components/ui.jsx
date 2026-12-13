// Small shared UI building blocks.

const SEVERITY_STYLES = {
  CRITICAL: "bg-red-500/15 text-red-300 border-red-500/40",
  HIGH: "bg-orange-500/15 text-orange-300 border-orange-500/40",
  MEDIUM: "bg-yellow-500/15 text-yellow-300 border-yellow-500/40",
  LOW: "bg-slate-500/15 text-slate-300 border-slate-500/40",
};

export const SEVERITY_COLORS = { CRITICAL: "#ef4444", HIGH: "#f97316", MEDIUM: "#eab308", LOW: "#64748b" };

export function SeverityBadge({ severity }) {
  if (!severity) return <span className="text-xs text-slate-500">-</span>;
  return (
    <span className={`inline-flex items-center gap-1 rounded-md border px-2 py-0.5 text-xs font-semibold ${SEVERITY_STYLES[severity]}`}>
      <span className="h-1.5 w-1.5 rounded-full" style={{ background: SEVERITY_COLORS[severity] }} />
      {severity}
    </span>
  );
}

const STATUS_STYLES = {
  running: "bg-blue-500/15 text-blue-300",
  resuming: "bg-blue-500/15 text-blue-300",
  awaiting_approval: "bg-purple-500/15 text-purple-300",
  completed: "bg-sky-500/15 text-sky-300",
  resolved: "bg-emerald-500/15 text-emerald-300",
  rejected: "bg-slate-500/15 text-slate-300",
  no_incident: "bg-emerald-500/10 text-emerald-300",
  failed: "bg-red-500/15 text-red-300",
};

export function StatusBadge({ status }) {
  return (
    <span className={`rounded-md px-2 py-0.5 text-xs font-medium ${STATUS_STYLES[status] || "bg-slate-700 text-slate-300"}`}>
      {String(status || "").replace(/_/g, " ")}
    </span>
  );
}

export function DemoBadge() {
  return <span className="rounded bg-amber-500/20 px-1.5 py-0.5 text-[10px] font-bold uppercase tracking-wider text-amber-300">Demo</span>;
}

export function PageHeader({ title, subtitle, actions }) {
  return (
    <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
      <div>
        <h1 className="text-2xl font-semibold text-white">{title}</h1>
        {subtitle && <p className="mt-1 text-sm text-slate-400">{subtitle}</p>}
      </div>
      {actions && <div className="flex flex-wrap gap-2">{actions}</div>}
    </div>
  );
}

export function ErrorBox({ message }) {
  if (!message) return null;
  return <div className="rounded-lg border border-red-500/40 bg-red-500/10 px-4 py-3 text-sm text-red-200">{message}</div>;
}

export function Spinner({ className = "h-4 w-4" }) {
  return <span className={`inline-block animate-spin rounded-full border-2 border-current border-t-transparent ${className}`} />;
}

export function Empty({ children }) {
  return <div className="rounded-lg border border-dashed border-slate-700 px-4 py-8 text-center text-sm text-slate-500">{children}</div>;
}

export function formatDate(iso) {
  if (!iso) return "-";
  return new Date(iso).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" });
}
