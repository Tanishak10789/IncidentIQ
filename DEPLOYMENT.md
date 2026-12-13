# Deploying IncidentIQ (Vercel + Render + MongoDB Atlas + Qdrant Cloud)

This guide takes the project from your laptop to a public URL using free tiers.

```
Browser ──> Vercel (React static site) ──HTTPS──> Render (Express API + MCP child process)
                                                     ├──> MongoDB Atlas  (incidents, documents, chunks, LangGraph checkpoints)
                                                     ├──> Qdrant Cloud   (vectors)
                                                     ├──> Groq API       (LLM)
                                                     └──> Gemini API     (embeddings)
```

Deploy in this order: **1 → 2 → 3 → 4 → 5**, because each step produces a value the next one needs.

> **Status:** The deployment configuration in this repository (`render.yaml`, `client/vercel.json`, CORS, health check, scripts) was prepared and the app was tested locally. It has **not** been deployed by the author of this guide. Follow these steps with your own accounts, then verify with the smoke test in step 9 before sharing the URL.

---

## 0. Push the code to GitHub

```powershell
cd IncidentIQ
git init
git add .
git status            # make sure NO .env files are listed
git commit -m "IncidentIQ: initial commit"
git branch -M main
git remote add origin https://github.com/<your-username>/IncidentIQ.git
git push -u origin main
```

`.gitignore` already excludes `.env`, `node_modules` and build output. If `git status` shows a `.env` file, stop and run `git rm --cached <path>` before committing.

---

## 1. MongoDB Atlas configuration

1. Create a free **M0** cluster at https://cloud.mongodb.com.
2. **Database Access → Add New Database User** — password authentication, role *Read and write to any database*. Use a long random password without `@ : / ? #` (or URL-encode them).
3. **Network Access → Add IP Address → Allow access from anywhere (`0.0.0.0/0`)**.
   Render's free instances don't have a fixed outbound IP, so allow-all is the practical option; protect the database with the strong password. (Paid Render plans can use static outbound IPs if you want to restrict it.)
4. **Connect → Drivers** → copy the URI:
   `mongodb+srv://<user>:<password>@cluster0.xxxxx.mongodb.net/?retryWrites=true&w=majority`
5. Keep it for step 3 (`MONGODB_URI`). Collections and indexes (`incidents`, `documents`, `chunks`, `checkpoints`, `checkpoint_writes`) are created automatically on first start.

## 2. Qdrant Cloud configuration (optional but recommended)

1. https://cloud.qdrant.io → **Create cluster → Free** (single node, 1 GB RAM). Pick a region close to your Render region.
2. Copy the **cluster URL** including port: `https://<id>.<region>.<cloud>.cloud.qdrant.io:6333` → `QDRANT_URL`.
3. **API Keys → Create** → `QDRANT_API_KEY`.
4. **No manual collection setup.** On the first document upload the backend:
   - embeds a probe text to detect the vector size (Gemini `gemini-embedding-001` returns 3072 dimensions by default),
   - creates the collection `QDRANT_COLLECTION` with cosine distance,
   - creates a keyword payload index on `metadata.documentId` (needed for filtered deletes on Qdrant Cloud).
5. Free clusters are suspended after about a week without use. If retrieval starts failing, open the Qdrant console and click **Reactivate**. While Qdrant is unavailable, IncidentIQ automatically falls back to keyword search.

Without Qdrant (leave `QDRANT_URL` empty) the knowledge base still works using BM25 keyword search over chunks stored in MongoDB.

## 3. Render — backend deployment

### Option A: Blueprint (uses `render.yaml`)

1. https://dashboard.render.com → sign in with GitHub.
2. **New → Blueprint** → select your `IncidentIQ` repository → Render reads `render.yaml`.
3. Render asks for every `sync: false` variable. Enter:

| Key | Value |
|---|---|
| `CLIENT_URL` | `http://localhost:5173` for now (you will add the Vercel URL in step 5) |
| `MONGODB_URI` | from step 1 |
| `GROQ_API_KEY` | from https://console.groq.com/keys |
| `GOOGLE_API_KEY` | from https://aistudio.google.com/apikey (leave empty to skip vector RAG) |
| `QDRANT_URL`, `QDRANT_API_KEY` | from step 2 (leave empty to skip) |

4. **Apply**. The first build takes a few minutes.

### Option B: Manual web service

**New → Web Service** → connect the repo, then:

| Setting | Value |
|---|---|
| Root Directory | `server` |
| Runtime | Node |
| Build Command | `npm ci` |
| Start Command | `npm start` |
| Instance Type | Free |
| Health Check Path (Advanced) | `/api/health` |
| Environment | add all variables from `server/.env.example` (`NODE_ENV=production`, `NODE_VERSION=22`, plus the secrets above). Don't set `PORT`: Render provides it and the server reads `process.env.PORT`. |

### Verify the backend

Open `https://<your-service>.onrender.com/api/health`. Expected:

```json
{
  "status": "ok",
  "services": {
    "database": { "status": "ok", "mode": "mongodb" },
    "qdrant": { "status": "ok", "collection": "incidentiq_knowledge" },
    "mcp": { "status": "connected", "transport": "stdio (managed child process)", "tools": ["get_error_details", "analyze_incident_metrics"] },
    "llm": { "model": "groq:openai/gpt-oss-20b" }
  }
}
```

The health endpoint returns **503** if MongoDB is unreachable, so Render won't route traffic to a misconfigured deploy.

## 4. Vercel — frontend deployment

1. https://vercel.com → sign in with GitHub → **Add New → Project** → import `IncidentIQ`.
2. Configure:

| Setting | Value |
|---|---|
| Framework Preset | Vite |
| Root Directory | `client` |
| Build Command | `npm run build` (default) |
| Output Directory | `dist` (default) |
| Environment Variable | `VITE_API_URL` = `https://<your-service>.onrender.com/api` |

3. **Deploy**. You get a URL like `https://incidentiq-<something>.vercel.app`.

Notes:
- `VITE_API_URL` is baked in **at build time**. After changing it, redeploy (Deployments → ⋯ → Redeploy).
- Only `VITE_API_URL` goes to Vercel. **Never** add Groq/Gemini/Mongo/Qdrant keys to Vercel; the browser can read every `VITE_` variable.
- `client/vercel.json` rewrites all paths to `index.html`, so deep links like `/history/<id>` work after refresh.

## 5. Production CORS — connect frontend and backend

1. Render → your service → **Environment** → edit `CLIENT_URL`:
   ```
   https://incidentiq-<something>.vercel.app,http://localhost:5173
   ```
   (comma-separated, no trailing slashes; keep localhost if you also develop locally against production).
2. Save → Render redeploys automatically.
3. Open the Vercel URL. The sidebar should show **API online**.

Vercel preview deployments have different URLs. Add them to `CLIENT_URL` if you want to use previews against the production API.

## 6. Environment variable reference

**Render (backend)**

| Variable | Required | Notes |
|---|---|---|
| `NODE_ENV` | yes | `production` |
| `NODE_VERSION` | yes | `22` |
| `CLIENT_URL` | yes | Vercel URL(s), comma-separated |
| `MONGODB_URI` | **yes for production** | without it data lives in memory and is lost whenever the free instance sleeps |
| `MONGODB_DB` | no | default `incidentiq` |
| `GROQ_API_KEY` | recommended | without it: rule-based investigations |
| `GROQ_MODEL` | no | default `openai/gpt-oss-20b` |
| `LLM_PROVIDER` | no | `groq` or `gemini` |
| `GOOGLE_API_KEY` | optional | embeddings (and chat if `LLM_PROVIDER=gemini`) |
| `GEMINI_EMBEDDING_MODEL` | no | default `gemini-embedding-001` |
| `QDRANT_URL`, `QDRANT_API_KEY` | optional | vector RAG |
| `QDRANT_COLLECTION` | no | default `incidentiq_knowledge` |
| `RATE_LIMIT_PER_HOUR` | no | default 30 per IP for investigations and uploads |

**Vercel (frontend)**

| Variable | Required | Notes |
|---|---|---|
| `VITE_API_URL` | yes | `https://<render-service>.onrender.com/api` |

## 7. MCP in production

**How it runs:** The MCP server (`server/src/mcp/server.js`) uses **stdio transport**. When the API starts, `server/src/mcp/client.js` spawns it as a **managed child process** of the same Render web service:

```js
new StdioClientTransport({ command: process.execPath, args: [".../mcp/server.js"] })
```

- It uses the same Node binary and the same deployed code, so there's nothing extra to deploy, no extra port and no extra service.
- Render web services can spawn child processes. Both processes share the instance's memory (the MCP server is a small Node process).
- The child gets only the MCP SDK's default safe environment variables (PATH, HOME…), **not** your API keys, because it doesn't need them.
- If the child process exits, the next tool call reconnects once automatically. Status is visible in `/api/health → services.mcp`.
- On shutdown (`SIGTERM` during redeploys) the client closes the child process.

**Why not a separate MCP service?** On Render's free plan a second service would sleep separately, doubling cold starts, and free services can't use private networking. stdio inside one service is simpler and reliable. If you later need to share the MCP server with other clients, the SDK's Streamable HTTP transport can be added as a separate Render service.

**Verify MCP after deploying (don't assume it works):**
1. `/api/health` shows `"mcp": { "status": "connected", "tools": [...] }`.
2. Frontend → *Agent Workflow* → **Execute via callTool()** returns JSON.
3. Run an investigation → *Tool calls* lists `source: mcp` entries marked `ok`.
4. Render logs contain `[mcp] Connected to MCP server, discovered tools: ...`.

## 8. Production build commands

| Where | Command | What it does |
|---|---|---|
| Render build | `npm ci` (in `server/`) | clean install from `package-lock.json` |
| Render start | `npm start` → `node src/index.js` | connect DB → start MCP child → listen on `$PORT` |
| Vercel build | `npm run build` (in `client/`) | Vite production build to `dist/` |
| Local check | `npm run build --prefix client` then `npx vite preview` in `client/` | preview the production bundle |
| CI | `.github/workflows/ci.yml` | runs `npm test` (server) and `npm run build` (client) on every push |

## 9. Test all features after deployment

From your laptop (Node 22+):

```powershell
cd IncidentIQ\server
node scripts/smoke-test.js https://<your-service>.onrender.com/api
```

It checks health, MCP connection and `callTool()`, runbook indexing, retrieval, a full investigation with file upload, the approval interrupt, approve → report, duplicate-approval blocking (409), reject → no report, resolve, history filters, dashboard stats, evaluation, delete and record isolation. The first request may take about a minute while the free instance wakes up (the script waits up to 120 s per request).

Then click through the deployed UI manually: Knowledge Base → Index built-in runbooks → Investigate with `sample-logs/sample-error.log` → Approve → History → Dashboard → Evaluation.

**Only share the URL once the smoke test passes.**

## 10. Free-tier behaviour you should know

| Service | Behaviour | How IncidentIQ handles it |
|---|---|---|
| Render Free | Spins down after 15 min without traffic; the next request takes about a minute to wake it. The local filesystem is ephemeral. | The frontend shows "Waking server (free tier)…", retries the health check and uses long request timeouts. Nothing is stored on disk: uploads are processed in memory and data lives in MongoDB/Qdrant. Runs interrupted by a restart are marked failed at startup. |
| Qdrant Cloud Free | Suspended after about a week of inactivity, deleted after 4 weeks if not reactivated. | Automatic keyword fallback; reactivate in the console. Chunks are also in MongoDB, so you can re-index. |
| Groq Free | Per-model request and token limits (about 8K tokens/minute for gpt-oss-20b). | At most 3–4 LLM calls per investigation, truncated tool outputs, rule-based fallback on 429, per-IP rate limit. |
| Gemini Free | Request/token limits on embeddings. | Embeddings are batched (50 chunks per request) and only computed on upload and per search. |
| MongoDB Atlas M0 | 512 MB storage. | Only log excerpts (5 KB) and results are stored, not full log files. |

Don't use external "keep-alive" pingers to stop Render's free tier from sleeping; Render discourages this. Upgrade the instance if you need it always on.

## 11. Updating the deployed application

Both platforms deploy automatically from GitHub:

```powershell
git add .
git commit -m "Describe your change"
git push
```

- **Render** rebuilds the backend on every push to `main` (`autoDeploy: true`). Watch progress under *Events/Logs*.
- **Vercel** rebuilds the frontend on every push. Pushes to other branches create preview deployments.
- Changed environment variables: Render redeploys when you save; Vercel needs a manual **Redeploy** because `VITE_` values are baked into the build.
- Roll back: Render → *Events* → previous deploy → **Rollback**; Vercel → *Deployments* → previous → **Promote to Production**.

## 12. Deployment troubleshooting

| Symptom | Cause / fix |
|---|---|
| Render deploy fails at health check | `/api/health` returned 503: MongoDB unreachable. Check `MONGODB_URI` and Atlas Network Access `0.0.0.0/0`. See Render logs for `MongoDB connection failed: ...`. |
| Render build error `Cannot find module` | Root Directory must be `server`. `package-lock.json` must be committed. |
| `Fatal: MongoDB connection failed: bad auth` | Wrong user/password, or special characters not URL-encoded. |
| Browser: "Cannot reach the API" | `VITE_API_URL` is wrong or missing `/api`. Fix it in Vercel → Redeploy. |
| Browser console: CORS error | Add the exact Vercel origin (`https://...vercel.app`, no trailing slash) to `CLIENT_URL` on Render. |
| Works on `/` but refreshing `/history` gives 404 | `client/vercel.json` missing or Root Directory isn't `client`. |
| First request is very slow | Render free instance waking up (about 1 minute). Expected. |
| `mcp.status: "error"` in health | Check Render logs for `[mcp-server]` lines. Usually a failed install; redeploy with **Clear build cache & deploy**. |
| Investigations show `rule-based fallback (LLM error: 401 ...)` | Invalid `GROQ_API_KEY` on Render. |
| `... (LLM error: 429 ...)` | Groq free-tier limit reached; wait a minute. |
| Knowledge docs show `keyword_only` with an error | Embeddings or Qdrant failed (bad key, suspended cluster, quota). Fix it, delete the document and upload again. |
| `Rate limit reached (30 requests/hour)` | Built-in per-IP protection. Raise `RATE_LIMIT_PER_HOUR` if needed. |
| Data disappears after the service sleeps | `MONGODB_URI` isn't set, so in-memory mode is active. Set it. |
