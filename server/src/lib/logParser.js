// Pure, deterministic log analysis helpers. No LLM involved.
// These produce the "confirmed evidence" that the AI later reasons about.

const LEVEL_RE = /\b(FATAL|CRITICAL|CRIT|EMERG|ALERT|ERROR|ERR|SEVERE|WARN|WARNING|INFO|DEBUG|TRACE)\b/i;
const TIMESTAMP_RE =
  /(\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:[.,]\d+)?(?:Z|[+-]\d{2}:?\d{2})?)|(\d{2}\/[A-Za-z]{3}\/\d{4}:\d{2}:\d{2}:\d{2})/;
const ERROR_TYPE_RE = /\b([A-Z][A-Za-z0-9]*(?:Error|Exception|Fault|Failure))\b/g;
const ERRNO_RE = /\b(ECONNREFUSED|ECONNRESET|ETIMEDOUT|ENOTFOUND|EADDRINUSE|ENOSPC|EMFILE|ENOENT|EACCES|EPIPE|EHOSTUNREACH)\b/g;
const SPECIAL_RE =
  /\b(OOMKilled|out of memory|heap out of memory|segmentation fault|deadlock|timed? ?out|connection refused|unhandled(?: promise)? rejection|stack overflow|too many connections|rate limit(?:ed)?|certificate (?:has )?expired|permission denied)\b/gi;
const HTTP_METHOD_RE = /\b(GET|POST|PUT|PATCH|DELETE|HEAD|OPTIONS)\s+(\/[^\s"?]*)/;
const STATUS_RE =
  /(?:\b(?:status|code|returned|responded with|response)[=: ]+\s*|"\s|HTTP\/\d(?:\.\d)?"?\s)([1-5]\d{2})\b|\b([45]\d{2})\s+(?:Internal Server Error|Bad Gateway|Service Unavailable|Gateway Timeout|Unauthorized|Forbidden|Not Found|Too Many Requests|Bad Request)/i;
const ERROR_HINT_RE =
  /(error|exception|fail(?:ed|ure)?|fatal|panic|refused|timed? ?out|unavailable|crash|killed|denied|traceback|cannot|unable to)/i;

export const LEVEL_RANK = { TRACE: 0, DEBUG: 0, INFO: 1, WARN: 2, ERROR: 3, FATAL: 4 };

function normalizeLevel(raw) {
  const l = raw.toUpperCase();
  if (["FATAL", "CRITICAL", "CRIT", "EMERG", "ALERT"].includes(l)) return "FATAL";
  if (["ERROR", "ERR", "SEVERE"].includes(l)) return "ERROR";
  if (["WARN", "WARNING"].includes(l)) return "WARN";
  if (l === "TRACE") return "DEBUG";
  return l;
}

export function parseLine(text, lineNo) {
  const levelMatch = text.match(LEVEL_RE);
  let level = levelMatch ? normalizeLevel(levelMatch[1]) : null;

  const statusMatch = text.match(STATUS_RE);
  const status = statusMatch ? Number(statusMatch[1] || statusMatch[2]) : null;

  const errorTypes = new Set();
  for (const m of text.matchAll(ERROR_TYPE_RE)) errorTypes.add(m[1]);
  for (const m of text.matchAll(ERRNO_RE)) errorTypes.add(m[1]);
  for (const m of text.matchAll(SPECIAL_RE)) errorTypes.add(m[1].toLowerCase());

  // Lines without an explicit level are treated as errors when they contain
  // a 5xx code, a known error type, or a strong error keyword.
  if (!level) {
    if ((status && status >= 500) || errorTypes.size || ERROR_HINT_RE.test(text)) level = "ERROR";
    else if (status && status >= 400) level = "WARN";
    else level = "INFO";
  }
  // Escalate INFO lines that clearly report a server error
  if (level === "INFO" && status && status >= 500) level = "ERROR";

  const methodMatch = text.match(HTTP_METHOD_RE);
  const tsMatch = text.match(TIMESTAMP_RE);

  return {
    lineNo,
    text: text.trim(),
    level,
    timestamp: tsMatch ? tsMatch[0] : null,
    status,
    endpoint: methodMatch ? `${methodMatch[1]} ${methodMatch[2]}` : null,
    errorTypes: [...errorTypes],
  };
}

const inc = (obj, key) => {
  if (key) obj[key] = (obj[key] || 0) + 1;
};

export function analyzeLogs(rawText, { maxErrorLines = 200 } = {}) {
  const lines = String(rawText || "")
    .split(/\r?\n/)
    .map((t, i) => ({ t, i: i + 1 }))
    .filter(({ t }) => t.trim().length > 0);

  const levelCounts = { FATAL: 0, ERROR: 0, WARN: 0, INFO: 0, DEBUG: 0 };
  const statusCodes = {};
  const endpoints = {};
  const errorTypes = {};
  const errorLines = [];
  const timestamps = [];
  let requestCount = 0;

  for (const { t, i } of lines) {
    const p = parseLine(t, i);
    levelCounts[p.level] = (levelCounts[p.level] || 0) + 1;
    if (p.status) {
      inc(statusCodes, String(p.status));
      requestCount++;
    }
    if (p.timestamp) timestamps.push(p.timestamp);
    if (p.level === "ERROR" || p.level === "FATAL") {
      inc(endpoints, p.endpoint);
      p.errorTypes.forEach((e) => inc(errorTypes, e));
      if (errorLines.length < maxErrorLines) errorLines.push(p);
    }
  }

  const sortDesc = (obj) =>
    Object.entries(obj)
      .sort((a, b) => b[1] - a[1])
      .map(([name, count]) => ({ name, count }));

  const serverErrors = Object.entries(statusCodes)
    .filter(([c]) => Number(c) >= 500)
    .reduce((s, [, n]) => s + n, 0);

  return {
    totalLines: lines.length,
    levelCounts,
    errorCount: levelCounts.ERROR + levelCounts.FATAL,
    warningCount: levelCounts.WARN,
    statusCodes,
    requestCount,
    serverErrorCount: serverErrors,
    serverErrorRatio: requestCount ? +(serverErrors / requestCount).toFixed(3) : 0,
    topEndpoints: sortDesc(endpoints).slice(0, 10),
    topErrorTypes: sortDesc(errorTypes).slice(0, 15),
    timeRange: timestamps.length ? { first: timestamps[0], last: timestamps[timestamps.length - 1] } : null,
    errorLines,
  };
}

// Turns a concrete log line into a stable "signature" so similar errors group together.
export function signatureOf(text) {
  return text
    .replace(/^\s*\[?\d{4}-\d{2}-\d{2}[T ][\d:.,]+(?:Z|[+-]\d{2}:?\d{2})?\]?\s*/, "")
    .replace(/\b[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\b/gi, "<uuid>")
    .replace(/\b\d{1,3}(?:\.\d{1,3}){3}(?::\d+)?\b/g, "<ip>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<hex>")
    .replace(/\b[0-9a-f]{24}\b/gi, "<id>")
    .replace(/(["'])(?:(?=(\\?))\2.)*?\1/g, "<str>")
    .replace(/\/\d+(?=\/|\b)/g, "/<n>")
    .replace(/\b\d+(?:\.\d+)?(ms|s|mb|kb|gb)?\b/gi, (_, unit) => `<n>${unit || ""}`)
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
}

export function groupErrors(errorLines) {
  const groups = new Map();
  for (const line of errorLines) {
    const sig = signatureOf(line.text);
    const g = groups.get(sig) || {
      signature: sig,
      count: 0,
      level: line.level,
      sample: line.text,
      firstLine: line.lineNo,
      lastLine: line.lineNo,
      errorTypes: new Set(),
      endpoints: new Set(),
    };
    g.count++;
    g.lastLine = line.lineNo;
    if (line.level === "FATAL") g.level = "FATAL";
    line.errorTypes.forEach((e) => g.errorTypes.add(e));
    if (line.endpoint) g.endpoints.add(line.endpoint);
    groups.set(sig, g);
  }
  return [...groups.values()]
    .map((g) => ({ ...g, errorTypes: [...g.errorTypes], endpoints: [...g.endpoints] }))
    .sort((a, b) => b.count - a.count);
}

// Evidence grounding: is a claimed evidence string actually present in the logs?
const norm = (s) => String(s).toLowerCase().replace(/\s+/g, " ").trim();
const tokens = (s) => norm(s).split(/[^a-z0-9_]+/).filter((t) => t.length > 2);

export function verifyEvidence(claim, rawLogs) {
  const n = norm(claim).replace(/^["'`]|["'`]$/g, "");
  if (!n) return { verified: false, lineNo: null };
  const lines = String(rawLogs).split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    if (norm(lines[i]).includes(n)) return { verified: true, match: "exact", lineNo: i + 1 };
  }
  // Fuzzy: most of the claim's words appear in a single log line
  const claimTokens = tokens(claim);
  if (claimTokens.length === 0) return { verified: false, lineNo: null };
  let best = { score: 0, lineNo: null };
  for (let i = 0; i < lines.length; i++) {
    const lt = new Set(tokens(lines[i]));
    const hit = claimTokens.filter((t) => lt.has(t)).length / claimTokens.length;
    if (hit > best.score) best = { score: hit, lineNo: i + 1 };
  }
  if (best.score >= 0.75) return { verified: true, match: "partial", lineNo: best.lineNo };
  return { verified: false, lineNo: null };
}
