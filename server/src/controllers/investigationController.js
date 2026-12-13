import { z } from "zod";
import { IncidentModel } from "../models/incidentModel.js";
import { startInvestigation, resumeInvestigation } from "../services/investigationService.js";

const createSchema = z.object({
  logs: z.string().max(2_000_000).optional().default(""),
  question: z.string().max(1000).optional().default(""),
});

export async function createInvestigation(req, res) {
  const body = createSchema.parse(req.body || {});
  let logs = body.logs;
  let source = { type: "paste", fileName: null };
  if (req.file) {
    logs = req.file.buffer.toString("utf8");
    source = { type: "upload", fileName: req.file.originalname };
  }
  if (!logs || !logs.trim()) return res.status(400).json({ error: "Provide logs by pasting text or uploading a .log/.txt file" });

  const incident = await startInvestigation({ ownerId: req.clientId, logs, question: body.question, source });
  res.status(202).json({ id: incident._id, status: incident.status });
}

const listSchema = z.object({
  search: z.string().max(100).optional(),
  severity: z.enum(["LOW", "MEDIUM", "HIGH", "CRITICAL"]).optional(),
  status: z.string().max(30).optional(),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
});

export async function listInvestigations(req, res) {
  const q = listSchema.parse(req.query);
  const { items, total } = await IncidentModel.list({
    ownerId: req.clientId,
    search: q.search,
    severity: q.severity,
    status: q.status,
    limit: q.limit,
    skip: (q.page - 1) * q.limit,
  });
  res.json({
    items: items.map(({ logExcerpt, steps, toolCalls, retrieval, groups, ...rest }) => ({
      ...rest,
      report: rest.report ? { reportId: rest.report.reportId, generatedAt: rest.report.generatedAt } : null,
    })),
    total,
    page: q.page,
    limit: q.limit,
  });
}

async function loadOwned(req, res) {
  const incident = await IncidentModel.findById(req.params.id);
  if (!incident || incident.ownerId !== req.clientId) {
    res.status(404).json({ error: "Investigation not found" });
    return null;
  }
  return incident;
}

export async function getInvestigation(req, res) {
  const incident = await loadOwned(req, res);
  if (incident) res.json(incident);
}

const approvalSchema = z.object({
  decision: z.enum(["approved", "rejected"]),
  comment: z.string().max(500).optional().default(""),
  reviewer: z.string().max(80).optional().default("reviewer"),
});

export async function submitApproval(req, res) {
  const incident = await loadOwned(req, res);
  if (!incident) return;
  const body = approvalSchema.parse(req.body || {});
  const updated = await resumeInvestigation({ incidentId: incident._id, ...body });
  res.json(updated);
}

export async function resolveInvestigation(req, res) {
  const incident = await loadOwned(req, res);
  if (!incident) return;
  const updated = await IncidentModel.transition(incident._id, "completed", "resolved", { resolvedAt: new Date().toISOString() });
  if (!updated) return res.status(409).json({ error: `Only completed investigations can be resolved (status: ${incident.status})` });
  res.json(updated);
}

export async function deleteInvestigation(req, res) {
  const incident = await loadOwned(req, res);
  if (!incident) return;
  if (["running", "resuming"].includes(incident.status)) return res.status(409).json({ error: "Wait for the investigation to finish before deleting it" });
  await IncidentModel.deleteOne(incident._id, req.clientId);
  res.json({ deleted: true });
}
