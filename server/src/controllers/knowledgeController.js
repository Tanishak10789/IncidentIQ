import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { z } from "zod";
import { DocumentModel } from "../models/documentModel.js";
import { ingestDocument } from "../rag/ingest.js";
import { retrieve, invalidateKeywordCache } from "../rag/retriever.js";
import { deleteDocumentVectors } from "../rag/vectorStore.js";
import { features } from "../config/env.js";

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const SEED_DIR = path.resolve(__dirname, "../../knowledge-seed");

export async function listDocuments(req, res) {
  const docs = await DocumentModel.list();
  res.json({
    mode: features.vectorRag ? "qdrant-vector" : "keyword-bm25",
    documents: docs.map((d) => ({ ...d, canDelete: d.ownerId === req.clientId })),
  });
}

export async function uploadDocument(req, res) {
  if (!req.file) return res.status(400).json({ error: "Attach a PDF, TXT or MD file in the 'file' field" });
  const result = await ingestDocument({
    buffer: req.file.buffer,
    fileName: req.file.originalname,
    mimeType: req.file.mimetype,
    ownerId: req.clientId,
  });
  res.status(result.status === "failed" ? 422 : 201).json(result);
}

// Index the built-in runbooks shipped in server/knowledge-seed (skips ones already indexed)
export async function seedKnowledge(req, res) {
  const files = (await fs.readdir(SEED_DIR)).filter((f) => /\.(txt|md|pdf)$/i.test(f));
  const results = [];
  for (const f of files) {
    const existing = await DocumentModel.findByName(f);
    if (existing && existing.status === "indexed") {
      results.push({ name: f, status: "already indexed" });
      continue;
    }
    if (existing) await DocumentModel.remove(existing._id);
    const buffer = await fs.readFile(path.join(SEED_DIR, f));
    const r = await ingestDocument({ buffer, fileName: f, mimeType: "text/plain", ownerId: "system", builtIn: true });
    results.push({ name: f, status: r.status, chunks: r.chunkCount, error: r.error });
  }
  res.json({ results });
}

const searchSchema = z.object({ query: z.string().min(2).max(500), k: z.coerce.number().int().min(1).max(8).default(4) });

export async function searchKnowledge(req, res) {
  const { query, k } = searchSchema.parse(req.body || {});
  res.json(await retrieve(query, k));
}

export async function deleteDocument(req, res) {
  const doc = await DocumentModel.findById(req.params.id);
  if (!doc) return res.status(404).json({ error: "Document not found" });
  if (doc.ownerId !== req.clientId) return res.status(403).json({ error: "You can only delete documents you uploaded" });
  if (doc.vectorStore === "qdrant") await deleteDocumentVectors(doc._id);
  await DocumentModel.remove(doc._id);
  invalidateKeywordCache();
  res.json({ deleted: true });
}
