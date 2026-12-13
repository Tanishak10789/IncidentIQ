// Rule-based incident classification. Transparent and explainable:
// every category has keyword patterns, and the result lists which patterns matched.

export const CATEGORY_RULES = [
  {
    category: "Database",
    patterns: [
      /mongo\w*/i, /postgres\w*|psql|pg_/i, /mysql|mariadb/i, /\bsql\w*/i, /sequelize|prisma|typeorm|mongoose/i,
      /database|\bdb\b/i, /deadlock/i, /connection pool|pool exhausted|too many connections/i,
      /:27017|:5432|:3306/, /redis/i, /query failed|duplicate key/i,
    ],
  },
  {
    category: "Network",
    patterns: [
      /ETIMEDOUT|ECONNRESET|ENOTFOUND|EHOSTUNREACH|EPIPE/, /socket hang up/i, /\bdns\b/i,
      /502|bad gateway/i, /upstream/i, /network/i, /getaddrinfo/i,
    ],
  },
  {
    category: "Authentication",
    patterns: [
      /\b401\b|unauthorized/i, /\b403\b|forbidden/i, /jwt|token (?:expired|invalid)|TokenExpiredError|JsonWebTokenError/i,
      /invalid credentials|login failed|authentication failed/i, /csrf/i, /permission denied|EACCES/i, /oauth/i,
    ],
  },
  {
    category: "Memory/Resource",
    patterns: [
      /heap out of memory|out of memory|OOMKilled|\bOOM\b/i, /JavaScript heap/i, /ENOSPC|no space left|disk full/i,
      /EMFILE|too many open files/i, /cpu (?:usage|throttl)/i, /memory usage|RangeError: Maximum call stack/i,
    ],
  },
  {
    category: "Application Code",
    patterns: [
      /TypeError|ReferenceError|SyntaxError|RangeError/, /cannot read propert(?:y|ies) of (?:undefined|null)/i,
      /is not a function|is not defined/i, /NullPointerException|IndexOutOfBounds|KeyError|AttributeError/,
      /unhandled(?: promise)? rejection|uncaught exception/i, /stack ?trace|at \w+ \(/i,
    ],
  },
  {
    category: "Performance",
    patterns: [
      /slow (?:query|request|response)/i, /latency/i, /response time|took \d{4,}\s?ms/i, /\b504\b|gateway timeout/i,
      /request timeout|timeout exceeded|exceeded \d+\s?ms/i, /event loop (?:lag|blocked)/i,
    ],
  },
  {
    category: "Configuration",
    patterns: [
      /missing (?:env|environment|config)|is required but|not set/i, /EADDRINUSE|address already in use/i,
      /Cannot find module|MODULE_NOT_FOUND|ENOENT/i, /invalid config|misconfigur/i, /certificate (?:has )?expired|self.signed/i,
    ],
  },
  {
    category: "External Dependency",
    patterns: [
      /\b429\b|too many requests|rate limit/i, /third.party|external (?:api|service)/i, /stripe|paypal|twilio|sendgrid|s3|openai|groq/i,
      /fetch failed|request to .* failed/i, /\b503\b|service unavailable/i,
    ],
  },
];

export function classifyIncident(analysis, groups = []) {
  const corpus = [
    ...analysis.errorLines.map((l) => l.text),
    ...groups.slice(0, 10).map((g) => g.signature),
  ];
  const scores = CATEGORY_RULES.map(({ category, patterns }) => {
    const matched = new Set();
    let score = 0;
    for (const line of corpus) {
      for (const p of patterns) {
        if (p.test(line)) {
          score++;
          matched.add(p.source.slice(0, 40));
        }
      }
    }
    return { category, score, matched: [...matched] };
  }).sort((a, b) => b.score - a.score);

  const total = scores.reduce((s, c) => s + c.score, 0);
  const top = scores[0];
  if (!top || top.score === 0) {
    return {
      category: analysis.errorCount ? "Unknown" : "No Incident",
      confidence: 0,
      method: "rules",
      secondary: [],
      matchedPatterns: [],
      scores: scores.map(({ category, score }) => ({ category, score })),
    };
  }
  return {
    category: top.category,
    confidence: +(top.score / total).toFixed(2),
    method: "rules",
    secondary: scores.slice(1, 3).filter((s) => s.score > 0).map((s) => s.category),
    matchedPatterns: top.matched,
    scores: scores.map(({ category, score }) => ({ category, score })),
  };
}
