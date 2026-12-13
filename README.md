# IncidentIQ — Agentic AI Incident Response & Root Cause Analysis Copilot

> An AI-powered engineering assistant that investigates application errors, retrieves technical knowledge, identifies possible root causes and generates incident reports — with a human approving the report before it is saved.

**Stack:** Node.js · Express 5 · LangChain.js · LangGraph.js (interrupt/resume + MongoDB checkpointing) · Groq (ChatGroq) · Gemini (embeddings, optional chat) · Qdrant · MCP (server + client over stdio) · MongoDB · React 19 · Vite · Tailwind CSS 4 · Recharts · Axios

---

## Table of contents

1. [What it does](#what-it-does)
2. [Feature overview](#feature-overview)
3. [How it works (architecture in 60 seconds)](#how-it-works)
4. [Run it locally on Windows 11 (step by step)](#run-it-locally)
5. [Test the application](#step-6-test-the-application)
6. [Troubleshooting](#step-7-troubleshooting)
7. [Deployment (Vercel + Render)](#deployment)
8. [Project structure](#project-structure)
9. [API endpoints](#api-endpoints)
10. [Cost controls](#cost-controls)
11. [Security notes and limitations](#security-notes-and-limitations)
12. [Interview talking points](#interview-talking-points)

---

## What it does

Upload or paste application logs. IncidentIQ:

1. **Analyses the logs** — counts levels, extracts error lines, HTTP codes, endpoints and error types.
2. **Groups similar errors** — normalises ids, IPs, numbers and timestamps into signatures.
3. **Classifies the incident** — Database, Network, Authentication, Memory/Resource, Application Code, Performance, Configuration, External Dependency.
4. **Assigns a severity** — transparent point-based rules (every point is explained); the AI may adjust by at most one level, with a reason.
5. **Searches the knowledge base (RAG)** — Gemini embeddings + Qdrant similarity search (BM25 keyword fallback).
6. **Investigates with an LLM agent** — Groq model bound to tools discovered from the MCP server plus a knowledge-base tool.
7. **Separates facts from hypotheses** — every evidence item is checked against the raw logs and labelled *confirmed* or *unverified*; root causes are presented as hypotheses with uncalibrated confidence.
8. **Pauses for human approval** — LangGraph `interrupt()`; the workflow state is checkpointed (MongoDB) and resumed with `Command({ resume })`.
9. **Generates and saves the report only if approved** — exactly once (duplicate resumes are blocked).

Example (from `sample-logs/sample-error.log`):

```
Incident: MongoDB server selection / connection failure
Severity: CRITICAL   Category: Database
Evidence (confirmed): "ERROR [db] MongoServerSelectionError: connection timed out"  (line 4)
Possible root causes: MongoDB cluster down or paused (~60%*), IP not whitelisted in Atlas (~50%*)
Recommended actions: Ping the cluster, verify MONGODB_URI, check Atlas Network Access ...
Status: Awaiting approval
* estimated, not calibrated
```

## Feature overview

| Page | What you can do |
|---|---|
| **Dashboard** | Totals (investigations, critical, high, resolved), severity donut, category bar chart, recent investigations, recent activity. All figures come from saved records. Optional demo data is labelled **DEMO**. |
| **Investigate** | Upload `.log`/`.txt` or paste logs, ask a question, watch the real workflow progress, review hypotheses vs confirmed evidence, recommendations, retrieved docs, tool calls, MCP metrics, then **Approve** or **Reject**. |
| **Knowledge Base** | Upload PDF/TXT/MD, see indexing status and chunk counts, index 7 built-in runbooks with one click, test similarity search. |
| **Incident History** | Search, filter by severity/status, paginate, open details, mark resolved, delete your own records. |
| **Agent Workflow** | The LangGraph graph, live node statuses written by the backend for a selected investigation, and an MCP playground that lists the tools discovered at runtime and executes them via `callTool()`. |
| **Evaluation** | 10 hand-written test cases: classification accuracy, severity accuracy, retrieval hit@3 and an evidence-grounding check. Clearly marked as a small development evaluation. |

## How it works

```
React (Vercel) ──HTTPS──> Express API (Render)
                            │
                            ├── LangGraph workflow (state checkpointed in MongoDB)
                            │     START → log_analyzer → incident_classifier → knowledge_retriever
                            │           → investigation_agent → [errors?] → human_approval (interrupt)
                            │           → [approved?] → report_generator → END
                            │
                            ├── Custom tools (Zod): analyze_logs, group_errors, calculate_severity,
                            │                       search_knowledge_base, generate_incident_report
                            ├── MCP client ──stdio──> MCP server (child process):
                            │                          get_error_details, analyze_incident_metrics
                            ├── RAG: pdf-parse → text splitter → Gemini embeddings → Qdrant
                            └── MongoDB Atlas: incidents, documents, chunks, checkpoints
```

Full details: [docs/architecture.md](docs/architecture.md). API reference: [docs/api.md](docs/api.md).

### Graceful degradation (important for a student budget)

Every external service is optional, so the app always runs:

| Missing configuration | What happens |
|---|---|
| No `GROQ_API_KEY` | Investigation runs in **rule-based mode** (still uses MCP tools, RAG and approval). Labelled in the UI. |
| Groq returns 429 / error | Automatic fallback to rule-based mode for that investigation; reason shown in the UI. |
| No `GOOGLE_API_KEY` or `QDRANT_URL` | Knowledge base uses **BM25 keyword search** over chunks stored in MongoDB. |
| No `MONGODB_URI` | **In-memory** storage (data lost on restart; pending approvals cannot survive a restart). Fine for a quick try, not for deployment. |

---

## Run it locally

### Step 1: Prerequisites

| Software | Version | Get it |
|---|---|---|
| Node.js | **22 LTS or newer** (includes npm 10+) | https://nodejs.org → "LTS" installer for Windows |
| VS Code | latest | https://code.visualstudio.com |
| Git | latest | https://git-scm.com/download/win |
| MongoDB | Atlas free M0 cluster **or** local MongoDB Community Server | https://www.mongodb.com/cloud/atlas/register |
| Qdrant (optional) | Qdrant Cloud free cluster **or** local Docker | https://cloud.qdrant.io |

Check your versions in PowerShell:

```powershell
node -v    # must print v22.x or higher
npm -v
```

### Step 2: Install dependencies

Unzip the project (or `git clone` your repository), open the `IncidentIQ` folder in VS Code, then open a terminal (**Terminal → New Terminal**, PowerShell).

```powershell
cd IncidentIQ\server
npm install
cd ..\client
npm install
cd ..
```

(Shortcut from the `IncidentIQ` folder: `npm run install:all`.)

### Step 3: Configure environment variables

Create the two `.env` files by copying the examples:

```powershell
Copy-Item server\.env.example server\.env
Copy-Item client\.env.example client\.env
```

Open `server\.env` in VS Code and fill in the values you have. **Minimum to run: nothing** (rule-based mode, in-memory DB). **Recommended:** `MONGODB_URI` + `GROQ_API_KEY`. **Full feature set:** add `GOOGLE_API_KEY` + `QDRANT_URL` + `QDRANT_API_KEY`.

| Variable | Required? | Where to get it |
|---|---|---|
| `PORT` | no (default 5000) | — |
| `CLIENT_URL` | yes for the browser | `http://localhost:5173` locally. Comma-separate several origins. |
| `MONGODB_URI` | recommended | see *MongoDB* below |
| `GROQ_API_KEY` | recommended | see *Groq* below |
| `GROQ_MODEL` | no | default `openai/gpt-oss-20b` (cheap, supports tool calling) |
| `LLM_PROVIDER` | no | `groq` (default) or `gemini` |
| `GOOGLE_API_KEY` | optional | see *Gemini* below (embeddings; chat if `LLM_PROVIDER=gemini`) |
| `QDRANT_URL`, `QDRANT_API_KEY` | optional | see *Qdrant* below |
| `QDRANT_COLLECTION` | no | default `incidentiq_knowledge` — **created automatically** |
| `RATE_LIMIT_PER_HOUR` | no | default 30 investigations/uploads per IP per hour |

`client\.env` contains only `VITE_API_URL=http://localhost:5000/api`. **Never put API keys in the client** — anything prefixed `VITE_` is shipped to the browser.

#### Getting the keys

**Groq API key (free, no card):**
1. Go to https://console.groq.com and sign in.
2. Open **API Keys → Create API Key**, copy it (shown once).
3. Paste into `GROQ_API_KEY=` in `server\.env`.

**Google Gemini API key (free tier):**
1. Go to https://aistudio.google.com/apikey and sign in with a Google account.
2. Click **Create API key**, copy it.
3. Paste into `GOOGLE_API_KEY=`.

**MongoDB Atlas URI (free M0):**
1. https://www.mongodb.com/cloud/atlas/register → create a free **M0** cluster.
2. **Database Access → Add New Database User** (username + password; avoid `@ : / ?` in the password or URL-encode them).
3. **Network Access → Add IP Address** → *Add Current IP Address* (for deployment also add `0.0.0.0/0`, see DEPLOYMENT.md).
4. **Clusters → Connect → Drivers** → copy the `mongodb+srv://...` string, replace `<password>`.
5. Paste into `MONGODB_URI=`.

*Local alternative:* install MongoDB Community Server, then use `MONGODB_URI=mongodb://127.0.0.1:27017`.

**Qdrant Cloud (free 1 GB cluster):**
1. https://cloud.qdrant.io → sign up → **Create cluster → Free**.
2. Copy the cluster URL (looks like `https://xxxx.region.cloud.qdrant.io:6333`) → `QDRANT_URL=`.
3. **API Keys → Create** → copy → `QDRANT_API_KEY=`.
4. You do **not** need to create a collection — IncidentIQ creates it on first upload, detects the embedding size automatically and adds the payload index.

*Local alternative (Docker Desktop):* `docker run -p 6333:6333 qdrant/qdrant` then `QDRANT_URL=http://localhost:6333` and leave `QDRANT_API_KEY` empty.

### Step 4: Start the application

Use **two PowerShell terminals** in VS Code (click **+** in the terminal panel for the second one).

**Terminal 1 — backend:**

```powershell
cd IncidentIQ\server
npm run dev
```

You should see:

```
[startup] Config: { persistence: 'mongodb', llm: 'groq:openai/gpt-oss-20b', rag: 'qdrant:incidentiq_knowledge + gemini embeddings' }
[db] Connected to MongoDB database "incidentiq"
[mcp-server] IncidentIQ MCP server running on stdio
[mcp] Connected to MCP server, discovered tools: get_error_details, analyze_incident_metrics
[startup] IncidentIQ API listening on port 5000
```

**Terminal 2 — frontend:**

```powershell
cd IncidentIQ\client
npm run dev
```

### Step 5: Open the application

Open **http://localhost:5173** in your browser. The sidebar footer should say **API online** and list DB/LLM/RAG/MCP status.

Backend health JSON: http://localhost:5000/api/health

### Step 6: Test the application

1. **Load the knowledge base** — *Knowledge Base* → **Index built-in runbooks** (7 runbooks). Status should be `indexed`, store `qdrant` (or `keyword` without Qdrant).
2. **Test RAG** — in *Test retrieval* search `MongoDB connection timed out` → top result `runbook-mongodb-connectivity.txt`.
3. **Upload your own PDF** — **Upload PDF / TXT** → status becomes `indexed` with a chunk count.
4. **Run an investigation** — *Investigate* → choose `sample-logs\sample-error.log` → question "Why are user signups failing?" → **Investigate**. Watch the workflow steps change from *running* to *completed* (these are written by the backend nodes).
5. **Check MCP execution** — in the result, *Tool calls* shows `get_error_details` / `analyze_incident_metrics` with `source: mcp`. On *Agent Workflow* you can execute MCP tools directly with **Execute via callTool()**.
6. **Approve** — the purple *Human approval required* panel shows the proposed action and reason. Click **Approve & generate report** → the report appears and the status becomes `completed`. (Try **Reject** on another run: no report is created.)
7. **View the saved report** — *Incident History* → open the investigation → *Incident report*. Click **Mark resolved** to move it to *resolved*.
8. **Dashboard** — totals and charts reflect your records. **Load demo data** adds clearly labelled demo records.
9. **Evaluation** — **Run evaluation** scores the 10 test cases.

**Automated tests (no API credits used):**

```powershell
cd IncidentIQ\server
npm test                 # unit tests + LangGraph agent tests with a scripted fake LLM
npm run smoke            # 20 end-to-end API checks against http://localhost:5000/api (server must be running)
```

`npm test` includes a test that binds the discovered MCP tools to a scripted model, executes tool calls through the real MCP server, verifies evidence grounding, pauses at `interrupt()`, resumes, and checks that a second report cannot be saved.

### Step 7: Troubleshooting

| Problem | Fix |
|---|---|
| **Sidebar says "API unreachable"** | Is Terminal 1 running? Does `client\.env` say `VITE_API_URL=http://localhost:5000/api`? Restart `npm run dev` in the client after editing `.env`. |
| **CORS error in browser console** | `CLIENT_URL` in `server\.env` must exactly match the browser origin (`http://localhost:5173`, no trailing slash). Restart the server. |
| **Missing environment variables** | The server prints its config at startup. `llm: disabled` means `GROQ_API_KEY` is empty; `rag: keyword search fallback` means `GOOGLE_API_KEY` or `QDRANT_URL` is empty. Make sure the file is named `.env` (not `.env.txt` — enable *View → File name extensions* in Explorer). |
| **`401` / `invalid api key` from Groq or Gemini** | Re-copy the key without spaces/quotes. The investigation falls back to rule-based mode and shows the error in *AI analysis → mode*. |
| **`MongoDB connection failed`** | Check the password (URL-encode special characters), Atlas **Network Access** includes your IP, the cluster is not paused, and corporate VPN/DNS isn't blocking `mongodb+srv`. Try `mongodb://127.0.0.1:27017` with local MongoDB to isolate the problem. |
| **Qdrant errors / documents show `keyword_only`** | Check `QDRANT_URL` includes `https://` and port `:6333`, the API key is correct, and the free cluster is not suspended (free clusters suspend after a week of inactivity — reactivate in the Qdrant console). Keyword search keeps working meanwhile. |
| **`MCP not connected`** | Look for `[mcp-server]` errors in Terminal 1. Run the server alone to see errors: `cd server; npm run mcp` (it waits for input; press Ctrl+C). Make sure `npm install` completed. |
| **`EADDRINUSE: address already in use :::5000`** | Another process uses port 5000. Find it: `netstat -ano \| findstr :5000`, stop it: `Stop-Process -Id <PID>`; or set `PORT=5001` in `server\.env` and update `VITE_API_URL`. |
| **npm dependency errors** | Use Node 22+. Delete and reinstall: `Remove-Item -Recurse -Force node_modules, package-lock.json; npm install`. Behind a proxy: `npm config get proxy`. |
| **LLM rate limit (429)** | Groq's free plan limits tokens per minute. IncidentIQ makes at most 3–4 LLM calls per investigation and falls back to rule-based mode on 429. Wait a minute and retry, or switch `GROQ_MODEL`. |
| **PowerShell blocks npm scripts (`running scripts is disabled`)** | Run once: `Set-ExecutionPolicy -Scope CurrentUser RemoteSigned`. |
| **Investigation stuck / marked failed after restart** | A server restart interrupts running work; such runs are marked `failed` on startup. Run the investigation again. |

---

## Deployment

Production setup (Vercel frontend + Render backend + MongoDB Atlas + Qdrant Cloud) is documented step by step in **[DEPLOYMENT.md](DEPLOYMENT.md)**, including MCP in production, CORS, free-tier sleep handling and how to redeploy after pushing to GitHub.

## Project structure

```
IncidentIQ/
├── client/                      React + Vite + Tailwind frontend (deployed to Vercel)
│   ├── src/
│   │   ├── components/          Layout, ServerStatus, WorkflowSteps, InvestigationDetail, Markdown, ui
│   │   ├── pages/               Dashboard, Investigate, KnowledgeBase, IncidentHistory, AgentWorkflow, Evaluations
│   │   ├── services/api.js      Axios client (no secrets)
│   │   ├── App.jsx, main.jsx
│   ├── vercel.json              SPA rewrite so deep links work
│   └── .env.example
├── server/                      Express API (deployed to Render)
│   ├── src/
│   │   ├── agents/              state.js, nodes.js, graph.js  (LangGraph)
│   │   ├── tools/               incidentTools.js (5 Zod-validated LangChain tools)
│   │   ├── mcp/                 server.js (MCP server), client.js (MCP client), errorCatalog.js
│   │   ├── rag/                 ingest.js, vectorStore.js (Qdrant), retriever.js, keywordIndex.js (BM25)
│   │   ├── lib/                 logParser.js, classifier.js, severity.js (deterministic logic)
│   │   ├── models/              incidentModel.js, documentModel.js
│   │   ├── services/            investigationService.js, llm.js, workflowTracker.js, demoService.js
│   │   ├── controllers/, routes/, middleware/, config/
│   │   ├── evaluation/          testCases.js (10 cases), runEvaluation.js
│   │   ├── app.js               Express app
│   │   └── index.js             entry point
│   ├── knowledge-seed/          7 built-in troubleshooting runbooks
│   ├── scripts/smoke-test.js    end-to-end API test (local or deployed)
│   ├── test/                    node:test unit + agent tests
│   └── .env.example
├── sample-logs/sample-error.log
├── docs/                        architecture.md, api.md, BUILD_LOG.md
├── render.yaml                  Render blueprint
├── .github/workflows/ci.yml     tests + build on push
├── DEPLOYMENT.md
├── README.md
├── .gitignore
└── package.json
```

## API endpoints

Summary (full request/response examples in [docs/api.md](docs/api.md)). All routes except `/api/health` require header `X-Client-Id`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/api/health` | Health of API, DB, Qdrant, MCP, LLM |
| GET | `/api/dashboard/stats` | Dashboard metrics |
| POST/DELETE | `/api/demo/seed`, `/api/demo` | Add / remove labelled demo records |
| POST | `/api/investigations` | Start investigation (multipart `logFile` or JSON `logs`, `question`) |
| GET | `/api/investigations` | List (`search`, `severity`, `status`, `page`, `limit`) |
| GET | `/api/investigations/:id` | Details incl. workflow steps |
| POST | `/api/investigations/:id/approval` | `{ decision: "approved" \| "rejected", comment }` → resumes the graph |
| PATCH | `/api/investigations/:id/resolve` | Mark completed incident resolved |
| DELETE | `/api/investigations/:id` | Delete own record |
| GET/POST/DELETE | `/api/knowledge/documents`, `/upload`, `/seed`, `/search`, `/documents/:id` | Knowledge base |
| GET/POST | `/api/mcp/tools`, `/api/mcp/call` | MCP discovery and direct execution |
| GET/POST | `/api/evaluation/cases`, `/latest`, `/run` | Evaluation |

## Cost controls

- Groq `openai/gpt-oss-20b` by default (low-cost model with tool calling).
- At most **3 agent iterations** + 1 final/repair call per investigation; tool outputs are truncated before being sent back to the model.
- Log analysis, classification, severity, grouping, report generation and the evaluation use **no LLM calls**.
- MCP `analyze_incident_metrics` receives the raw logs from the backend (injected argument) — the LLM never has to re-type logs, saving output tokens.
- Per-IP rate limit on investigations and uploads (`RATE_LIMIT_PER_HOUR`).
- Embeddings only on document upload (not on every query for keyword mode).

## Security notes and limitations

- **No user accounts.** Each browser gets a random id (localStorage) sent as `X-Client-Id`; records are scoped to it. This keeps the demo simple but is *not* authentication — anyone with the id could read those records. Add real auth (e.g. JWT/OAuth) before storing sensitive logs.
- **Do not upload logs that contain secrets or personal data** to a public deployment.
- Knowledge-base documents are shared across all users of a deployment; only the uploader can delete them.
- Uploaded files are processed in memory; originals are not stored — only extracted text chunks (MongoDB) and vectors (Qdrant).
- Confidence percentages are model or rule estimates, **not calibrated probabilities**.
- The evaluation is 10 hand-written cases and the severity rules were tuned on them, so its numbers are optimistic.
- Investigations run inside the API process; a restart during a run marks it failed (re-run it). Pending approvals survive restarts only with MongoDB configured.

## Interview talking points

- **Why LangGraph instead of a plain agent loop?** Explicit state, conditional routing, and `interrupt()`/`Command({resume})` with a persistent checkpointer give a real human-in-the-loop that survives restarts.
- **How do you prevent duplicate reports?** Atomic status transition (`awaiting_approval → resuming`) so only one resume runs, plus `saveReportOnce` which only writes when `report` is still null.
- **How is hallucination handled?** Evidence must be copied from logs and is verified against them (exact or ≥75 % token match) — unverified claims are flagged; root causes are explicitly hypotheses; severity starts from explainable rules and the AI can only move it one level.
- **How is MCP used for real?** The backend spawns the MCP server as a child process (stdio), calls `listTools()` at startup, converts the schemas for `bindTools()`, and routes the model's tool calls through `callTool()`. Large arguments (`log_text`) are injected server-side.
- **What happens when services fail?** Rule-based fallback for LLM errors, BM25 fallback for vector search, health endpoint reports each dependency.
