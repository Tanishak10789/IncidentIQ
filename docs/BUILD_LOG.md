# Build log: phases, what was verified and how

This log records what was built in each phase, which parts were **actually executed**, and which parts still need verification with your own API keys and cloud accounts.

## Phase 1: Course ZIP review (what was reused)

| Course level | Concept | Reused in IncidentIQ |
|---|---|---|
| level1 | `ChatGroq` with Express | `services/llm.js` (Groq primary, Gemini optional) |
| level2 | `tool()` + Zod, `bindTools`, agent ↔ tool loop | `tools/incidentTools.js`, agent loop in `agents/nodes.js` |
| level3 | `StateSchema` + Zod, `interrupt()`, `Command({resume})`, `MongoDBSaver`, `thread_id` | `agents/state.js`, `human_approval` node, `config/db.js`, `investigationService.resumeInvestigation` |
| level4 | `PDFParse`, `RecursiveCharacterTextSplitter`, `GoogleGenerativeAIEmbeddings` (`gemini-embedding-001`), `QdrantVectorStore` | `rag/ingest.js`, `rag/vectorStore.js` (adds automatic collection creation the course left manual) |
| level5 | MCP `McpServer.registerTool` (stdio) + `Client`/`StdioClientTransport`, `listTools` → `bindTools`, `callTool` | `mcp/server.js`, `mcp/client.js` (adds multi-call support, error handling, reconnect, argument injection) |

The course's original folder was not modified.

## Phase 2: Architecture

See `docs/architecture.md`. A deliberately small graph: 6 nodes and 2 conditional edges, with one LLM node.

## Phases 3–7: Backend, LangGraph, RAG, MCP, approval and persistence

Files: everything under `server/src/`, `server/knowledge-seed/`, `server/test/`, `server/scripts/smoke-test.js`.

**Executed and passing in the build environment:**

- `npm test`: 8/8 tests pass:
  - log parsing, grouping, classification, severity rules, evidence grounding, severity reconciliation
  - **agent test with a scripted fake LLM:** MCP tools discovered and bound, two tool calls executed through the real MCP child process, fabricated evidence flagged, `interrupt()` pause, resume, report saved, duplicate report blocked
  - LLM failure (simulated Groq 429) → rule-based fallback still calls MCP
  - rejection → no report
- `npm run smoke` against a locally running server: **20/20 checks pass**: health, MCP discovery + `callTool`, runbook indexing, BM25 retrieval, upload-based investigation reaching `awaiting_approval`, MCP calls in the workflow, approve → report, duplicate approval → 409, reject → no report, resolve, severity filter, dashboard stats, evaluation, delete, cross-client isolation.
- Evaluation: classification 100%, severity exact 90% (TC06 is a known miss), within one level 100%, retrieval hit@3 100% (BM25), grounding checker 100%. The severity rules were tuned on these same cases, so treat these as optimistic development numbers.

**Not executable in the build environment (outbound access to these hosts was blocked). Verify on your machine:**

- Real Groq calls (`ChatGroq` + `bindTools` with the MCP tool schemas). The code path is the one exercised by the fake-model test, but the real model's JSON output quality hasn't been observed.
- Gemini embeddings + Qdrant collection creation, upsert, similarity search and filtered delete.
- `MongoDBSaver` against a real MongoDB/Atlas instance (the in-memory store and `MemorySaver` were used for tests).
- PDF extraction on real PDFs (TXT ingestion was exercised).

## Phases 8–9: Frontend and integration

Files: everything under `client/`.

**Executed:** `npm run build` succeeds (routes are lazy-loaded). With the production build served by `vite preview` and the API running, a Playwright browser script indexed runbooks, uploaded `sample-error.log`, waited for the approval panel, approved, loaded demo data, executed an MCP tool from the Agent Workflow page, ran the evaluation and opened a filtered history, with **zero console errors**. The desktop and mobile (390 px) layouts were reviewed from screenshots.

## Phase 10: End-to-end

Covered by the smoke test plus the browser run above, in rule-based mode with in-memory storage.

## Phase 11: Documentation and deployment

`README.md`, `DEPLOYMENT.md`, `docs/architecture.md`, `docs/api.md`, `render.yaml`, `client/vercel.json`, `.github/workflows/ci.yml`.

**Not done:** no deployment to Vercel or Render was performed, and no live URL exists yet. After deploying with your accounts, run `node scripts/smoke-test.js https://<your-service>.onrender.com/api` and click through the UI before publishing the link.

## Your verification checklist (about 15 minutes)

1. `server\.env` with `MONGODB_URI` + `GROQ_API_KEY` (+ `GOOGLE_API_KEY`, `QDRANT_URL`, `QDRANT_API_KEY`).
2. `npm run dev` (server): startup log shows `mongodb`, `groq:…`, `qdrant:…`, MCP tools.
3. Knowledge Base → Index built-in runbooks: status `indexed`, store `qdrant`.
4. Investigate `sample-logs/sample-error.log`: *AI analysis* mode shows `llm (groq:…)`, tool calls show `source: mcp`.
5. Stop and restart the server while an investigation is **awaiting approval**, then approve it. It resumes from the MongoDB checkpoint.
6. `npm run smoke` passes with your real configuration.
