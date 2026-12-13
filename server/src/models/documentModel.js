// Knowledge-base documents and their text chunks.
// Original files are NOT stored (no local disk dependency); only extracted text chunks are persisted.
import { randomUUID } from "node:crypto";
import { collection } from "../config/db.js";

const docs = () => collection("documents");
const chunks = () => collection("chunks");

export const DocumentModel = {
  async create({ name, mimeType, size, ownerId, builtIn = false }) {
    const doc = {
      _id: randomUUID(),
      name,
      mimeType,
      size,
      ownerId,
      builtIn,
      status: "processing",
      chunkCount: 0,
      vectorStore: null,
      error: null,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
    };
    await docs().insertOne(doc);
    return doc;
  },
  async update(id, fields) {
    await docs().updateOne({ _id: id }, { $set: { ...fields, updatedAt: new Date().toISOString() } });
  },
  findById: (id) => docs().findOne({ _id: id }),
  findByName: (name) => docs().findOne({ name }),
  list: () => docs().find({}).sort({ createdAt: -1 }).limit(200).toArray(),
  count: (filter = {}) => docs().countDocuments(filter),
  async remove(id) {
    await chunks().deleteMany({ documentId: id });
    await docs().deleteOne({ _id: id });
  },
  async saveChunks(documentId, docName, texts) {
    const rows = texts.map((text, index) => ({ _id: randomUUID(), documentId, docName, index, text }));
    if (rows.length) await chunks().insertMany(rows);
    return rows;
  },
  allChunks: () => chunks().find({}).limit(20000).toArray(),
};
