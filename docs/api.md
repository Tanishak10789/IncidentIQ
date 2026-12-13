# IncidentIQ API Reference

Base URL: `http://localhost:5000/api` (local) or `https://<render-service>.onrender.com/api` (production).

All endpoints except `GET /health` require the header `X-Client-Id: <8-64 chars [a-zA-Z0-9-]>`. The frontend generates a UUID per browser. Errors return `{ "error": "message" }` with an appropriate status (400 validation, 403, 404, 409 conflict, 429 rate limit, 500).

## Health

### `GET /health`
```json
{
  "status": "ok",
  "uptimeSeconds": 120,
  "services": {
    "database": { "status": "ok", "mode": "mongodb" },
    "qdrant": { "status": "ok", "collection": "incidentiq_knowledge" },
    "mcp": { "status": "connected", "transport": "stdio (managed child process)", "tools": ["get_error_details", "analyze_incident_metrics"] },
    "llm": { "model": "groq:openai/gpt-oss-20b" }
  },
  "config": { "persistence": "mongodb", "llm": "groq:openai/gpt-oss-20b", "rag": "qdrant:incidentiq_knowledge + gemini embeddings" }
}
```
Returns 503 with `"status": "degraded"` when the database is unreachable.

## Investigations

### `POST /investigations` (rate limited)
Either `multipart/form-data` with `logFile` (.log/.txt, ≤ 2 MB) and optional `question`, or JSON:
```json
{ "logs": "2026-01-01T10:00:01Z ERROR MongoServerSelectionError: connection timed out", "question": "Why?" }
```
Response `202`: `{ "id": "<uuid>", "status": "running" }`. The workflow runs in the background; poll `GET /investigations/:id`.

### `GET /investigations?search=&severity=&status=&page=1&limit=20`
`severity` ∈ LOW|MEDIUM|HIGH|CRITICAL. `status` ∈ running|awaiting_approval|resuming|completed|resolved|rejected|no_incident|failed.
Response: `{ "items": [...], "total": 12, "page": 1, "limit": 20 }` (heavy fields omitted).

### `GET /investigations/:id`
Full record:
```json
{
  "_id": "…", "status": "awaiting_approval", "title": "MongoDB server selection / connection failure",
  "severity": "CRITICAL", "category": "Database", "aiMode": "llm (groq:openai/gpt-oss-20b)",
  "steps": [{ "key": "log_analysis", "label": "Log analysis", "status": "completed", "startedAt": "…", "finishedAt": "…", "detail": "20 lines, 13 errors, 7 error groups" }, "…"],
  "logStats": { "totalLines": 20, "errorCount": 13, "statusCodes": { "500": 5, "200": 4 }, "…": "…" },
  "groups": [{ "signature": "…", "count": 4, "sample": "…" }],
  "classification": { "category": "Database", "confidence": 0.62, "matchedPatterns": ["…"] },
  "severityDetails": { "level": "CRITICAL", "score": 9, "reasons": ["+2 13 error lines (>= 10)", "…"], "reconciliation": "AI agreed with rule-based severity" },
  "retrieval": { "method": "qdrant-vector", "query": "…", "results": [{ "docName": "runbook-mongodb-connectivity.txt", "score": 0.81, "content": "…" }] },
  "toolCalls": [{ "name": "get_error_details", "source": "mcp", "ok": true, "durationMs": 9, "args": { "error_signature": "MongoServerSelectionError" } }],
  "investigation": {
    "summary": "…",
    "rootCauses": [{ "hypothesis": "…", "confidence": 0.6, "reasoning": "…" }],
    "evidence": [{ "text": "MongoServerSelectionError: connection timed out", "verified": true, "match": "exact", "lineNo": 4 }],
    "recommendations": ["…"], "metrics": { "errorRate": 0.65, "…": "…" }, "groundingRate": 1
  },
  "approval": { "action": "save_incident_report", "description": "…", "reason": "…", "decision": null },
  "report": null
}
```

### `POST /investigations/:id/approval`
```json
{ "decision": "approved", "comment": "Looks right", "reviewer": "alice" }
```
Resumes the LangGraph thread with `Command({ resume })`. Returns the updated incident (`completed` with `report`, or `rejected`). Returns **409** if the incident isn't awaiting approval, which also blocks duplicate approvals.

### `PATCH /investigations/:id/resolve`
Completed → resolved. 409 otherwise.

### `DELETE /investigations/:id`
Deletes your own record (`404` for other clients' records, `409` while running).

## Dashboard / demo

- `GET /dashboard/stats` → `{ totals: { investigations, critical, high, resolved, awaitingApproval, demoRecords }, bySeverity, byCategory, recent, activity }`
- `POST /demo/seed` → creates 9 records flagged `isDemo: true` (deterministic pipeline over sample logs).
- `DELETE /demo` → removes your demo records.

## Knowledge base

- `GET /knowledge/documents` → `{ mode: "qdrant-vector" | "keyword-bm25", documents: [{ _id, name, status, chunkCount, vectorStore, error, canDelete }] }`
- `POST /knowledge/upload` (rate limited) — multipart `file` (.pdf/.txt/.md ≤ 10 MB) → `201` document (`status`: indexed | keyword_only | failed).
- `POST /knowledge/seed` — indexes the 7 runbooks in `server/knowledge-seed/` (idempotent).
- `POST /knowledge/search` — `{ "query": "mongodb timeout", "k": 4 }` → `{ method, results: [{ docName, chunkIndex, score, content, method }] }`
- `DELETE /knowledge/documents/:id` — uploader only.

## MCP

- `GET /mcp/tools` → `{ status, tools: [{ name, description, inputSchema }] }` (live `listTools()`).
- `POST /mcp/call` → `{ "name": "analyze_incident_metrics", "arguments": { "focus": "timeout" }, "logText": "…raw logs…" }` → `{ name, durationMs, result }`. `logText` is injected as `log_text` for tools that accept it.

## Evaluation

- `GET /evaluation/cases` → the 10 test cases (log preview, expected labels).
- `POST /evaluation/run` → `{ disclaimer, metrics: { classificationAccuracy, severityExactAccuracy, severityWithinOneLevel, retrievalHitRateAt3, groundingCheckerAccuracy }, results: [...] }`
- `GET /evaluation/latest` → last run in this server process.

## curl examples (PowerShell: use `curl.exe`)

```powershell
curl.exe http://localhost:5000/api/health
curl.exe -X POST http://localhost:5000/api/investigations -H "X-Client-Id: demo-client-1234" -F "logFile=@sample-logs/sample-error.log" -F "question=Why are signups failing?"
curl.exe http://localhost:5000/api/investigations/<id> -H "X-Client-Id: demo-client-1234"
curl.exe -X POST http://localhost:5000/api/investigations/<id>/approval -H "X-Client-Id: demo-client-1234" -H "Content-Type: application/json" -d "{\"decision\":\"approved\"}"
```
