// Minimal, safe markdown renderer for generated reports (headings, lists, bold, code).
// React escapes all text, so no HTML injection is possible.

function inline(text, keyBase) {
  const parts = text.split(/(\*\*[^*]+\*\*|`[^`]+`|_[^_]+_)/g).filter(Boolean);
  return parts.map((p, i) => {
    const key = `${keyBase}-${i}`;
    if (p.startsWith("**")) return <strong key={key} className="text-slate-100">{p.slice(2, -2)}</strong>;
    if (p.startsWith("`")) return <code key={key} className="rounded bg-navy-950 px-1 py-0.5 text-xs text-emerald-300">{p.slice(1, -1)}</code>;
    if (p.startsWith("_") && p.length > 2) return <em key={key} className="text-slate-400">{p.slice(1, -1)}</em>;
    return p;
  });
}

export default function Markdown({ source = "" }) {
  const lines = source.split("\n");
  const out = [];
  let inCode = false;
  let code = [];
  lines.forEach((line, i) => {
    if (line.startsWith("```")) {
      if (inCode) {
        out.push(<pre key={i} className="my-2 overflow-x-auto rounded-lg bg-navy-950 p-3 text-xs text-slate-300">{code.join("\n")}</pre>);
        code = [];
      }
      inCode = !inCode;
      return;
    }
    if (inCode) return code.push(line);
    if (line.startsWith("# ")) out.push(<h2 key={i} className="mb-2 mt-1 text-lg font-semibold text-white">{line.slice(2)}</h2>);
    else if (line.startsWith("## ")) out.push(<h3 key={i} className="mb-1 mt-4 text-sm font-semibold uppercase tracking-wide text-blue-300">{line.slice(3)}</h3>);
    else if (/^\s*- /.test(line)) out.push(<div key={i} className={`flex gap-2 text-sm text-slate-300 ${line.startsWith("   ") ? "pl-6" : ""}`}><span className="text-slate-500">•</span><span>{inline(line.replace(/^\s*- /, ""), i)}</span></div>);
    else if (/^\d+\. /.test(line)) out.push(<div key={i} className="text-sm text-slate-300">{inline(line, i)}</div>);
    else if (line.trim()) out.push(<p key={i} className="text-sm text-slate-300">{inline(line, i)}</p>);
  });
  return <div className="space-y-1">{out}</div>;
}
