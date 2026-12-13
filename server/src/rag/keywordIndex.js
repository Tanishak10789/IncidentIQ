// BM25 keyword search over stored chunks. Used when Qdrant/Gemini are not configured,
// and as a safety net if the vector search call fails (e.g. rate limit).

const STOP = new Set("the a an and or of to in on for is are was were be by with at from this that it as not no if then".split(" "));
const tokenize = (s) =>
  String(s)
    .toLowerCase()
    .split(/[^a-z0-9_]+/)
    .filter((t) => t.length > 1 && !STOP.has(t));

export function bm25Search(chunks, query, k = 4) {
  const q = [...new Set(tokenize(query))];
  if (!q.length || !chunks.length) return [];
  const docs = chunks.map((c) => ({ c, toks: tokenize(c.text) }));
  const avgLen = docs.reduce((s, d) => s + d.toks.length, 0) / docs.length || 1;
  const df = {};
  for (const term of q) df[term] = docs.filter((d) => d.toks.includes(term)).length;
  const N = docs.length;
  const k1 = 1.4;
  const b = 0.75;

  const scored = docs.map(({ c, toks }) => {
    const tf = {};
    for (const t of toks) tf[t] = (tf[t] || 0) + 1;
    let score = 0;
    for (const term of q) {
      if (!tf[term]) continue;
      const idf = Math.log(1 + (N - df[term] + 0.5) / (df[term] + 0.5));
      score += (idf * tf[term] * (k1 + 1)) / (tf[term] + k1 * (1 - b + (b * toks.length) / avgLen));
    }
    return { chunk: c, score };
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k);
}
