# IncidentIQ Architecture

## Components

```
┌──────────────────────────────┐        ┌───────────────────────────────────────────────────────────┐
│ React + Vite (Vercel)        │ HTTPS  │ Express API (Render, single Node service)                 │
│ Dashboard · Investigate      │──────> │  routes → controllers → services                          │
│ Knowledge · History          │ X-Client-Id                                                        │
│ Workflow · Evaluation        │ <───── │  investigationService ──> LangGraph graph (agents/)       │
│ polls workflow status        │  JSON  │                            │                              │
└──────────────────────────────┘        │       ┌────────────────────┼─────────────────────┐        │
                                        │       ▼                    ▼                     ▼        │
                                        │  tools/ (Zod)         rag/ retriever        mcp/client.js │
                                        │  analyze_logs         Qdrant (vectors)        │ stdio     │
                                        │  group_errors         or BM25 fallback        ▼           │
                                        │  calculate_severity                   mcp/server.js       │
                                        │  search_knowledge_base                (child process)     │
                                        │  generate_incident_report             get_error_details   │
                                        │                                       analyze_incident_   │
                                        │  services/llm.js → ChatGroq / Gemini  metrics             │
                                        └──────────┬───────────────────┬──────────────────┬────────┘
                                                   ▼                   ▼                  ▼
                                            MongoDB Atlas        Qdrant Cloud       Groq / Gemini APIs
                                   incidents, documents, chunks,   vectors          LLM + embeddings
                                   LangGraph checkpoints
```

## LangGraph workflow

```
START
  │
  ▼
log_analyzer          analyze_logs + group_errors tools                 → state.analysis, state.groups
  │
  ▼
incident_classifier   keyword rules + calculate_severity tool          → state.classification, state.severity
  │
  ▼
knowledge_retriever   query = question + category + error types        → state.retrieval
  │
  ▼
investigation_agent   ChatGroq.bindTools([...MCP tools, search_knowledge_base])
  │                   loop ≤ 3: invoke → tool_calls → callTool()/tool.invoke → ToolMessage
  │                   final JSON → Zod validation → evidence grounding → severity reconciliation
  │                   (no LLM or LLM error → rule-based path that still calls MCP tools)
  ▼
◇ routeAfterInvestigation: errors found? ── no ──> END (status no_incident)
  │ yes
  ▼
human_approval        interrupt({ proposed action, reason })  ⏸  state checkpointed (MongoDBSaver)
  │                   POST /approval → Command({ resume: { decision } })
  ▼
◇ routeAfterApproval: approved? ── no ──> END (status rejected, no report)
  │ yes
  ▼
report_generator      generate_incident_report tool → saveReportOnce()
  │
  ▼
END (status completed)
```

**State** (`agents/state.js`) uses `StateSchema` with Zod, the same pattern as the course (level 3): `incidentId, logs, question, analysis, groups, classification, severity, retrieval, toolCalls, investigation, approval, report`.

**Thread id = incident id.** The checkpointer stores the graph state under `thread_id = incidentId`, so the approval request resumes exactly that investigation, even after a restart (with MongoDB).

## Real workflow status

Each node calls `tracker.start/complete/skip/fail(incidentId, stepKey, detail)` which writes to `incident.steps[]` in MongoDB. The UI polls `GET /api/investigations/:id` every 1.5 s while the status is `running` or `resuming`. Nothing in the UI is animated on a timer: what you see is what the backend has recorded.

## Human-in-the-loop correctness

| Risk | Mitigation |
|---|---|
| Code before `interrupt()` runs twice (LangGraph re-executes the node on resume) | Pre-interrupt writes are idempotent: `transition(running → awaiting_approval)` only applies once. |
| Double-click / two tabs approving at once | `POST /approval` first does an atomic `findOneAndUpdate({status: "awaiting_approval"} → "resuming")`. The second request gets **409**. |
| Report saved twice | `report_generator` checks for an existing report, and `saveReportOnce` updates only where `report: null`. |
| Rejected action executed | Conditional edge routes rejected decisions to `END`; the report node never runs. |
| Server restarts mid-run | On startup, runs stuck in `running`/`resuming` are marked `failed` with a clear message. Interrupted (awaiting approval) runs resume from the MongoDB checkpoint. |

## Facts vs hypotheses

- **Confirmed evidence:** strings the model cites are checked against the raw logs (`verifyEvidence`: exact substring, or ≥75 % of the claim's tokens on one line). Unmatched claims are shown as *unverified* and listed separately in the report.
- **Hypotheses:** root causes always appear under "Possible root causes" with a confidence estimate explicitly labelled *not calibrated*.
- **Severity:** starts from deterministic point rules with listed reasons; the AI can move it by at most one level and must give a reason (`reconcileSeverity`).

## MCP integration

1. `initMcp()` at startup spawns `node src/mcp/server.js` via `StdioClientTransport`.
2. `client.listTools()` discovers tools dynamically (nothing is hardcoded in the agent).
3. `getMcpToolsForLLM()` converts each tool's JSON Schema into an OpenAI-style function definition for `bindTools()`. Arguments listed in `INJECTED_ARGS` (`log_text`) are removed from the schema the LLM sees and injected by the backend. This saves tokens and stops the model from inventing log content.
4. The agent routes every tool call whose name is an MCP tool to `client.callTool({ name, arguments })`. Errors are caught, recorded in `toolCalls` and returned to the model as a tool message. Several tool calls per turn are supported (up to 4 per iteration, 3 iterations).
5. If the child process dies, the next call reconnects once.

## RAG pipeline

```
upload (multer memory) → pdf-parse / utf8 → RecursiveCharacterTextSplitter(1000, overlap 150)
  → chunks saved in MongoDB (always)
  → Gemini embeddings → Qdrant upsert (if GOOGLE_API_KEY + QDRANT_URL)
query → Qdrant similaritySearchWithScore(k=4)  ──fails/not configured──> BM25 over MongoDB chunks
```

The Qdrant collection is created on first use (vector size detected from a probe embedding), with a payload index on `metadata.documentId` for deletes.

## Persistence model

| Collection | Contents |
|---|---|
| `incidents` | owner id, status, severity, category, log stats + 5 KB excerpt, groups, retrieval results, tool calls, investigation, approval, report, workflow steps |
| `documents` | knowledge-base document metadata and indexing status |
| `chunks` | extracted text chunks (keyword search + re-indexing) |
| `checkpoints`, `checkpoint_writes` | LangGraph `MongoDBSaver` state |

## Design decisions

- **One agent node, not a multi-agent system.** Deterministic steps (parsing, grouping, classification, severity, report formatting) don't need an LLM. That cuts cost, makes results reproducible and leaves the LLM to do reasoning only.
- **Background execution + polling** instead of WebSockets/SSE: simpler, works on free hosting, and gives real step status.
- **stdio MCP inside the API service** in production: one deployable unit, no extra cold start (see DEPLOYMENT.md §7).
- **Anonymous client id** instead of accounts: keeps the portfolio demo frictionless. Documented as not being authentication.
