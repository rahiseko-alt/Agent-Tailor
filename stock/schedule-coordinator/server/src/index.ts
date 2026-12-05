import cors from 'cors';
import express from 'express';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { scheduleRouter } from './routes/schedule.js';
import { settingsRouter } from './routes/settings.js';
import { errorHandler, notFound } from './middleware/validate-request.js';
import { hostGuard, localCorsOptions, rateLimit, requireToken, resolveAppToken } from './middleware/security.js';

const app = express();
const port = Number(process.env.PORT ?? 4007);
const token = await resolveAppToken();
app.use(hostGuard);
app.use(cors(localCorsOptions));
app.use(express.json({ limit: '1mb' }));
app.get('/api/health', (_req, res) => { res.json({ data: { ok: true, service: 'schedule-coordinator' } }); });
app.use('/api', rateLimit, requireToken(token));
app.use('/api/schedule', scheduleRouter);
app.use('/api/settings', settingsRouter);

const dashboardDist = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', '..', 'dashboard', 'dist');
app.use(express.static(dashboardDist));
app.get('*', (_req, res, next) => {
  if (_req.path.startsWith('/api/')) { notFound(_req, res); return; }
  res.sendFile(path.join(dashboardDist, 'index.html'), (err) => { if (err) next(); });
});
app.use(notFound);
app.use(errorHandler);

// 本人のPCの中だけで使う。待受は 127.0.0.1 のみ。
app.listen(port, '127.0.0.1', () => {
  console.log(`schedule-coordinator server listening on http://127.0.0.1:${port}`);
  console.log(`ログイン用トークン: ${token}`);
});
