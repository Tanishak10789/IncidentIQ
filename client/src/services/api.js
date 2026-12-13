// Axios client for the IncidentIQ backend.
// No secrets live here: the browser only knows the API URL and an anonymous client id.
import axios from "axios";

export const API_URL = (import.meta.env.VITE_API_URL || "http://localhost:5000/api").replace(/\/$/, "");

function getClientId() {
  try {
    let id = localStorage.getItem("incidentiq_client_id");
    if (!id) {
      id = crypto.randomUUID();
      localStorage.setItem("incidentiq_client_id", id);
    }
    return id;
  } catch {
    // Storage blocked (private mode etc.): fall back to a per-tab id
    window.__incidentiqId = window.__incidentiqId || crypto.randomUUID();
    return window.__incidentiqId;
  }
}

const http = axios.create({
  baseURL: API_URL,
  timeout: 90_000, // free-tier backends can take ~50s to wake up
});

http.interceptors.request.use((config) => {
  config.headers["X-Client-Id"] = getClientId();
  return config;
});

export function errorMessage(err) {
  if (err?.response?.data?.error) return err.response.data.error;
  if (err?.code === "ECONNABORTED") return "The server took too long to respond. It may be waking up - please retry.";
  if (err?.message === "Network Error") return `Cannot reach the API at ${API_URL}. Is the backend running and is CORS configured?`;
  return err?.message || "Unexpected error";
}

const data = (p) => p.then((r) => r.data);

export const api = {
  health: () => data(http.get("/health", { timeout: 70_000 })),

  stats: () => data(http.get("/dashboard/stats")),
  seedDemo: () => data(http.post("/demo/seed")),
  clearDemo: () => data(http.delete("/demo")),

  startInvestigation: ({ logs, question, file }) => {
    if (file) {
      const form = new FormData();
      form.append("logFile", file);
      form.append("question", question || "");
      return data(http.post("/investigations", form));
    }
    return data(http.post("/investigations", { logs, question }));
  },
  listInvestigations: (params) => data(http.get("/investigations", { params })),
  getInvestigation: (id) => data(http.get(`/investigations/${id}`)),
  submitApproval: (id, body) => data(http.post(`/investigations/${id}/approval`, body, { timeout: 120_000 })),
  resolveInvestigation: (id) => data(http.patch(`/investigations/${id}/resolve`)),
  deleteInvestigation: (id) => data(http.delete(`/investigations/${id}`)),

  listDocuments: () => data(http.get("/knowledge/documents")),
  uploadDocument: (file) => {
    const form = new FormData();
    form.append("file", file);
    return data(http.post("/knowledge/upload", form, { timeout: 180_000 }));
  },
  seedKnowledge: () => data(http.post("/knowledge/seed", null, { timeout: 180_000 })),
  searchKnowledge: (query, k = 4) => data(http.post("/knowledge/search", { query, k })),
  deleteDocument: (id) => data(http.delete(`/knowledge/documents/${id}`)),

  mcpTools: () => data(http.get("/mcp/tools")),
  callMcp: (body) => data(http.post("/mcp/call", body)),

  evaluationCases: () => data(http.get("/evaluation/cases")),
  evaluationLatest: () => data(http.get("/evaluation/latest")),
  runEvaluation: () => data(http.post("/evaluation/run", null, { timeout: 120_000 })),
};

export const ACTIVE_STATUSES = ["running", "resuming"];
