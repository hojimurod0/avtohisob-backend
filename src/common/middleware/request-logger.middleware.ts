import { Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import type { NextFunction, Request, Response } from 'express';
import { safeLogPath } from '../helpers/log-redact.helper.js';

/** Tashqaridan (nginx `$request_id`) kelgan so'rov id faqat shu ko'rinishda qabul qilinadi. */
const INCOMING_ID_RE = /^[A-Za-z0-9._-]{8,64}$/;

/** Har bir so'rovga id: `X-Request-Id` (nginx bergan bo'lsa o'shani, aks holda yangi UUID). */
export function requestIdOf(req: Request): string {
  const incoming = req.headers['x-request-id'];
  const value = Array.isArray(incoming) ? incoming[0] : incoming;
  return value && INCOMING_ID_RE.test(value) ? value : randomUUID();
}

export interface RequestLogEntry {
  rid: string;
  method: string;
  path: string;
  status: number;
  ms: number;
  ip: string;
  dealershipId: string | null;
  bytes?: number;
}

/**
 * Tuzilgan so'rov logi: id, dealershipId, vaqt, holat. Guard'lar (401/403/429) va xatolar ham kiradi,
 * chunki javob yuborilgandan keyin (`finish`) yoziladi.
 * Loglanmaydi: so'rov tanasi, sarlavhalar (Authorization), so'rov satri (`?...`), uzun yo'l segmentlari (tokenlar).
 */
export function createRequestLogger(logger = new Logger('HTTP')) {
  return function requestLogger(
    req: Request,
    res: Response,
    next: NextFunction,
  ) {
    const rid = requestIdOf(req);
    (req as Request & { id?: string }).id = rid;
    res.setHeader('X-Request-Id', rid);
    const started = process.hrtime.bigint();

    res.on('finish', () => {
      const user = (req as Request & { user?: { dealershipId?: string } })
        .user;
      const entry: RequestLogEntry = {
        rid,
        method: req.method,
        path: safeLogPath(req.originalUrl || req.url),
        status: res.statusCode,
        ms: Math.round(Number(process.hrtime.bigint() - started) / 1e5) / 10,
        ip: req.ip || req.socket?.remoteAddress || 'unknown',
        dealershipId: user?.dealershipId ?? null,
      };
      const len = Number(res.getHeader('content-length'));
      if (Number.isFinite(len)) entry.bytes = len;

      if (res.statusCode >= 500) logger.error(entry);
      else if (res.statusCode >= 400) logger.warn(entry);
      else logger.log(entry);
    });

    next();
  };
}
