import { Router } from "express";
import { clientId, uploadLog, uploadDoc, expensiveLimiter } from "../middleware/index.js";
import * as inv from "../controllers/investigationController.js";
import * as dash from "../controllers/dashboardController.js";
import * as kb from "../controllers/knowledgeController.js";
import * as sys from "../controllers/systemController.js";

const router = Router();

// Public
router.get("/health", sys.health);

// Everything below needs the anonymous browser id
router.use(clientId);

router.get("/dashboard/stats", dash.getStats);
router.post("/demo/seed", dash.seedDemoData);
router.delete("/demo", dash.clearDemoData);

router.post("/investigations", expensiveLimiter, uploadLog, inv.createInvestigation);
router.get("/investigations", inv.listInvestigations);
router.get("/investigations/:id", inv.getInvestigation);
router.post("/investigations/:id/approval", inv.submitApproval);
router.patch("/investigations/:id/resolve", inv.resolveInvestigation);
router.delete("/investigations/:id", inv.deleteInvestigation);

router.get("/knowledge/documents", kb.listDocuments);
router.post("/knowledge/upload", expensiveLimiter, uploadDoc, kb.uploadDocument);
router.post("/knowledge/seed", kb.seedKnowledge);
router.post("/knowledge/search", kb.searchKnowledge);
router.delete("/knowledge/documents/:id", kb.deleteDocument);

router.get("/mcp/tools", sys.getMcpTools);
router.post("/mcp/call", sys.callMcp);

router.get("/evaluation/cases", sys.evaluationCases);
router.get("/evaluation/latest", sys.evaluationLatest);
router.post("/evaluation/run", sys.evaluationRun);

export default router;
