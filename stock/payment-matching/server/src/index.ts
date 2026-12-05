import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { matchingRouter } from './routes/matching.js';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { corsOptions, getAppToken, hostCheck, rateLimit, requireToken } from './lib/security.js';

export const app = express();
app.use(hostCheck);
app.use(express.json({ limit: '4mb' }));
app.use(cors(corsOptions));
// The health check stays open so local tooling can probe liveness; every
// other /api route requires the app token.
app.get('/api/health', (_req, res) => { res.json({ data: { ok: true } }); });
app.use('/api', rateLimit, requireToken);
app.use('/api', matchingRouter);
app.use('/api', notFound);

const dashboardDist = join(dirname(fileURLToPath(import.meta.url)), '../../dashboard/dist');
if (existsSync(dashboardDist)) {
  app.use(express.static(dashboardDist));
  app.get('*', (_req, res) => { res.sendFile(join(dashboardDist, 'index.html')); });
}
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4008);
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // Local-only: listen on the loopback address. The token itself is printed
  // (never inside a URL, where it would leak through history and logs); the
  // user types it into the token form the dashboard shows.
  app.listen(port, '127.0.0.1', () => {
    console.log('payment-matching server on http://127.0.0.1:' + String(port));
    console.log('ログイン用トークン: ' + getAppToken());
  });
}
