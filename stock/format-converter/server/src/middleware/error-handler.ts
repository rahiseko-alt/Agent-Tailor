import type { NextFunction, Request, Response } from 'express';
import { ZodError, type ZodSchema } from 'zod';

export function validateRequest(schema: ZodSchema, source: 'body' | 'query' = 'body') {
  return (req: Request, res: Response, next: NextFunction): void => {
    const result = schema.safeParse(req[source]);
    if (!result.success) {
      res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '入力内容に誤りがあります', details: result.error.issues } });
      return;
    }
    req[source] = result.data as never;
    next();
  };
}

export function errorHandler(err: unknown, _req: Request, res: Response, _next: NextFunction): void {
  if (err instanceof ZodError) {
    res.status(400).json({ error: { code: 'VALIDATION_ERROR', message: '入力内容に誤りがあります', details: err.issues } });
    return;
  }
  // Internal details stay in the server log; the response is a general message.
  console.error(err);
  res.status(500).json({ error: { code: 'INTERNAL_ERROR', message: 'サーバーで問題が発生しました' } });
}

export function notFound(_req: Request, res: Response): void {
  res.status(404).json({ error: { code: 'NOT_FOUND', message: '見つかりませんでした' } });
}
