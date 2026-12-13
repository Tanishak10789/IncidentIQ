import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeLogs, groupErrors, signatureOf, verifyEvidence } from "../src/lib/logParser.js";
import { classifyIncident } from "../src/lib/classifier.js";
import { calculateSeverity, reconcileSeverity } from "../src/lib/severity.js";

const LOGS = `2026-01-01T10:00:01Z ERROR MongoServerSelectionError: connection timed out
2026-01-01T10:00:01Z INFO POST /api/users returned 500
2026-01-01T10:00:02Z ERROR Database connection failed`;

test("analyzeLogs extracts errors, status codes and endpoints", () => {
  const a = analyzeLogs(LOGS);
  assert.equal(a.errorCount, 3);
  assert.deepEqual(a.statusCodes, { 500: 1 });
  assert.equal(a.topEndpoints[0].name, "POST /api/users");
  assert.equal(a.topErrorTypes[0].name, "MongoServerSelectionError");
});

test("signatures normalise ids so similar errors group", () => {
  assert.equal(signatureOf("GET /api/orders/123 returned 500 in 31ms"), signatureOf("GET /api/orders/987 returned 500 in 12ms"));
  const g = groupErrors(analyzeLogs("ERROR timeout after 100ms\nERROR timeout after 250ms").errorLines);
  assert.equal(g.length, 1);
  assert.equal(g[0].count, 2);
});

test("example incident is Database / HIGH", () => {
  const a = analyzeLogs(LOGS);
  const c = classifyIncident(a, groupErrors(a.errorLines));
  assert.equal(c.category, "Database");
  assert.equal(calculateSeverity({ analysis: a, category: c.category }).level, "HIGH");
});

test("evidence grounding", () => {
  assert.equal(verifyEvidence("connection timed out", LOGS).verified, true);
  assert.equal(verifyEvidence("disk is full on node 3", LOGS).verified, false);
});

test("AI can only move severity by one level", () => {
  assert.equal(reconcileSeverity("HIGH", "CRITICAL", "x").final, "CRITICAL");
  assert.equal(reconcileSeverity("LOW", "CRITICAL", "x").final, "LOW");
});
