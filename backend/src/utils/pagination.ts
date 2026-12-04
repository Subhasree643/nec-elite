import { PAGINATION } from '@nec-elite/constants';
import type { PaginationMeta } from '@nec-elite/shared-types';
import { paginationQuerySchema } from '@nec-elite/validation';

export interface ParsedPagination {
  page: number;
  limit: number;
  offset: number;
  search?: string;
  sortColumn: string;
  sortOrder: 'ASC' | 'DESC';
  departmentId?: number;
  batchId?: number;
  status?: string;
  fromDate?: string;
  toDate?: string;
  cursor?: { createdAt: string; id: number } | null;
}

export function encodeCursor(createdAt: string | Date, id: number): string {
  const iso = createdAt instanceof Date ? createdAt.toISOString() : createdAt;
  return Buffer.from(JSON.stringify({ c: iso, i: id }), 'utf8').toString('base64url');
}

export function decodeCursor(cursor?: string): { createdAt: string; id: number } | null {
  if (!cursor) return null;
  try {
    const parsed = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8')) as {
      c?: string;
      i?: number;
    };
    if (typeof parsed.c === 'string' && typeof parsed.i === 'number' && Number.isInteger(parsed.i)) {
      return { createdAt: parsed.c, id: parsed.i };
    }
    return null;
  } catch {
    return null;
  }
}

export function parsePaginationParams(
  rawQuery: unknown,
  allowedSortColumns: Record<string, string>,
  defaultSortKey: string,
): ParsedPagination {
  const parsed = paginationQuerySchema.parse(rawQuery);
  const page = Math.max(PAGINATION.DEFAULT_PAGE, parsed.page);
  const limit = Math.min(PAGINATION.MAX_LIMIT, Math.max(1, parsed.limit));
  const sortKey = parsed.sortBy && allowedSortColumns[parsed.sortBy] ? parsed.sortBy : defaultSortKey;
  const sortColumn = allowedSortColumns[sortKey] ?? Object.values(allowedSortColumns)[0] ?? 'id';

  return {
    page,
    limit,
    offset: (page - 1) * limit,
    search: parsed.search && parsed.search.length > 0 ? parsed.search : undefined,
    sortColumn,
    sortOrder: parsed.sortOrder,
    departmentId: parsed.departmentId,
    batchId: parsed.batchId,
    status: parsed.status,
    fromDate: parsed.fromDate,
    toDate: parsed.toDate,
    cursor: decodeCursor(parsed.cursor),
  };
}

export function buildPaginationMeta(
  page: number,
  limit: number,
  totalRecords: number,
  nextCursor: string | null = null,
): PaginationMeta {
  const totalPages = Math.max(1, Math.ceil(totalRecords / limit));
  return {
    page,
    limit,
    totalRecords,
    totalPages,
    nextCursor,
  };
}

export function escapeLikePattern(term: string): string {
  return `%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`;
}
