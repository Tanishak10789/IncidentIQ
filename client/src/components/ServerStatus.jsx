// Shows backend health. On free-tier hosting the API sleeps when idle; the first request
// wakes it (can take ~30-60s), so we show a clear "waking up" state and retry.
import { useEffect, useState } from "react";
import { api } from "../services/api.js";

export default function ServerStatus() {
  const [state, setState] = useState({ phase: "checking", health: null });

  useEffect(() => {
    let cancelled = false;
    let attempts = 0;
    async function check() {
      attempts++;
      try {
        const health = await api.health();
        if (!cancelled) setState({ phase: "online", health });
      } catch (err) {
        if (cancelled) return;
        if (err?.response?.data?.services) {
          setState({ phase: "degraded", health: err.response.data });
        } else if (attempts < 4) {
          setState({ phase: "waking", health: null });
          setTimeout(check, 5000);
        } else setState({ phase: "offline", health: null });
      }
    }
    check();
    const t = setInterval(() => attempts >= 1 && check(), 120_000);
    return () => {
      cancelled = true;
      clearInterval(t);
    };
  }, []);

  const s = state.health?.services;
  const dot = { online: "bg-emerald-400", degraded: "bg-yellow-400", waking: "bg-blue-400 animate-pulse", checking: "bg-slate-500 animate-pulse", offline: "bg-red-500" }[state.phase];
  const label = {
    online: "API online",
    degraded: "API degraded",
    waking: "Waking server (free tier)...",
    checking: "Checking API...",
    offline: "API unreachable",
  }[state.phase];

  return (
    <div className="text-xs">
      <div className="flex items-center gap-2 text-slate-300">
        <span className={`h-2 w-2 rounded-full ${dot}`} />
        {label}
      </div>
      {s && (
        <ul className="mt-2 space-y-0.5 text-slate-500">
          <li>DB: {s.database.mode}</li>
          <li>LLM: {s.llm.model}</li>
          <li>RAG: {s.qdrant.status === "ok" ? "Qdrant" : s.qdrant.status === "disabled" ? "keyword" : "Qdrant error"}</li>
          <li>MCP: {s.mcp.status}</li>
        </ul>
      )}
    </div>
  );
}
