import cors from "cors";
import express from "express";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { dataDir } from "./lib/store.js";
import { contentRouter } from "./routes/content.js";
import {
  corsOptions,
  hostGuard,
  rateLimit,
  requireAppToken,
  resolveAppToken,
} from "./security.js";

const app = express();
const appToken = resolveAppToken(dataDir);
app.use(hostGuard);
app.use(cors(corsOptions));
app.use(express.json());

app.get("/api/health", (_req, res) => {
  res.json({ data: { ok: true } });
});
app.use("/api", rateLimit());
app.use("/api", requireAppToken(appToken));
app.use("/api", contentRouter);

app.use(
  (
    err: Error,
    _req: express.Request,
    res: express.Response,
    _next: express.NextFunction,
  ) => {
    console.error(err);
    res.status(500).json({
      error: {
        code: "INTERNAL_ERROR",
        message: "サーバーでエラーが発生しました",
        details: null,
      },
    });
  },
);

const dashboardDist = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  "../../dashboard/dist",
);
app.use(express.static(dashboardDist));
app.get("*", (_req, res) => {
  res.sendFile(path.join(dashboardDist, "index.html"), (err) => {
    if (err) res.status(404).json({ error: { code: "NOT_FOUND", message: "画面がまだ用意できていません", details: null } });
  });
});

const port = Number(process.env.PORT ?? 4006);
app.listen(port, "127.0.0.1", () => {
  console.log(`content-planner server: http://127.0.0.1:${port}`);
  console.log(`ログイン用トークン: ${appToken}`);
});
