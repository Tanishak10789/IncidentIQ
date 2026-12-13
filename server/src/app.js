// Builds the Express application (no network listening here - see index.js).
import express from "express";
import cors from "cors";
import { env } from "./config/env.js";
import routes from "./routes/index.js";
import { notFound, errorHandler } from "./middleware/index.js";

export function createApp() {
  const app = express();
  app.set("trust proxy", 1); // Render/Vercel sit behind a proxy: needed for correct client IPs in rate limiting
  app.disable("x-powered-by");

  app.use(
    cors({
      origin(origin, cb) {
        // Allow non-browser tools (curl, health checks) and configured frontends
        if (!origin || env.clientUrls.includes(origin.replace(/\/$/, ""))) return cb(null, true);
        cb(Object.assign(new Error(`CORS: origin ${origin} is not allowed. Add it to CLIENT_URL.`), { status: 403 }));
      },
      allowedHeaders: ["Content-Type", "X-Client-Id"],
      methods: ["GET", "POST", "PATCH", "DELETE", "OPTIONS"],
    })
  );
  app.use(express.json({ limit: "3mb" }));

  app.get("/", (req, res) => res.json({ name: "IncidentIQ API", docs: "/api/health" }));
  app.use("/api", routes);
  app.use(notFound);
  app.use(errorHandler);
  return app;
}
