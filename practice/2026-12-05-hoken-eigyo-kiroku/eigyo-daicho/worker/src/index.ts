// LINE 公式の見本「Messaging API の bot を Cloudflare と Hono で作る」の形を土台にした受け口。
// https://developers.line.biz/ja/tips/2026/10/01/messaging-api-bot-cloudflare-hono/
import Anthropic from '@anthropic-ai/sdk';
import { messagingApi, validateSignature, webhook } from '@line/bot-sdk';
import { Hono } from 'hono';
import { HTTPException } from 'hono/http-exception';
import { getAccessToken } from './google-auth';
import { openSpreadsheet, SheetsLedger } from './ledger-sheets';
import { handleText, type Deps } from './logic';
import { ClaudeParser } from './parse';

/** 受け口に入れる秘密（npx wrangler secret put で入れる。ファイルには書かない）。 */
export type Bindings = {
  CHANNEL_ACCESS_TOKEN: string; // LINE の長期のチャネルアクセストークン
  CHANNEL_SECRET: string; // LINE のチャネルシークレット
  ANTHROPIC_API_KEY: string; // Claude API のキー
  GOOGLE_SERVICE_ACCOUNT_KEY: string; // Google のサービスアカウントの鍵（JSON をそのまま）
  SPREADSHEET_ID: string; // 台帳のスプレッドシートの ID（URL の /d/ と /edit の間）
};

export interface Runtime {
  deps: Deps;
  reply: (replyToken: string, text: string) => Promise<void>;
}

export function makeRuntime(env: Bindings): Runtime {
  const line = new messagingApi.MessagingApiClient({ channelAccessToken: env.CHANNEL_ACCESS_TOKEN });
  return {
    deps: {
      ledger: new SheetsLedger(openSpreadsheet(env.SPREADSHEET_ID, () => getAccessToken(env.GOOGLE_SERVICE_ACCOUNT_KEY))),
      parser: new ClaudeParser(new Anthropic({ apiKey: env.ANTHROPIC_API_KEY })),
      now: () => new Date(),
    },
    reply: async (replyToken, text) => {
      await line.replyMessage({ replyToken, messages: [{ type: 'text', text }] });
    },
  };
}

/** 1回の知らせに入っている出来事を順に処理し、返事をする。 */
export async function processEvents(data: webhook.CallbackRequest, rt: Runtime): Promise<void> {
  for (const event of data.events ?? []) {
    if (event.type !== 'message' || !event.replyToken) continue;
    const userId = event.source?.type === 'user' ? event.source.userId : undefined;
    if (!userId) continue; // グループからの文は扱わない（1対1だけ）
    let text: string;
    if (event.message.type !== 'text') {
      text = '文字の報告だけを受け付けています。写真やスタンプは記録しません。';
    } else {
      try {
        text = await handleText({ userId, messageId: event.message.id, text: event.message.text }, rt.deps);
      } catch {
        text = '記録できたか確かめられませんでした。少し待ってから「〇〇様は？」で確かめ、無ければ送り直してください。';
      }
    }
    await rt.reply(event.replyToken, text).catch(() => {});
  }
}

/** 受け口を作る。テストと見本では runtime を差し替える。 */
export function createApp(runtime: (env: Bindings) => Runtime = makeRuntime) {
  const app = new Hono<{ Bindings: Bindings }>();
  app.post('/webhook', async (c) => {
    const body = await c.req.text();
    const signature = c.req.header('x-line-signature');
    // 署名を確かめる（LINE 公式の見本と同じ）
    if (!signature || !validateSignature(body, c.env.CHANNEL_SECRET, signature)) {
      throw new HTTPException(401, { message: 'Unauthorized' });
    }
    const data: webhook.CallbackRequest = JSON.parse(body);
    // LINE には先に OK を返し、読み分けと記録は裏で行う（待たせると LINE が送り直すため）
    const work = processEvents(data, runtime(c.env));
    try {
      c.executionCtx.waitUntil(work);
    } catch {
      await work; // 見本とテストでは終わるまで待つ
    }
    return c.text('OK');
  });
  return app;
}

export default createApp();
