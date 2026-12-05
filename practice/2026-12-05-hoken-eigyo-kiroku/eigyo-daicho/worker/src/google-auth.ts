import { importPKCS8, SignJWT } from 'jose';

/**
 * Google のサービスアカウントの鍵（JSON）から、表を読み書きする入場券（アクセストークン）を作るつなぎ。
 * google-spreadsheet は入場券を受け取る形で、Cloudflare では Google 公式の認証部品が動かないため jose で作る。
 * 手順は Google 公式: https://developers.google.com/identity/protocols/oauth2/service-account#httprest
 */
export interface ServiceAccountKey {
  client_email: string;
  private_key: string;
}

const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const TOKEN_URL = 'https://oauth2.googleapis.com/token';

export async function getAccessToken(keyJson: string, fetcher: typeof fetch = fetch, now = Date.now()): Promise<string> {
  const key = JSON.parse(keyJson) as ServiceAccountKey;
  const pk = await importPKCS8(key.private_key, 'RS256');
  const iat = Math.floor(now / 1000);
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(key.client_email)
    .setAudience(TOKEN_URL)
    .setIssuedAt(iat)
    .setExpirationTime(iat + 3600)
    .sign(pk);
  const res = await fetcher(TOKEN_URL, {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const data = (await res.json().catch(() => ({}))) as { access_token?: string; error?: string };
  if (!res.ok || !data.access_token) throw new Error(`Google の入場券を作れませんでした: ${data.error ?? res.status}`);
  return data.access_token;
}
