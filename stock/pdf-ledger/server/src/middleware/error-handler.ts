import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodSchema } from 'zod';

export function validateRequest(schema: ZodSchema, source: 'body' | 'query' = 'body') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '入力内容が正しくありません', details: result.error.issues } });
      return;
    }
    req[source] = result.data as never;
    next();
  };
}

// Error details stay in the server log only; API responses carry a general
// message so internal information never leaks to a caller.
export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '入力内容が正しくありません', details: err.issues } });
    return;
  }
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'サーバー内部でエラーが発生しました' } });
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: '見つかりませんでした' } });
}
