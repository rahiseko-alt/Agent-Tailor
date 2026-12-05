import express from 'express';
import cors from 'cors';
import { existsSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { filingRouter } from './routes/filing.js';
import { errorHandler, notFound } from './middleware/error-handler.js';
import { corsOptions, getAppToken, hostCheck, rateLimit, requireToken } from './lib/security.js';
import { ensureDataDirs } from './services/filer.js';
import { recoverInterruptedFiling } from './services/recovery.js';

ensureDataDirs();

// 前回の仕分けが途中で強制終了していたら、ジャーナル（実行記録）と
// 実際のファイル・台帳を照合して復旧する。要確認の分はログに出し、
// 画面の /api/data でも知らせる。
try {
  const recovery = recoverInterruptedFiling();
  if (recovery.hadJournal) {
    console.log(
      `[recovery] 前回の仕分けの復旧を行いました（台帳へ記録し直し ${recovery.recovered.length} 件、要確認 ${recovery.notices.length} 件）`,
    );
  }
} catch (err) {
  console.error('[recovery] 前回の仕分けの復旧に失敗しました:', err);
}

export const app = express();
app.use(hostCheck);
app.use(express.json({ limit: '4mb' }));
app.use(cors(corsOptions));
// ヘルスチェックだけはトークンなしで開く。それ以外の /api はトークンが要る。
app.get('/api/health', (_req, res) => { res.json({ data: { ok: true } }); });
app.use('/api', rateLimit, requireToken);
app.use('/api', filingRouter);
app.use('/api', notFound);

const dashboardDist = join(dirname(fileURLToPath(import.meta.url)), '../../dashboard/dist');
if (existsSync(dashboardDist)) {
  app.use(express.static(dashboardDist));
  app.get('*', (_req, res) => { res.sendFile(join(dashboardDist, 'index.html')); });
}
app.use(errorHandler);

const port = Number(process.env.PORT ?? 4011);
if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  // ローカル専用: ループバックアドレスだけに待ち受ける。トークンはURLには
  // 含めず（履歴やログに残るため）、起動ログにトークンそのものを表示する。
  // 利用者はブラウザで http://127.0.0.1:<ポート> を開き、画面の入力欄に
  // このトークンを入れる。
  app.listen(port, '127.0.0.1', () => {
    console.log('document-filer server on http://127.0.0.1:' + String(port));
    console.log('ログイン用トークン: ' + getAppToken());
  });
}
