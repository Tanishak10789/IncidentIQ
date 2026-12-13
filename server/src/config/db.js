// Database connection: MongoDB when MONGODB_URI is set, otherwise an in-memory store.
// Also creates the LangGraph checkpointer (MongoDBSaver or MemorySaver) so that
// interrupted investigations can be resumed after human approval.
import { MongoClient } from "mongodb";
import { MongoDBSaver } from "@langchain/langgraph-checkpoint-mongodb";
import { MemorySaver } from "@langchain/langgraph";
import { env, features } from "./env.js";
import { MemoryCollection } from "./memoryCollection.js";

const state = {
  client: null,
  db: null,
  mode: "memory",
  memory: new Map(),
  checkpointer: null,
  error: null,
};

export async function connectDatabase() {
  if (!features.mongo) {
    state.mode = "memory";
    state.checkpointer = new MemorySaver();
    console.warn("[db] MONGODB_URI not set -> using in-memory storage (data is lost on restart)");
    return state;
  }
  try {
    state.client = new MongoClient(env.mongoUri, { serverSelectionTimeoutMS: 10000 });
    await state.client.connect();
    state.db = state.client.db(env.mongoDbName);
    await state.db.command({ ping: 1 });
    state.mode = "mongodb";

    state.checkpointer = new MongoDBSaver({ client: state.client, dbName: env.mongoDbName });
    if (typeof state.checkpointer.setup === "function") await state.checkpointer.setup();

    await state.db.collection("incidents").createIndex({ ownerId: 1, createdAt: -1 });
    await state.db.collection("chunks").createIndex({ documentId: 1 });
    console.log(`[db] Connected to MongoDB database "${env.mongoDbName}"`);
  } catch (err) {
    // Fail loudly: silently falling back would hide a misconfigured production database
    state.error = err.message;
    throw new Error(`MongoDB connection failed: ${err.message}`);
  }
  return state;
}

export function collection(name) {
  if (state.mode === "mongodb") return state.db.collection(name);
  if (!state.memory.has(name)) state.memory.set(name, new MemoryCollection());
  return state.memory.get(name);
}

export function getCheckpointer() {
  if (!state.checkpointer) state.checkpointer = new MemorySaver();
  return state.checkpointer;
}

export async function dbHealth() {
  if (state.mode !== "mongodb") return { status: "ok", mode: "memory" };
  try {
    await state.db.command({ ping: 1 });
    return { status: "ok", mode: "mongodb" };
  } catch (err) {
    return { status: "error", mode: "mongodb", error: err.message };
  }
}

export async function closeDatabase() {
  if (state.client) await state.client.close();
}
