// Express middleware: anonymous client identity, uploads, rate limiting, errors.
import multer from "multer";
import { rateLimit } from "express-rate-limit";
import { env } from "../config/env.js";

// There is no login system. Each browser generates a random ID (localStorage) and sends it
// as X-Client-Id. Records are scoped to that ID so users only see/delete their own records.
// This is NOT authentication - see README "Security notes".
const CLIENT_ID_RE = /^[a-zA-Z0-9-]{8,64}$/;
export function clientId(req, res, next) {
  const id = req.get("X-Client-Id");
  if (!id || !CLIENT_ID_RE.test(id)) {
    return res.status(400).json({ error: "Missing or invalid X-Client-Id header" });
  }
  req.clientId = id;
  next();
}

// Uploads are kept in memory only (no local disk) - works on ephemeral hosts like Render.
const memory = multer.memoryStorage();

export const uploadLog = multer({
  storage: memory,
  limits: { fileSize: 2 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/\.(log|txt)$/i.test(file.originalname)) return cb(null, true);
    cb(Object.assign(new Error("Only .log and .txt files are allowed"), { status: 400 }));
  },
}).single("logFile");

export const uploadDoc = multer({
  storage: memory,
  limits: { fileSize: 10 * 1024 * 1024 },
  fileFilter: (req, file, cb) => {
    if (/\.(pdf|txt|md)$/i.test(file.originalname)) return cb(null, true);
    cb(Object.assign(new Error("Only .pdf, .txt and .md files are allowed"), { status: 400 }));
  },
}).single("file");

// Limits expensive operations (LLM + embeddings) per IP to protect free-tier quotas
export const expensiveLimiter = rateLimit({
  windowMs: 60 * 60 * 1000,
  limit: env.rateLimitPerHour,
  standardHeaders: "draft-7",
  legacyHeaders: false,
  message: { error: `Rate limit reached (${env.rateLimitPerHour} requests/hour). Please try again later.` },
});

export function notFound(req, res) {
  res.status(404).json({ error: `Route not found: ${req.method} ${req.originalUrl}` });
}

// eslint-disable-next-line no-unused-vars
export function errorHandler(err, req, res, next) {
  let status = err.status || err.statusCode || 500;
  if (err instanceof multer.MulterError) status = 400;
  if (err.name === "ZodError") status = 400;
  if (status >= 500) console.error("[error]", err);
  res.status(status).json({
    error: err.name === "ZodError" ? "Invalid request" : err.message || "Internal server error",
    ...(err.name === "ZodError" ? { details: err.issues } : {}),
  });
}
