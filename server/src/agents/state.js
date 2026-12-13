// LangGraph state for one investigation (same StateSchema + Zod pattern as the course, level 3).
// Every node reads from and writes to this state; the checkpointer persists it between
// the interrupt (human approval) and the resume call.
import { StateSchema } from "@langchain/langgraph";
import { z } from "zod";

export const InvestigationState = new StateSchema({
  incidentId: z.string(),
  logs: z.string(),
  question: z.string().default(""),

  analysis: z.any().optional(), // output of analyze_logs
  groups: z.array(z.any()).optional(), // output of group_errors
  classification: z.any().optional(), // rule-based category
  severity: z.any().optional(), // rule-based severity (+ AI reconciliation)
  retrieval: z.any().optional(), // RAG results { method, results[] }
  toolCalls: z.array(z.any()).optional(), // log of every tool call made by the agent
  investigation: z.any().optional(), // hypotheses, evidence, recommendations
  approval: z.any().optional(), // { decision, comment, reviewer, decidedAt }
  report: z.any().optional(), // final report (only after approval)
});
