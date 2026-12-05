import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoicesRouter } from './routes/invoices.js';
import { settingsRouter } from './routes/settings.js';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { corsOptions, getAppToken, hostCheck, rateLimit, requireToken } from './lib/security.js';

export const app = express();
app.use(hostCheck);
app.use(express.json());
app.use(cors(corsOptions));
// The health check stays open so local tooling can probe liveness; every
// other /api route requires the app token.
app.get('/api/health', (_req, res) => { res.json({ data: { ok: true } }); });
app.use('/api', rateLimit, requireToken);
app.use('/api/invoices', invoicesRouter);
app.use('/api/settings', settingsRouter);
app.use('/api', notFound);

const dashboardDist = join(dirname(fileURLToPath(import.meta.url)), '../../dashboard/dist');
if (existsSync(dashboardDist)) {
  app.use(express.static(dashboardDist));
  app.get('*', (_req, res) => { res.sendFile(join(dashboardDist, 'index.html')); });
}
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4001);
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // Local-only: listen on the loopback address. The token is printed on its
  // own line (never inside a URL) for the user to paste into the dashboard.
  app.listen(port, '127.0.0.1', () => {
    console.log(`invoice-tailor server on http://127.0.0.1:${port}`);
    console.log(`ログイン用トークン: ${getAppToken()}`);
  });
}
