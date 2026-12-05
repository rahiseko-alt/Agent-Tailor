import type { NextFunction, Request, Response } from 'express';
import type { z } from 'zod';

export function validateRequest<T extends z.ZodTypeAny>(schema: T, source: 'body' | 'query' = 'body') {
  return (req: Request, res: Response, next: NextFunction) => {
    const checked = schema.safeParse(source === 'body' ? req.body : req.query);
    if (!checked.success) {
      res.status(400).json({
        error: { code: 'VALIDATION_ERROR', details: checked.error.flatten(), message: '入力が正しくありません' },
      });
      return;
    }
    if (source === 'body') req.body = checked.data;
    next();
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction) {
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'サーバーで問題が起きました' } });
}

export function notFound(_req: Request, res: Response) {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: '見つかりませんでした' } });
}
