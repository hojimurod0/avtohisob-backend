import {
  PaginatedResponse,
  PaginationMeta,
} from '../interfaces/pagination.interface.js';

export interface ParsedPagination {
  page: number;
  limit: number;
  skip: number;
}

/**
 * Sahifalash parametrlarini xavfsiz hisoblash
 * Standart: page >= 1, 1 <= limit <= 100 (default: 50)
 */
export function parsePagination(query?: {
  page?: number | string;
  limit?: number | string;
}): ParsedPagination {
  const page = Math.max(1, Number(query?.page) || 1);
  const limit = Math.max(1, Math.min(500, Number(query?.limit) || 50));
  const skip = (page - 1) * limit;

  return { page, limit, skip };
}

/**
 * Standart sahifalangan javob obyektini yaratish
 * Format: { data: [...], meta: { page, limit, total, total_pages } }
 */
export function buildPaginatedResult<T>(
  data: T[],
  total: number,
  page: number,
  limit: number,
): PaginatedResponse<T> {
  const total_pages = total === 0 ? 0 : (Math.ceil(total / limit) || 1);

  const meta: PaginationMeta = {
    page,
    limit,
    total,
    total_pages,
  };

  return {
    data,
    meta,
  };
}
