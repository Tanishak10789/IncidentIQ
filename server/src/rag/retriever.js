// Unified retrieval: Qdrant similarity search when configured, BM25 keyword search otherwise
// (or when the vector call fails). Each result says which method produced it.
import { features } from "../config/env.js";
import { DocumentModel } from "../models/documentModel.js";
import { getVectorStore } from "./vectorStore.js";
import { bm25Search } from "./keywordIndex.js";

let chunkCache = null;
export function invalidateKeywordCache() {
  chunkCache = null;
}

async function keywordSearch(query, k) {
  if (!chunkCache) chunkCache = await DocumentModel.allChunks();
  return bm25Search(chunkCache, query, k).map(({ chunk, score }) => ({
    docName: chunk.docName,
    documentId: chunk.documentId,
    chunkIndex: chunk.index,
    score: +score.toFixed(3),
    content: chunk.text,
    method: "keyword-bm25",
  }));
}

export async function retrieve(query, k = 4) {
  if (!query || !query.trim()) return { results: [], method: "none" };
  if (features.vectorRag) {
    try {
      const store = await getVectorStore();
      const hits = await store.similaritySearchWithScore(query, k);
      return {
        method: "qdrant-vector",
        results: hits.map(([doc, score]) => ({
          docName: doc.metadata?.docName,
          documentId: doc.metadata?.documentId,
          chunkIndex: doc.metadata?.chunkIndex,
          score: +Number(score).toFixed(3),
          content: doc.pageContent,
          method: "qdrant-vector",
        })),
      };
    } catch (err) {
      console.warn("[rag] Vector search failed, using keyword fallback:", err.message);
      return { method: "keyword-bm25 (vector search failed)", warning: err.message, results: await keywordSearch(query, k) };
    }
  }
  return { method: "keyword-bm25", results: await keywordSearch(query, k) };
}
