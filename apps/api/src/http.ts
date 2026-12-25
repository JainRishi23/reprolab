import type { Response } from 'express';
import type { ApiError, ApiErrorCode } from '@reprolab/shared';

/** Sends an error in the one shape the web app knows how to read. */
export function sendError(
  res: Response,
  status: number,
  error: ApiErrorCode,
  message: string,
  extra: Pick<ApiError, 'activeRunId'> = {},
): void {
  const body: ApiError = { error, message, ...extra };
  res.status(status).json(body);
}

/** Express 5 types a route parameter as string or string[]. We only use strings. */
export function param(value: string | string[] | undefined): string {
  return typeof value === 'string' ? value : '';
}
