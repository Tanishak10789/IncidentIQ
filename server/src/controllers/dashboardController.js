import { IncidentModel } from "../models/incidentModel.js";
import { seedDemo, clearDemo } from "../services/demoService.js";

// All metrics are computed from the caller's actual saved records.
export async function getStats(req, res) {
  const all = await IncidentModel.allForOwner(req.clientId);
  const count = (fn) => all.filter(fn).length;
  const bySeverity = ["CRITICAL", "HIGH", "MEDIUM", "LOW"].map((s) => ({ name: s, value: count((i) => i.severity === s) }));
  const categories = {};
  for (const i of all) if (i.category) categories[i.category] = (categories[i.category] || 0) + 1;

  const activity = all
    .flatMap((i) => [
      { at: i.createdAt, text: `Investigation started: ${i.title}`, incidentId: i._id, isDemo: i.isDemo },
      ...(i.approval?.decidedAt ? [{ at: i.approval.decidedAt, text: `Report ${i.approval.decision}: ${i.title}`, incidentId: i._id, isDemo: i.isDemo }] : []),
      ...(i.resolvedAt ? [{ at: i.resolvedAt, text: `Resolved: ${i.title}`, incidentId: i._id, isDemo: i.isDemo }] : []),
    ])
    .sort((a, b) => (a.at < b.at ? 1 : -1))
    .slice(0, 10);

  res.json({
    totals: {
      investigations: all.length,
      critical: count((i) => i.severity === "CRITICAL"),
      high: count((i) => i.severity === "HIGH"),
      resolved: count((i) => i.status === "resolved"),
      awaitingApproval: count((i) => i.status === "awaiting_approval"),
      demoRecords: count((i) => i.isDemo),
    },
    bySeverity,
    byCategory: Object.entries(categories).map(([name, value]) => ({ name, value })),
    recent: all.slice(0, 6).map(({ _id, title, severity, category, status, createdAt, isDemo }) => ({ _id, title, severity, category, status, createdAt, isDemo })),
    activity,
  });
}

export async function seedDemoData(req, res) {
  res.json(await seedDemo(req.clientId));
}

export async function clearDemoData(req, res) {
  res.json(await clearDemo(req.clientId));
}
