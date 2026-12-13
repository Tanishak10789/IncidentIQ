// Points-based severity rules. Each rule adds points and records a human-readable reason.
// The AI may later suggest moving severity by at most ONE level, with a justification.

export const SEVERITY_LEVELS = ["LOW", "MEDIUM", "HIGH", "CRITICAL"];

const CATEGORY_POINTS = {
  Database: 2,
  "Memory/Resource": 2,
  Configuration: 2,
  Network: 1,
  Authentication: 1,
  "Application Code": 1,
  Performance: 1,
  "External Dependency": 1,
};

const OUTAGE_RE = /crash(?:ed)?|exited with code|process exited|shutting down|OOMKilled|segmentation fault|panic:|service (?:is )?down|cannot start|failed to start/i;
const AVAILABILITY_RE = /connection failed|unable to connect|could not connect|connection refused|ECONNREFUSED|unavailable|server selection|no healthy upstream|all retries failed|upstream request failed|bad gateway|gateway timeout/i;
const DATA_RE = /data loss|corrupt(?:ed|ion)?|lost writes|rollback failed/i;
const SECURITY_RE = /brute.?force|sql injection|suspicious|breach|leak(?:ed)? (?:token|key|secret)/i;

export function calculateSeverity({ analysis, category }) {
  const reasons = [];
  let score = 0;
  const add = (pts, reason) => {
    score += pts;
    reasons.push(`+${pts} ${reason}`);
  };
  const text = analysis.errorLines.map((l) => l.text).join("\n");

  if (analysis.levelCounts.FATAL > 0) add(3, `${analysis.levelCounts.FATAL} FATAL/CRITICAL log line(s)`);

  if (analysis.errorCount >= 50) add(3, `${analysis.errorCount} error lines (>= 50)`);
  else if (analysis.errorCount >= 10) add(2, `${analysis.errorCount} error lines (>= 10)`);
  else if (analysis.errorCount >= 1) add(1, `${analysis.errorCount} error line(s)`);

  if (analysis.serverErrorCount > 0) add(1, `${analysis.serverErrorCount} HTTP 5xx response(s)`);
  if (analysis.requestCount >= 2 && analysis.serverErrorRatio >= 0.3)
    add(2, `${Math.round(analysis.serverErrorRatio * 100)}% of requests returned 5xx`);

  const clientErrors = Object.entries(analysis.statusCodes || {})
    .filter(([c]) => Number(c) >= 400 && Number(c) < 500)
    .reduce((s, [, n]) => s + n, 0);
  if (clientErrors >= 3 && analysis.requestCount && clientErrors / analysis.requestCount >= 0.5)
    add(1, `${clientErrors} HTTP 4xx responses (widespread client/auth failures)`);

  if (CATEGORY_POINTS[category]) add(CATEGORY_POINTS[category], `${category} incidents affect core functionality`);

  if (OUTAGE_RE.test(text)) add(3, "process crash / service outage indicators");
  else if (AVAILABILITY_RE.test(text)) add(2, "dependency unavailable / connection failure indicators");

  if (DATA_RE.test(text)) add(3, "possible data loss or corruption");
  if (SECURITY_RE.test(text)) add(2, "possible security event");

  let level = "LOW";
  if (score >= 9) level = "CRITICAL";
  else if (score >= 6) level = "HIGH";
  else if (score >= 3) level = "MEDIUM";
  if (analysis.errorCount === 0) level = "LOW";

  return {
    level,
    score,
    reasons,
    thresholds: "LOW < 3 <= MEDIUM < 6 <= HIGH < 9 <= CRITICAL",
    method: "rules",
  };
}

// Combine rule severity with an AI suggestion (max one level of difference).
export function reconcileSeverity(ruleLevel, aiLevel, aiReason) {
  const r = SEVERITY_LEVELS.indexOf(ruleLevel);
  const a = SEVERITY_LEVELS.indexOf(String(aiLevel || "").toUpperCase());
  if (a === -1 || a === r) return { final: ruleLevel, adjusted: false, note: "AI agreed with rule-based severity" };
  if (Math.abs(a - r) === 1)
    return { final: SEVERITY_LEVELS[a], adjusted: true, note: `AI adjusted ${ruleLevel} -> ${SEVERITY_LEVELS[a]}: ${aiReason || "no reason given"}` };
  return { final: ruleLevel, adjusted: false, note: `AI suggested ${SEVERITY_LEVELS[a]} (more than one level away) - kept rule-based ${ruleLevel}` };
}
