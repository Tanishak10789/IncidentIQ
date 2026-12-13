// The LangGraph workflow:
// START -> log_analyzer -> incident_classifier -> knowledge_retriever -> investigation_agent
//       -> (conditional) -> human_approval [interrupt] -> (conditional) -> report_generator -> END
import { StateGraph, START, END } from "@langchain/langgraph";
import { InvestigationState } from "./state.js";
import {
  logAnalyzerNode,
  classifierNode,
  knowledgeRetrieverNode,
  investigationAgentNode,
  routeAfterInvestigation,
  humanApprovalNode,
  routeAfterApproval,
  reportGeneratorNode,
} from "./nodes.js";
import { getCheckpointer } from "../config/db.js";

let compiled = null;

export function buildGraph(checkpointer) {
  return new StateGraph(InvestigationState)
    .addNode("log_analyzer", logAnalyzerNode)
    .addNode("incident_classifier", classifierNode)
    .addNode("knowledge_retriever", knowledgeRetrieverNode)
    .addNode("investigation_agent", investigationAgentNode)
    .addNode("human_approval", humanApprovalNode)
    .addNode("report_generator", reportGeneratorNode)
    .addEdge(START, "log_analyzer")
    .addEdge("log_analyzer", "incident_classifier")
    .addEdge("incident_classifier", "knowledge_retriever")
    .addEdge("knowledge_retriever", "investigation_agent")
    .addConditionalEdges("investigation_agent", routeAfterInvestigation, ["human_approval", END])
    .addConditionalEdges("human_approval", routeAfterApproval, ["report_generator", END])
    .addEdge("report_generator", END)
    .compile({ checkpointer });
}

export function getGraph() {
  if (!compiled) compiled = buildGraph(getCheckpointer());
  return compiled;
}
