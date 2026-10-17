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
 */
export function parsePagination(query?: {
  page?: number | string;
  limit?: number | string;
}): ParsedPagination {
  const page = Math.max(1, Number(query?.page) || 1);
  const limit = Math.max(1, Math.min(100, Number(query?.limit) || 20));
  const skip = (page - 1) * limit;

  return { page, limit, skip };
}

/**
 * Standart sahifalangan javob obyektini yaratish
 */
export function buildPaginatedResult<T>(
  items: T[],
  totalItems: number,
  page: number,
  limit: number,
): PaginatedResponse<T> {
  const pagination: PaginationMeta = {
    page,
    limit,
    total_items: totalItems,
    total_pages: Math.ceil(totalItems / limit) || 1,
  };

  return {
    items,
    pagination,
  };
}
