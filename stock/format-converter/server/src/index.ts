import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { rulesRouter } from './routes/rules.js';
import { convertRouter } from './routes/convert.js';
import { samplesRouter } from './routes/samples.js';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { corsOptions, getAppToken, hostCheck, rateLimit, requireToken } from './lib/security.js';

export const app = express();
app.use(hostCheck);
app.use(express.json({ limit: '5mb' }));
app.use(cors(corsOptions));
// The health check stays open so local tooling can probe liveness; every
// other /api route requires the app token.
app.get('/api/health', (_req, res) => { res.json({ data: { ok: true } }); });
app.use('/api', rateLimit, requireToken);
app.use('/api/rules', rulesRouter);
app.use('/api/convert', convertRouter);
app.use('/api/samples', samplesRouter);
app.use('/api', notFound);

const dashboardDist = join(dirname(fileURLToPath(import.meta.url)), '../../dashboard/dist');
if (existsSync(dashboardDist)) {
  app.use(express.static(dashboardDist));
  app.get('*', (_req, res) => { res.sendFile(join(dashboardDist, 'index.html')); });
}
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4010);
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // Local-only: listen on the loopback address. The token is printed on its
  // own line, never inside a URL, so it cannot leak via browser history.
  app.listen(port, '127.0.0.1', () => {
    console.log(`format-converter server on http://127.0.0.1:${port}/`);
    console.log(`ログイン用トークン: ${getAppToken()}`);
  });
}
