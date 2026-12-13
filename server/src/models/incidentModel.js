// Incident (investigation) records, including real-time workflow step status.
import { randomUUID } from "node:crypto";
import { collection } from "../config/db.js";

const incidents = () => collection("incidents");

export const WORKFLOW_STEPS = [
  { key: "log_analysis", label: "Log analysis" },
  { key: "classification", label: "Incident classification" },
  { key: "knowledge_retrieval", label: "Knowledge retrieval" },
  { key: "ai_investigation", label: "AI investigation" },
  { key: "mcp_tools", label: "MCP tool execution" },
  { key: "approval", label: "Human approval" },
  { key: "report_generation", label: "Report generation" },
];

export const IncidentModel = {
  async create({ ownerId, question, source, logExcerpt, logSize, isDemo = false, extra = {} }) {
    const now = new Date().toISOString();
    const doc = {
      _id: randomUUID(),
      ownerId,
      isDemo,
      title: "Investigation in progress",
      question: question || "",
      source,
      logExcerpt,
      logSize,
      status: "running",
      severity: null,
      category: null,
      steps: WORKFLOW_STEPS.map((s) => ({ ...s, status: "pending", startedAt: null, finishedAt: null, detail: null })),
      report: null,
      approval: null,
      error: null,
      createdAt: now,
      updatedAt: now,
      ...extra,
    };
    await incidents().insertOne(doc);
    return doc;
  },

  findById: (id) => incidents().findOne({ _id: id }),

  async update(id, fields) {
    await incidents().updateOne({ _id: id }, { $set: { ...fields, updatedAt: new Date().toISOString() } });
  },

  // Atomically change status only if it currently equals `from` (prevents double resume)
  async transition(id, from, to, extra = {}) {
    return incidents().findOneAndUpdate(
      { _id: id, status: from },
      { $set: { status: to, ...extra, updatedAt: new Date().toISOString() } },
      { returnDocument: "after" }
    );
  },

  // Save the report only if none exists yet (prevents duplicate reports on resume/retry)
  async saveReportOnce(id, report) {
    const res = await incidents().updateOne(
      { _id: id, report: null },
      { $set: { report, status: "completed", updatedAt: new Date().toISOString() } }
    );
    return res.modifiedCount === 1;
  },

  async setStep(id, key, fields) {
    const doc = await incidents().findOne({ _id: id });
    if (!doc) return;
    const steps = doc.steps.map((s) => (s.key === key ? { ...s, ...fields } : s));
    await incidents().updateOne({ _id: id }, { $set: { steps, updatedAt: new Date().toISOString() } });
  },

  async list({ ownerId, search, severity, status, limit = 50, skip = 0 }) {
    const filter = { ownerId };
    if (severity) filter.severity = severity;
    if (status) filter.status = status;
    if (search) {
      const safe = search.replace(/[.*+?^${}()|[\]\\]/g, "\\$&").slice(0, 100);
      filter.$or = [
        { title: { $regex: safe, $options: "i" } },
        { category: { $regex: safe, $options: "i" } },
        { question: { $regex: safe, $options: "i" } },
        { logExcerpt: { $regex: safe, $options: "i" } },
      ];
    }
    const items = await incidents()
      .find(filter)
      .sort({ createdAt: -1 })
      .skip(skip)
      .limit(limit)
      .toArray();
    const total = await incidents().countDocuments(filter);
    return { items, total };
  },

  async allForOwner(ownerId) {
    return incidents().find({ ownerId }).sort({ createdAt: -1 }).limit(1000).toArray();
  },

  deleteOne: (id, ownerId) => incidents().deleteOne({ _id: id, ownerId }),
  deleteDemo: (ownerId) => incidents().deleteMany({ ownerId, isDemo: true }),
};
