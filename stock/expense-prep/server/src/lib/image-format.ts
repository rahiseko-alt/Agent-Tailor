// 領収書写真の実体検査。MIMEタイプや拡張子は送る側が自由に名乗れるため、
// ファイル先頭のマジックバイトで実際の形式を確認し、申告と食い違うものを断る。
// この製品が扱える形式は JPEG と PNG のみ（OCRの入力もこの2形式を前提とする）。

export type ImageFormat = 'jpeg' | 'png';

const FORMAT_BY_MIMETYPE: Readonly<Record<string, ImageFormat>> = {
  'image/jpeg': 'jpeg',
  'image/png': 'png',
};

const FORMAT_BY_EXTENSION: Readonly<Record<string, ImageFormat>> = {
  '.jpeg': 'jpeg',
  '.jpg': 'jpeg',
  '.png': 'png',
};

/** 先頭バイトから実際の画像形式を判定する。対応外の形式なら null。 */
export function detectImageFormat(head: Buffer): ImageFormat | null {
  const isJpeg = head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff;
  if (isJpeg) return 'jpeg';
  const isPng = head.length >= 8
    && head[0] === 0x89 && head[1] === 0x50 && head[2] === 0x4e && head[3] === 0x47
    && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a;
  if (isPng) return 'png';
  return null;
}

export type ImageValidation =
  | { format: ImageFormat; ok: true }
  | { ok: false; reason: string };

/**
 * 実体・MIMEタイプ・拡張子の3つが一致するか確認する。
 * どれか1つでも食い違えば、その理由とともに不一致として返す。
 */
export function validateImageFile(head: Buffer, mimetype: string, originalname: string): ImageValidation {
  const format = detectImageFormat(head);
  if (!format) return { ok: false, reason: 'ファイルの実体がJPEGまたはPNGではありません' };
  const byMime = FORMAT_BY_MIMETYPE[mimetype.toLowerCase()];
  if (!byMime) return { ok: false, reason: '対応していない画像形式です（JPEGまたはPNGのみ）' };
  if (byMime !== format) return { ok: false, reason: '申告された形式（MIME）とファイルの実体が一致しません' };
  const ext = originalname.toLowerCase().match(/\.[a-z0-9]+$/)?.[0] ?? '';
  if (ext) {
    const byExt = FORMAT_BY_EXTENSION[ext];
    if (byExt !== format) return { ok: false, reason: '拡張子とファイルの実体が一致しません' };
  }
  return { format, ok: true };
}
