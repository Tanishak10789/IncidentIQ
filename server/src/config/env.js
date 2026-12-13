// Central place for environment configuration and feature flags.
// Every optional integration has a clear "enabled" flag so the app can run
// with zero external services (rule-based mode) and gain features as keys are added.
import dotenv from "dotenv";

dotenv.config({ quiet: true });

const clean = (v) => (typeof v === "string" ? v.trim() : "");

export const env = {
  nodeEnv: clean(process.env.NODE_ENV) || "development",
  port: Number(process.env.PORT) || 5000,

  // Comma-separated list of allowed browser origins (local + deployed frontend)
  clientUrls: (clean(process.env.CLIENT_URL) || "http://localhost:5173")
    .split(",")
    .map((s) => s.trim().replace(/\/$/, ""))
    .filter(Boolean),

  mongoUri: clean(process.env.MONGODB_URI),
  mongoDbName: clean(process.env.MONGODB_DB) || "incidentiq",

  llmProvider: (clean(process.env.LLM_PROVIDER) || "groq").toLowerCase(),
  groqApiKey: clean(process.env.GROQ_API_KEY),
  groqModel: clean(process.env.GROQ_MODEL) || "openai/gpt-oss-20b",
  googleApiKey: clean(process.env.GOOGLE_API_KEY),
  geminiChatModel: clean(process.env.GEMINI_CHAT_MODEL) || "gemini-2.5-flash",
  geminiEmbeddingModel: clean(process.env.GEMINI_EMBEDDING_MODEL) || "gemini-embedding-001",

  qdrantUrl: clean(process.env.QDRANT_URL),
  qdrantApiKey: clean(process.env.QDRANT_API_KEY),
  qdrantCollection: clean(process.env.QDRANT_COLLECTION) || "incidentiq_knowledge",

  // Protects your free-tier credits when the app is public
  rateLimitPerHour: Number(process.env.RATE_LIMIT_PER_HOUR) || 30,
};

export const features = {
  get mongo() {
    return Boolean(env.mongoUri);
  },
  get llm() {
    if (env.llmProvider === "gemini") return Boolean(env.googleApiKey);
    return Boolean(env.groqApiKey);
  },
  // Vector RAG needs both Gemini embeddings and a Qdrant URL
  get vectorRag() {
    return Boolean(env.googleApiKey && env.qdrantUrl);
  },
};

export const isProduction = env.nodeEnv === "production";

export function describeConfig() {
  return {
    persistence: features.mongo ? "mongodb" : "in-memory (data is lost on restart)",
    llm: features.llm
      ? `${env.llmProvider === "gemini" ? "gemini:" + env.geminiChatModel : "groq:" + env.groqModel}`
      : "disabled (rule-based investigation)",
    rag: features.vectorRag ? `qdrant:${env.qdrantCollection} + gemini embeddings` : "keyword search fallback",
  };
}
