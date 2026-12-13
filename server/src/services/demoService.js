// Demo records for the dashboard. They are clearly flagged isDemo=true and shown with a DEMO badge.
// They are produced by running the real deterministic pipeline over sample logs (no LLM, no approval).
import { IncidentModel, WORKFLOW_STEPS } from "../models/incidentModel.js";
import { TEST_CASES } from "../evaluation/testCases.js";
import { analyzeLogs, groupErrors } from "../lib/logParser.js";
import { classifyIncident } from "../lib/classifier.js";
import { calculateSeverity } from "../lib/severity.js";

const DEMO_STATUSES = ["resolved", "completed", "resolved", "rejected", "completed", "resolved", "completed", "resolved", "resolved"];

export async function seedDemo(ownerId) {
  await IncidentModel.deleteDemo(ownerId);
  const cases = TEST_CASES.filter((c) => c.expectedDoc);
  const created = [];
  for (let i = 0; i < cases.length; i++) {
    const tc = cases[i];
    const analysis = analyzeLogs(tc.logs);
    const groups = groupErrors(analysis.errorLines);
    const classification = classifyIncident(analysis, groups);
    const severity = calculateSeverity({ analysis, category: classification.category });
    const createdAt = new Date(Date.now() - (i + 1) * 9 * 3600 * 1000).toISOString();
    const { errorLines, ...stats } = analysis;
    const doc = await IncidentModel.create({
      ownerId,
      isDemo: true,
      question: "Demo investigation",
      source: { type: "demo", fileName: `${tc.id}.log` },
      logExcerpt: tc.logs,
      logSize: tc.logs.length,
      extra: {
        title: `[DEMO] ${tc.name}`,
        status: DEMO_STATUSES[i % DEMO_STATUSES.length],
        category: classification.category,
        severity: severity.level,
        classification,
        severityDetails: severity,
        logStats: stats,
        groups: groups.slice(0, 5),
        aiMode: "demo (deterministic pipeline only)",
        steps: WORKFLOW_STEPS.map((s) => ({ ...s, status: "skipped", startedAt: null, finishedAt: null, detail: "Demo record - workflow not executed" })),
        createdAt,
        updatedAt: createdAt,
      },
    });
    created.push(doc._id);
  }
  return { created: created.length };
}

export async function clearDemo(ownerId) {
  const r = await IncidentModel.deleteDemo(ownerId);
  return { deleted: r.deletedCount };
}
