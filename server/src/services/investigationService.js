// Starts investigations (graph runs in the background so the UI can poll real step status)
// and resumes them after the human approval decision.
import { Command } from "@langchain/langgraph";
import { getGraph } from "../agents/graph.js";
import { IncidentModel } from "../models/incidentModel.js";
import { tracker } from "./workflowTracker.js";

export const MAX_LOG_CHARS = 300_000;

const configFor = (incidentId) => ({ configurable: { thread_id: incidentId }, recursionLimit: 25 });

async function finalize(incidentId, result) {
  const incident = await IncidentModel.findById(incidentId);
  if (!incident) return;
  if (result?.__interrupt__?.length) return; // awaiting approval, nothing else to do

  if (result?.report) {
    await IncidentModel.update(incidentId, { status: "completed" });
  } else if (result?.approval?.decision === "rejected") {
    await IncidentModel.update(incidentId, { status: "rejected" });
    await tracker.skip(incidentId, "report_generation", "Rejected by reviewer - report not created");
  } else if (!result?.analysis?.errorCount) {
    await IncidentModel.update(incidentId, { status: "no_incident", title: "No errors detected", severity: "LOW" });
    await tracker.skip(incidentId, "approval", "No incident detected");
    await tracker.skip(incidentId, "report_generation", "No incident detected");
  }
}

async function markFailed(incidentId, err) {
  console.error(`[investigation ${incidentId}] failed:`, err);
  const incident = await IncidentModel.findById(incidentId);
  const running = incident?.steps.find((s) => s.status === "running");
  if (running) await tracker.fail(incidentId, running.key, String(err.message || err).slice(0, 300));
  await IncidentModel.update(incidentId, { status: "failed", error: String(err.message || err).slice(0, 500) });
}

export async function startInvestigation({ ownerId, logs, question, source }) {
  const trimmed = logs.length > MAX_LOG_CHARS ? logs.slice(-MAX_LOG_CHARS) : logs; // keep the most recent part
  const incident = await IncidentModel.create({
    ownerId,
    question,
    source,
    logExcerpt: trimmed.slice(0, 5000),
    logSize: logs.length,
  });

  // Run the graph without blocking the HTTP response
  getGraph()
    .invoke({ incidentId: incident._id, logs: trimmed, question: question || "" }, configFor(incident._id))
    .then((result) => finalize(incident._id, result))
    .catch((err) => markFailed(incident._id, err));

  return incident;
}

export async function resumeInvestigation({ incidentId, decision, comment, reviewer }) {
  // Atomic lock: only one resume can move the incident out of "awaiting_approval"
  const locked = await IncidentModel.transition(incidentId, "awaiting_approval", "resuming");
  if (!locked) {
    const current = await IncidentModel.findById(incidentId);
    const err = new Error(`Investigation is not awaiting approval (current status: ${current?.status || "not found"})`);
    err.status = current ? 409 : 404;
    throw err;
  }
  try {
    const result = await getGraph().invoke(
      new Command({ resume: { decision, comment, reviewer } }),
      configFor(incidentId)
    );
    await finalize(incidentId, result);
  } catch (err) {
    await markFailed(incidentId, err);
    throw err;
  }
  return IncidentModel.findById(incidentId);
}
