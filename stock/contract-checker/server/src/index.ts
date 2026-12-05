import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { checksRouter } from './routes/checks.js';
import { standardsRouter } from './routes/standards.js';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { dataDir } from './lib/store.js';
import {
  corsOptions,
  hostGuard,
  rateLimit,
  requireAppToken,
  resolveAppToken,
} from './security.js';

export const app = express();
const appToken = resolveAppToken(dataDir);
app.use(hostGuard);
app.use(cors(corsOptions));
app.use(express.json());
app.use('/api', rateLimit());
app.use('/api', requireAppToken(appToken));
app.use('/api/checks', checksRouter);
app.use('/api/standards', standardsRouter);
app.get('/api/health', (_req, res) => { res.json({ data: { ok: true } }); });
app.use('/api', notFound);

const dashboardDist = join(dirname(fileURLToPath(import.meta.url)), '../../dashboard/dist');
if (existsSync(dashboardDist)) {
  app.use(express.static(dashboardDist));
  app.get('*', (_req, res) => { res.sendFile(join(dashboardDist, 'index.html')); });
}

app.use(errorHandler);

const port = Number(process.env.PORT ?? 4005);
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  app.listen(port, '127.0.0.1', () => {
    console.log(`contract-checker server: http://127.0.0.1:${port}`);
    console.log(`ログイン用トークン: ${appToken}`);
  });
}
