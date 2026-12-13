// Knowledge used by the MCP get_error_details tool: well-known error signatures,
// what they usually mean, and what to check. Matching is by regex on the signature.

export const ERROR_CATALOG = [
  {
    id: "mongo-server-selection",
    match: /MongoServerSelectionError|MongoNetworkError|server selection timed out|:27017/i,
    title: "MongoDB server selection / connection failure",
    meaning: "The MongoDB driver could not find a reachable server that matches the connection's read preference within the timeout.",
    commonCauses: [
      "MongoDB server or Atlas cluster is down or paused",
      "IP address not whitelisted in Atlas Network Access",
      "Wrong connection string, credentials or replica set name",
      "DNS/SRV resolution failure or blocked outbound port 27017",
    ],
    checks: ["Ping the cluster from the app host", "Verify MONGODB_URI", "Check Atlas Network Access list", "Inspect driver serverSelectionTimeoutMS"],
  },
  {
    id: "econnrefused",
    match: /ECONNREFUSED|connection refused/i,
    title: "Connection refused",
    meaning: "The target host was reachable but nothing was listening on the port, or a firewall actively rejected the connection.",
    commonCauses: ["Dependent service not started or crashed", "Wrong host/port in configuration", "Container networking uses localhost instead of service name"],
    checks: ["Confirm the dependency process is running", "Check host/port configuration", "Test with curl/telnet from the same host"],
  },
  {
    id: "etimedout",
    match: /ETIMEDOUT|timed? ?out|timeout/i,
    title: "Operation timed out",
    meaning: "A network call or operation did not complete within the allowed time.",
    commonCauses: ["Slow or overloaded downstream service", "Network partition or packet loss", "Timeout configured too low", "Long-running queries without indexes"],
    checks: ["Measure downstream latency", "Check for missing database indexes", "Review timeout/retry configuration"],
  },
  {
    id: "heap-oom",
    match: /heap out of memory|out of memory|OOMKilled|JavaScript heap/i,
    title: "Out of memory",
    meaning: "The process exceeded its memory limit and was terminated by the runtime or container orchestrator.",
    commonCauses: ["Memory leak (growing caches, listeners, closures)", "Loading very large payloads into memory", "Container memory limit too low"],
    checks: ["Capture heap snapshots", "Check container memory limits", "Stream large files instead of buffering", "Use --max-old-space-size carefully"],
  },
  {
    id: "type-error-undefined",
    match: /TypeError|Cannot read propert(?:y|ies) of (?:undefined|null)|is not a function/i,
    title: "JavaScript TypeError",
    meaning: "Code accessed a property or called a function on a value that was undefined/null or of the wrong type.",
    commonCauses: ["Missing null checks", "API response shape changed", "Race condition before data is loaded", "Recent deployment introduced regression"],
    checks: ["Find the stack trace frame", "Compare with the last deployment diff", "Add validation for external data"],
  },
  {
    id: "jwt",
    match: /TokenExpiredError|JsonWebTokenError|jwt|401|unauthorized/i,
    title: "Authentication / token failure",
    meaning: "Requests are being rejected because credentials or tokens are missing, invalid or expired.",
    commonCauses: ["Expired access tokens without refresh", "JWT secret rotated or mismatched between services", "Clock skew", "Client sending wrong header"],
    checks: ["Verify JWT_SECRET consistency", "Check token expiry settings", "Check server clock (NTP)"],
  },
  {
    id: "rate-limit",
    match: /429|too many requests|rate limit/i,
    title: "Rate limit exceeded",
    meaning: "An upstream API or gateway is throttling requests.",
    commonCauses: ["Traffic spike", "Retry storm without backoff", "Plan quota exhausted"],
    checks: ["Add exponential backoff", "Cache responses", "Check provider quota dashboard"],
  },
  {
    id: "eaddrinuse",
    match: /EADDRINUSE|address already in use/i,
    title: "Port already in use",
    meaning: "The server could not bind to its port because another process holds it.",
    commonCauses: ["Previous instance still running", "Two services configured with same port"],
    checks: ["Find the process using the port", "Change PORT", "Ensure graceful shutdown"],
  },
  {
    id: "enospc",
    match: /ENOSPC|no space left|disk full/i,
    title: "Disk full",
    meaning: "The filesystem has no free space; writes fail.",
    commonCauses: ["Log files not rotated", "Temp uploads not cleaned up", "Docker images/volumes accumulating"],
    checks: ["Check df -h", "Rotate/compress logs", "Clean temp directories"],
  },
  {
    id: "bad-gateway",
    match: /502|503|504|bad gateway|service unavailable|gateway timeout|upstream/i,
    title: "Gateway / upstream failure",
    meaning: "A proxy or load balancer could not get a valid response from the upstream application.",
    commonCauses: ["Upstream app crashed or restarting", "Health checks failing", "Upstream too slow (504)"],
    checks: ["Check upstream instance health", "Review proxy timeout settings", "Check recent restarts"],
  },
  {
    id: "deadlock",
    match: /deadlock|lock wait timeout/i,
    title: "Database deadlock / lock contention",
    meaning: "Concurrent transactions are blocking each other.",
    commonCauses: ["Inconsistent lock ordering", "Long transactions", "Missing indexes causing wide locks"],
    checks: ["Inspect database lock views", "Shorten transactions", "Add indexes on filtered columns"],
  },
];

export function lookupError(signature) {
  const hits = ERROR_CATALOG.filter((e) => e.match.test(signature));
  return hits.map(({ match, ...rest }) => rest);
}
