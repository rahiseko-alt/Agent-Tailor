import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { expensesRouter } from './routes/expenses.js';
import { errorHandler, notFound } from './middleware/validate-request.js';

const app = express();
const port = Number(process.env.PORT ?? 4002);
app.use(cors());
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => { res.json({ data: { ok: true, service: 'expense-tailor' } }); });
app.use('/api/expenses', expensesRouter);

const dashboardDist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dashboard', 'dist');
app.use(express.static(dashboardDist));
app.get('*', (_req, res, next) => {
  if (_req.path.startsWith('/api/')) { notFound(_req, res); return; }
  res.sendFile(path.join(dashboardDist, 'index.html'), (err) => { if (err) next(); });
});
app.use(notFound);
app.use(errorHandler);

app.listen(port, () => {
  console.log(`expense-tailor server listening on http://localhost:${port}`);
});
