import { Response } from 'express';

/**
 * Recursively converts BigInt values to safe numbers (or strings if beyond MAX_SAFE_INTEGER)
 * so Express JSON responses never fail on Prisma BigInt minor currency columns.
 */
export function toJsonSafe<T>(value: T): T {
  if (value === null || value === undefined) return value;
  if (typeof value === 'bigint') {
    if (value <= BigInt(Number.MAX_SAFE_INTEGER) && value >= BigInt(Number.MIN_SAFE_INTEGER)) {
      return Number(value) as unknown as T;
    }
    return value.toString() as unknown as T;
  }
  if (value instanceof Date) {
    return value.toISOString() as unknown as T;
  }
  if (Array.isArray(value)) {
    return value.map((item) => toJsonSafe(item)) as unknown as T;
  }
  if (typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
      out[k] = toJsonSafe(v);
    }
    return out as T;
  }
  return value;
}

export function sendSuccess<T>(
  res: Response,
  data: T,
  statusCode = 200,
  meta?: Record<string, unknown>
) {
  return res.status(statusCode).json({
    success: true,
    data: toJsonSafe(data),
    meta: {
      correlationId: res.locals.correlationId,
      ...meta,
    },
  });
}
