// Qdrant + Gemini embeddings. Creates the collection automatically on first use
// (no manual setup in the Qdrant dashboard needed).
import { GoogleGenerativeAIEmbeddings } from "@langchain/google-genai";
import { QdrantVectorStore } from "@langchain/qdrant";
import { QdrantClient } from "@qdrant/js-client-rest";
import { env, features } from "../config/env.js";

let embeddings = null;
let qdrant = null;
let store = null;
let initPromise = null;
let lastError = null;

export function getEmbeddings() {
  if (!embeddings) {
    embeddings = new GoogleGenerativeAIEmbeddings({
      model: env.geminiEmbeddingModel,
      apiKey: env.googleApiKey,
    });
  }
  return embeddings;
}

function getQdrantClient() {
  if (!qdrant) {
    qdrant = new QdrantClient({
      url: env.qdrantUrl,
      apiKey: env.qdrantApiKey || undefined,
      checkCompatibility: false,
    });
  }
  return qdrant;
}

async function ensureCollection() {
  const client = getQdrantClient();
  const { exists } = await client.collectionExists(env.qdrantCollection);
  if (!exists) {
    // Detect the embedding dimension with one probe call instead of hardcoding it
    const probe = await getEmbeddings().embedQuery("dimension probe");
    await client.createCollection(env.qdrantCollection, {
      vectors: { size: probe.length, distance: "Cosine" },
    });
    console.log(`[rag] Created Qdrant collection "${env.qdrantCollection}" (dim=${probe.length})`);
  }
  // Payload index so we can delete a document's vectors by filter (required on Qdrant Cloud strict mode)
  await client
    .createPayloadIndex(env.qdrantCollection, { field_name: "metadata.documentId", field_schema: "keyword", wait: true })
    .catch(() => {});
}

export async function getVectorStore() {
  if (!features.vectorRag) return null;
  if (store) return store;
  if (!initPromise) {
    initPromise = (async () => {
      await ensureCollection();
      store = new QdrantVectorStore(getEmbeddings(), {
        client: getQdrantClient(),
        collectionName: env.qdrantCollection,
      });
      lastError = null;
      return store;
    })().catch((err) => {
      lastError = err.message;
      initPromise = null;
      throw err;
    });
  }
  return initPromise;
}

export async function deleteDocumentVectors(documentId) {
  if (!features.vectorRag) return;
  await getVectorStore();
  await getQdrantClient().delete(env.qdrantCollection, {
    wait: true,
    filter: { must: [{ key: "metadata.documentId", match: { value: documentId } }] },
  });
}

export async function qdrantHealth() {
  if (!features.vectorRag) return { status: "disabled", mode: "keyword fallback" };
  try {
    await getQdrantClient().getCollections();
    return { status: "ok", collection: env.qdrantCollection };
  } catch (err) {
    return { status: "error", error: err.message || lastError };
  }
}
