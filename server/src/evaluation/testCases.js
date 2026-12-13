// Small development evaluation set (10 hand-written cases). NOT a production benchmark.
// Each case lists the expected category, expected severity, the runbook that should be
// retrieved, and one fabricated claim that the grounding checker must reject.

export const TEST_CASES = [
  {
    id: "TC01",
    name: "MongoDB connection timeout",
    logs: `2026-03-01T10:00:01Z ERROR MongoServerSelectionError: connection timed out
2026-03-01T10:00:01Z INFO POST /api/users returned 500
2026-03-01T10:00:02Z ERROR Database connection failed
2026-03-01T10:00:05Z ERROR MongoServerSelectionError: connection timed out
2026-03-01T10:00:05Z INFO GET /api/orders returned 500`,
    expectedCategory: "Database",
    expectedSeverity: "HIGH",
    expectedDoc: "runbook-mongodb-connectivity.txt",
    fabricatedClaim: "Redis cluster failover completed on node-7",
  },
  {
    id: "TC02",
    name: "Node.js heap out of memory crash",
    logs: `2026-03-02T08:10:00Z WARN memory usage at 92% of limit
2026-03-02T08:12:00Z FATAL ERROR: Reached heap limit Allocation failed - JavaScript heap out of memory
2026-03-02T08:12:01Z ERROR worker process exited with code 134
2026-03-02T08:12:05Z ERROR container restarted reason=OOMKilled
2026-03-02T08:12:09Z INFO GET /api/reports returned 502`,
    expectedCategory: "Memory/Resource",
    expectedSeverity: "CRITICAL",
    expectedDoc: "runbook-node-memory.txt",
    fabricatedClaim: "TLS handshake failed for payments.example.com",
  },
  {
    id: "TC03",
    name: "JWT token expiry spike",
    logs: `2026-03-03T09:00:00Z WARN GET /api/profile returned 401 TokenExpiredError: jwt expired
2026-03-03T09:00:01Z WARN GET /api/profile returned 401 TokenExpiredError: jwt expired
2026-03-03T09:00:02Z ERROR JsonWebTokenError: invalid signature on POST /api/cart
2026-03-03T09:00:03Z WARN GET /api/orders returned 401 unauthorized
2026-03-03T09:00:04Z ERROR authentication failed for user id=4411`,
    expectedCategory: "Authentication",
    expectedSeverity: "MEDIUM",
    expectedDoc: "runbook-auth-jwt.txt",
    fabricatedClaim: "Disk usage reached 100% on /var/lib/mongo",
  },
  {
    id: "TC04",
    name: "Upstream gateway timeouts",
    logs: `2026-03-04T12:00:00Z ERROR upstream request failed: ETIMEDOUT 10.0.3.7:8080
2026-03-04T12:00:00Z INFO GET /api/search returned 504 Gateway Timeout
2026-03-04T12:00:03Z ERROR socket hang up ECONNRESET
2026-03-04T12:00:04Z INFO GET /api/search returned 502 Bad Gateway
2026-03-04T12:00:06Z ERROR upstream request failed: ETIMEDOUT 10.0.3.7:8080`,
    expectedCategory: "Network",
    expectedSeverity: "HIGH",
    expectedDoc: "runbook-network-gateway.txt",
    fabricatedClaim: "JsonWebTokenError: invalid signature for admin",
  },
  {
    id: "TC05",
    name: "Third-party rate limiting",
    logs: `2026-03-05T14:00:00Z ERROR Stripe API request failed: 429 Too Many Requests
2026-03-05T14:00:01Z ERROR Stripe API request failed: 429 Too Many Requests
2026-03-05T14:00:01Z WARN retrying payment intent creation attempt=3
2026-03-05T14:00:02Z ERROR rate limit exceeded for external api key
2026-03-05T14:00:03Z INFO POST /api/checkout returned 503`,
    expectedCategory: "External Dependency",
    expectedSeverity: "MEDIUM",
    expectedDoc: "runbook-rate-limits.txt",
    fabricatedClaim: "MongoServerSelectionError on replica set rs0",
  },
  {
    id: "TC06",
    name: "TypeError after deployment",
    logs: `2026-03-06T16:00:00Z INFO deployment v2.4.1 completed
2026-03-06T16:01:10Z ERROR TypeError: Cannot read properties of undefined (reading 'id')
2026-03-06T16:01:10Z ERROR     at getOrder (/app/src/controllers/order.js:42:18)
2026-03-06T16:01:10Z INFO GET /api/orders/123 returned 500
2026-03-06T16:01:15Z ERROR TypeError: Cannot read properties of undefined (reading 'id')
2026-03-06T16:01:15Z INFO GET /api/orders/456 returned 500`,
    expectedCategory: "Application Code",
    expectedSeverity: "HIGH",
    expectedDoc: "runbook-application-errors.txt",
    fabricatedClaim: "OOMKilled container api-7d9f restarted",
  },
  {
    id: "TC07",
    name: "Port already in use on startup",
    logs: `2026-03-07T07:00:00Z INFO starting server
2026-03-07T07:00:01Z ERROR Error: listen EADDRINUSE: address already in use :::5000
2026-03-07T07:00:01Z ERROR failed to start http server
2026-03-07T07:00:01Z INFO process exiting`,
    expectedCategory: "Configuration",
    expectedSeverity: "HIGH",
    expectedDoc: "runbook-config-deployment.txt",
    fabricatedClaim: "Stripe returned 429 for checkout",
  },
  {
    id: "TC08",
    name: "Postgres deadlocks",
    logs: `2026-03-08T11:00:00Z ERROR SequelizeDatabaseError: deadlock detected
2026-03-08T11:00:00Z INFO PUT /api/inventory returned 500
2026-03-08T11:00:04Z ERROR SequelizeDatabaseError: deadlock detected
2026-03-08T11:00:05Z WARN slow query took 8450ms on table inventory`,
    expectedCategory: "Database",
    expectedSeverity: "MEDIUM",
    expectedDoc: "runbook-mongodb-connectivity.txt",
    fabricatedClaim: "certificate has expired for api.partner.io",
  },
  {
    id: "TC09",
    name: "Missing environment variable",
    logs: `2026-03-09T06:00:00Z INFO booting service
2026-03-09T06:00:00Z ERROR Missing required environment variable JWT_SECRET (is required but not set)
2026-03-09T06:00:00Z ERROR Error: Cannot find module 'dotenv'
2026-03-09T06:00:01Z FATAL service failed to start`,
    expectedCategory: "Configuration",
    expectedSeverity: "CRITICAL", // service cannot start = full outage
    expectedDoc: "runbook-config-deployment.txt",
    fabricatedClaim: "deadlock detected on orders table",
  },
  {
    id: "TC10",
    name: "Healthy logs (no incident)",
    logs: `2026-03-10T10:00:00Z INFO GET /api/health returned 200
2026-03-10T10:00:05Z INFO GET /api/users returned 200
2026-03-10T10:00:09Z DEBUG cache hit ratio 0.93
2026-03-10T10:00:12Z INFO POST /api/login returned 200`,
    expectedCategory: "No Incident",
    expectedSeverity: "LOW",
    expectedDoc: null,
    fabricatedClaim: "ERROR database unreachable",
  },
];
