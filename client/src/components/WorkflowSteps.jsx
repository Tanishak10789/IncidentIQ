// Renders the real step statuses stored by the backend nodes (no fake animation).
import { Spinner } from "./ui.jsx";

const STYLE = {
  pending: { ring: "border-slate-700 text-slate-500", text: "text-slate-500", icon: "○" },
  running: { ring: "border-blue-500 text-blue-300", text: "text-blue-300", icon: null },
  waiting: { ring: "border-purple-500 text-purple-300", text: "text-purple-300", icon: "⏸" },
  completed: { ring: "border-emerald-500 bg-emerald-500/15 text-emerald-300", text: "text-emerald-300", icon: "✓" },
  skipped: { ring: "border-slate-600 text-slate-400", text: "text-slate-400", icon: "–" },
  failed: { ring: "border-red-500 bg-red-500/15 text-red-300", text: "text-red-300", icon: "✕" },
};

function duration(step) {
  if (!step.startedAt || !step.finishedAt) return null;
  const ms = new Date(step.finishedAt) - new Date(step.startedAt);
  return ms < 1000 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`;
}

export default function WorkflowSteps({ steps = [] }) {
  return (
    <ol className="relative space-y-4">
      {steps.map((step, i) => {
        const s = STYLE[step.status] || STYLE.pending;
        return (
          <li key={step.key} className="flex gap-3">
            <div className="flex flex-col items-center">
              <span className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full border-2 text-sm ${s.ring}`}>
                {step.status === "running" ? <Spinner /> : s.icon}
              </span>
              {i < steps.length - 1 && <span className="mt-1 w-px flex-1 bg-slate-800" />}
            </div>
            <div className="min-w-0 pb-1">
              <div className="flex flex-wrap items-center gap-2">
                <span className="text-sm font-medium text-slate-200">{step.label}</span>
                <span className={`text-xs ${s.text}`}>{step.status}</span>
                {duration(step) && <span className="text-xs text-slate-500">{duration(step)}</span>}
              </div>
              {step.detail && <p className="mt-0.5 break-words text-xs text-slate-400">{step.detail}</p>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}
