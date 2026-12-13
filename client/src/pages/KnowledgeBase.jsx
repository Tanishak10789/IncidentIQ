import { useEffect, useState } from "react";
import { api, errorMessage } from "../services/api.js";
import { PageHeader, ErrorBox, Empty, Spinner, formatDate } from "../components/ui.jsx";

const STATUS = {
  indexed: "bg-emerald-500/15 text-emerald-300",
  processing: "bg-blue-500/15 text-blue-300",
  keyword_only: "bg-yellow-500/15 text-yellow-300",
  failed: "bg-red-500/15 text-red-300",
};

export default function KnowledgeBase() {
  const [data, setData] = useState(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState("");
  const [query, setQuery] = useState("MongoDB connection timed out");
  const [search, setSearch] = useState(null);

  const load = () => api.listDocuments().then(setData).catch((e) => setError(errorMessage(e)));
  useEffect(() => {
    load();
  }, []);

  const run = async (key, fn) => {
    setBusy(key);
    setError("");
    try {
      await fn();
      await load();
    } catch (e) {
      setError(errorMessage(e));
    } finally {
      setBusy("");
    }
  };

  const onUpload = (e) => {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (file) run("upload", async () => {
      const r = await api.uploadDocument(file);
      if (r.error) setError(`${r.name}: ${r.error}`);
    });
  };

  const doSearch = (e) => {
    e.preventDefault();
    run("search", async () => setSearch(await api.searchKnowledge(query, 4)));
  };

  return (
    <div>
      <PageHeader
        title="Knowledge base"
        subtitle="Upload PDF or TXT documentation. Text is extracted, chunked, embedded with Gemini and stored in Qdrant for similarity search."
        actions={
          <>
            <button className="btn-secondary" disabled={!!busy} onClick={() => run("seed", api.seedKnowledge)}>
              {busy === "seed" && <Spinner />} Index built-in runbooks
            </button>
            <label className={`btn-primary cursor-pointer ${busy ? "pointer-events-none opacity-50" : ""}`}>
              {busy === "upload" && <Spinner />} Upload PDF / TXT
              <input type="file" accept=".pdf,.txt,.md" className="hidden" onChange={onUpload} />
            </label>
          </>
        }
      />
      {data && (
        <p className="mb-4 text-xs text-slate-400">
          Retrieval mode: <span className="font-medium text-slate-200">{data.mode === "qdrant-vector" ? "Qdrant vector similarity (Gemini embeddings)" : "Keyword BM25 (configure GOOGLE_API_KEY + QDRANT_URL for vector search)"}</span>
          {" · "}Original files are not stored; only extracted text chunks are kept.
        </p>
      )}
      <ErrorBox message={error} />

      <div className="mt-4 grid gap-5 lg:grid-cols-5">
        <div className="card lg:col-span-3">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Documents</h3>
          {!data ? (
            <Spinner />
          ) : data.documents.length === 0 ? (
            <Empty>No documents yet. Click "Index built-in runbooks" to add 7 troubleshooting runbooks.</Empty>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="text-left text-xs uppercase text-slate-500">
                  <tr>
                    <th className="pb-2">Name</th>
                    <th className="pb-2">Status</th>
                    <th className="pb-2">Chunks</th>
                    <th className="pb-2">Store</th>
                    <th className="pb-2"></th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-800">
                  {data.documents.map((d) => (
                    <tr key={d._id}>
                      <td className="py-2 pr-2">
                        <div className="text-slate-200">{d.name}</div>
                        <div className="text-xs text-slate-500">{d.builtIn ? "built-in" : formatDate(d.createdAt)} · {Math.round(d.size / 1024)} KB</div>
                        {d.error && <div className="text-xs text-yellow-300">{d.error}</div>}
                      </td>
                      <td><span className={`rounded px-2 py-0.5 text-xs ${STATUS[d.status]}`}>{d.status.replace("_", " ")}</span></td>
                      <td className="text-slate-300">{d.chunkCount}</td>
                      <td className="text-xs text-slate-400">{d.vectorStore || "-"}</td>
                      <td className="text-right">
                        {d.canDelete && (
                          <button className="text-xs text-red-400 hover:text-red-300" disabled={!!busy} onClick={() => run("del", () => api.deleteDocument(d._id))}>
                            Delete
                          </button>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>

        <div className="card lg:col-span-2">
          <h3 className="mb-3 text-sm font-semibold uppercase tracking-wide text-slate-400">Test retrieval</h3>
          <form onSubmit={doSearch} className="flex gap-2">
            <input className="input" value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search the knowledge base" />
            <button className="btn-primary" disabled={!!busy || query.length < 2}>{busy === "search" ? <Spinner /> : "Search"}</button>
          </form>
          {search && (
            <div className="mt-4 space-y-2">
              <p className="text-xs text-slate-500">Method: {search.method}{search.warning ? ` (${search.warning})` : ""}</p>
              {search.results.length === 0 && <Empty>No matches.</Empty>}
              {search.results.map((r, i) => (
                <div key={i} className="rounded-lg bg-navy-900 p-3">
                  <div className="flex justify-between text-xs">
                    <span className="font-medium text-blue-300">{r.docName} #{r.chunkIndex}</span>
                    <span className="text-slate-500">score {r.score}</span>
                  </div>
                  <p className="mt-1 line-clamp-5 whitespace-pre-line text-xs text-slate-400">{r.content}</p>
                </div>
              ))}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
