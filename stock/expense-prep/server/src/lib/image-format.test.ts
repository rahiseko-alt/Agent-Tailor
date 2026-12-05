import { describe, expect, it } from 'vitest';
import { detectImageFormat, validateImageFile } from './image-format.js';

const JPEG_HEAD = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46]);
const PNG_HEAD = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const GIF_HEAD = Buffer.from('GIF89a', 'ascii');
const TEXT_HEAD = Buffer.from('this is not an image', 'utf-8');

describe('detectImageFormat', () => {
  it('JPEGのマジックバイトを jpeg と判定する', () => {
    expect(detectImageFormat(JPEG_HEAD)).toBe('jpeg');
  });

  it('PNGのマジックバイトを png と判定する', () => {
    expect(detectImageFormat(PNG_HEAD)).toBe('png');
  });

  it('GIFやテキストは対応外として null を返す', () => {
    expect(detectImageFormat(GIF_HEAD)).toBeNull();
    expect(detectImageFormat(TEXT_HEAD)).toBeNull();
    expect(detectImageFormat(Buffer.alloc(0))).toBeNull();
  });
});

describe('validateImageFile', () => {
  it('実体・MIME・拡張子が一致すれば通す', () => {
    expect(validateImageFile(JPEG_HEAD, 'image/jpeg', 'receipt.jpg')).toEqual({ format: 'jpeg', ok: true });
    expect(validateImageFile(PNG_HEAD, 'image/png', 'receipt.png')).toEqual({ format: 'png', ok: true });
  });

  it('MIMEを偽ったファイルは拒否する（実体はPNG、申告はJPEG）', () => {
    const result = validateImageFile(PNG_HEAD, 'image/jpeg', 'receipt.jpg');
    expect(result.ok).toBe(false);
  });

  it('拡張子を偽ったファイルは拒否する（実体はJPEG、拡張子は.png）', () => {
    const result = validateImageFile(JPEG_HEAD, 'image/jpeg', 'receipt.png');
    expect(result.ok).toBe(false);
  });

  it('画像でないファイルは、画像のMIMEを名乗っても拒否する', () => {
    expect(validateImageFile(TEXT_HEAD, 'image/jpeg', 'receipt.jpg').ok).toBe(false);
    expect(validateImageFile(GIF_HEAD, 'image/gif', 'receipt.gif').ok).toBe(false);
  });
});
