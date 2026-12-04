import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { invoicesRouter } from './routes/invoices.js';
import { settingsRouter } from './routes/settings.js';
import { errorHandler, notFound } from './middleware/error-handler.js';

export const app = express();
app.use(express.json());
app.use(cors());
app.use('/api/invoices', invoicesRouter);
app.use('/api/settings', settingsRouter);
app.get('/api/health', (_req, res) => { res.json({ data: { ok: true } }); });
app.use('/api', notFound);

const dashboardDist = join(dirname(fileURLToPath(import.meta.url)), '../../dashboard/dist');
if (existsSync(dashboardDist)) {
  app.use(express.static(dashboardDist));
  app.get('*', (_req, res) => { res.sendFile(join(dashboardDist, 'index.html')); });
}

const port = Number(process.env.PORT ?? 4001);
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  app.listen(port, () => { console.log(`invoice-tailor server on http://localhost:${port}`); });
}
