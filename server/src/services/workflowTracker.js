// Records the real execution status of every workflow step in the incident document.
// The Agent Workflow page polls these values - they are written by the nodes as they run.
import { IncidentModel } from "../models/incidentModel.js";

const now = () => new Date().toISOString();

export const tracker = {
  start: (id, key, detail = null) => IncidentModel.setStep(id, key, { status: "running", startedAt: now(), detail }),
  complete: (id, key, detail = null) => IncidentModel.setStep(id, key, { status: "completed", finishedAt: now(), detail }),
  waiting: (id, key, detail = null) => IncidentModel.setStep(id, key, { status: "waiting", startedAt: now(), detail }),
  skip: (id, key, detail = null) => IncidentModel.setStep(id, key, { status: "skipped", finishedAt: now(), detail }),
  fail: (id, key, detail = null) => IncidentModel.setStep(id, key, { status: "failed", finishedAt: now(), detail }),
};
