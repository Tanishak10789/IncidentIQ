// Runs the deterministic part of the pipeline (analysis, classification, severity, retrieval,
// grounding check) over the 10 test cases. Uses NO LLM calls, so it costs nothing to run.
import { TEST_CASES } from "./testCases.js";
import { analyzeLogs, groupErrors, verifyEvidence } from "../lib/logParser.js";
import { classifyIncident } from "../lib/classifier.js";
import { calculateSeverity, SEVERITY_LEVELS } from "../lib/severity.js";
import { retrieve } from "../rag/retriever.js";
import { buildRetrievalQuery } from "../agents/nodes.js";

let lastRun = null;

export async function runEvaluation() {
  const started = Date.now();
  const results = [];
  let retrievalMethod = "none";

  for (const tc of TEST_CASES) {
    const analysis = analyzeLogs(tc.logs);
    const groups = groupErrors(analysis.errorLines);
    const classification = classifyIncident(analysis, groups);
    const severity = calculateSeverity({ analysis, category: classification.category });

    let retrievedDocs = [];
    let retrievalHit = null;
    if (tc.expectedDoc) {
      const query = buildRetrievalQuery({ question: "", classification, analysis, groups });
      const r = await retrieve(query, 3);
      retrievalMethod = r.method;
      retrievedDocs = [...new Set(r.results.map((x) => x.docName))];
      retrievalHit = retrievedDocs.includes(tc.expectedDoc);
    }

    // Grounding checker: real error lines must verify, the fabricated claim must NOT verify
    const realEvidence = groups.slice(0, 3).map((g) => g.sample.slice(0, 150));
    const realVerified = realEvidence.filter((e) => verifyEvidence(e, tc.logs).verified).length;
    const fabricatedRejected = !verifyEvidence(tc.fabricatedClaim, tc.logs).verified;

    const sevDiff = Math.abs(SEVERITY_LEVELS.indexOf(severity.level) - SEVERITY_LEVELS.indexOf(tc.expectedSeverity));
    results.push({
      id: tc.id,
      name: tc.name,
      expectedCategory: tc.expectedCategory,
      predictedCategory: classification.category,
      categoryCorrect: classification.category === tc.expectedCategory,
      expectedSeverity: tc.expectedSeverity,
      predictedSeverity: severity.level,
      severityScore: severity.score,
      severityExact: sevDiff === 0,
      severityWithinOne: sevDiff <= 1,
      expectedDoc: tc.expectedDoc,
      retrievedDocs,
      retrievalHit,
      groundingRealVerified: `${realVerified}/${realEvidence.length}`,
      groundingFabricatedRejected: fabricatedRejected,
      groundingCorrect: realVerified === realEvidence.length && fabricatedRejected,
    });
  }

  const pct = (n, d) => (d ? Math.round((n / d) * 100) : null);
  const retrievalCases = results.filter((r) => r.retrievalHit !== null);
  lastRun = {
    disclaimer:
      "Small development evaluation (10 hand-written cases) of the deterministic pipeline. Not a production benchmark. LLM output is not scored here to avoid API cost.",
    ranAt: new Date().toISOString(),
    durationMs: Date.now() - started,
    retrievalMethod,
    metrics: {
      cases: results.length,
      classificationAccuracy: pct(results.filter((r) => r.categoryCorrect).length, results.length),
      severityExactAccuracy: pct(results.filter((r) => r.severityExact).length, results.length),
      severityWithinOneLevel: pct(results.filter((r) => r.severityWithinOne).length, results.length),
      retrievalHitRateAt3: pct(retrievalCases.filter((r) => r.retrievalHit).length, retrievalCases.length),
      groundingCheckerAccuracy: pct(results.filter((r) => r.groundingCorrect).length, results.length),
    },
    results,
  };
  return lastRun;
}

export const getLastEvaluation = () => lastRun;
export const getTestCases = () => TEST_CASES.map(({ logs, ...rest }) => ({ ...rest, logPreview: logs.split("\n").slice(0, 3).join("\n") }));
