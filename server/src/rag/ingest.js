// Document ingestion: extract text (PDF/TXT/MD) -> split into chunks -> store chunks
// -> embed + upsert into Qdrant (when configured).
import { PDFParse } from "pdf-parse";
import { RecursiveCharacterTextSplitter } from "@langchain/textsplitters";
import { Document } from "@langchain/core/documents";
import { DocumentModel } from "../models/documentModel.js";
import { getVectorStore } from "./vectorStore.js";
import { features } from "../config/env.js";
import { invalidateKeywordCache } from "./retriever.js";

export async function extractText(buffer, fileName) {
  const lower = fileName.toLowerCase();
  if (lower.endsWith(".pdf")) {
    const parser = new PDFParse({ data: new Uint8Array(buffer) });
    try {
      const result = await parser.getText();
      return result.text;
    } finally {
      await parser.destroy?.();
    }
  }
  return buffer.toString("utf8");
}

const splitter = new RecursiveCharacterTextSplitter({ chunkSize: 1000, chunkOverlap: 150 });

export async function ingestDocument({ buffer, fileName, mimeType, ownerId, builtIn = false }) {
  const record = await DocumentModel.create({ name: fileName, mimeType, size: buffer.length, ownerId, builtIn });
  try {
    const text = (await extractText(buffer, fileName)).replace(/\u0000/g, "").trim();
    if (text.length < 20) throw new Error("No extractable text found (scanned PDFs without OCR are not supported)");

    const pieces = (await splitter.splitText(text)).slice(0, 2000);
    await DocumentModel.saveChunks(record._id, fileName, pieces);
    invalidateKeywordCache();

    let vectorStore = "keyword";
    if (features.vectorRag) {
      const store = await getVectorStore();
      const lcDocs = pieces.map(
        (pageContent, i) => new Document({ pageContent, metadata: { documentId: record._id, docName: fileName, chunkIndex: i } })
      );
      // Batch to stay within embedding API request limits
      for (let i = 0; i < lcDocs.length; i += 50) await store.addDocuments(lcDocs.slice(i, i + 50));
      vectorStore = "qdrant";
    }
    await DocumentModel.update(record._id, { status: "indexed", chunkCount: pieces.length, vectorStore, error: null });
    return { ...record, status: "indexed", chunkCount: pieces.length, vectorStore };
  } catch (err) {
    // Chunks may already be saved: keyword search still works even if embedding failed
    const chunkCount = (await DocumentModel.allChunks()).filter((c) => c.documentId === record._id).length;
    await DocumentModel.update(record._id, {
      status: chunkCount ? "keyword_only" : "failed",
      chunkCount,
      vectorStore: chunkCount ? "keyword" : null,
      error: err.message,
    });
    return { ...record, status: chunkCount ? "keyword_only" : "failed", chunkCount, error: err.message };
  }
}
