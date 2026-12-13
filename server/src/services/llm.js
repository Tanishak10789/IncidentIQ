// LLM factory. Groq (ChatGroq) is the primary, low-cost provider; Gemini is optional.
// Returns null when no key is configured -> the agent runs in rule-based mode.
import { ChatGroq } from "@langchain/groq";
import { ChatGoogleGenerativeAI } from "@langchain/google-genai";
import { env, features } from "../config/env.js";

let override = null; // used by tests to inject a fake model

export function setChatModelOverride(model) {
  override = model;
}

export function getChatModel() {
  if (override) return override;
  if (!features.llm) return null;
  if (env.llmProvider === "gemini") {
    return new ChatGoogleGenerativeAI({
      model: env.geminiChatModel,
      apiKey: env.googleApiKey,
      temperature: 0,
      maxOutputTokens: 1200,
      maxRetries: 1,
    });
  }
  return new ChatGroq({
    model: env.groqModel,
    apiKey: env.groqApiKey,
    temperature: 0,
    maxTokens: 1200,
    maxRetries: 1,
  });
}

export function llmLabel() {
  if (override) return "test-model";
  if (!features.llm) return "rule-based (no LLM key configured)";
  return env.llmProvider === "gemini" ? `gemini:${env.geminiChatModel}` : `groq:${env.groqModel}`;
}

// Pull the first JSON object out of a model response (handles ```json fences and chatter)
export function extractJson(content) {
  const text = Array.isArray(content) ? content.map((c) => c.text || "").join("") : String(content || "");
  const fenced = text.match(/```(?:json)?\s*([\s\S]*?)```/);
  const candidate = fenced ? fenced[1] : text;
  const start = candidate.indexOf("{");
  const end = candidate.lastIndexOf("}");
  if (start === -1 || end <= start) throw new Error("No JSON object found in model response");
  return JSON.parse(candidate.slice(start, end + 1));
}
