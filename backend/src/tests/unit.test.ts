import jwt from 'jsonwebtoken';
import request from 'supertest';
import { describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { CONTEST_COMPOSITION, PAGINATION, ROLES } from '@nec-elite/constants';
import {
  createStudentSchema,
  paginationQuerySchema,
  updateTimetableEntrySchema,
} from '@nec-elite/validation';
import { adminRouter } from '../modules/admin/admin.routes';
import { createApp } from '../app';
import { env } from '../config/env';
import {
  buildPaginationMeta,
  decodeCursor,
  encodeCursor,
  escapeLikePattern,
  parsePaginationParams,
} from '../utils/pagination';

describe('NEC Elite Platform - Unit & Security Guardrails', () => {
  it('enforces exactly three permitted roles with no Tutor role', () => {
    const roleValues = Object.values(ROLES);
    expect(roleValues).toEqual(['ADMIN', 'COORDINATOR', 'STUDENT']);
    expect(roleValues).not.toContain('TUTOR');
  });

  it('enforces weekly contest composition of 2 Medium + 2 Hard', () => {
    expect(CONTEST_COMPOSITION.REQUIRED_MEDIUM_COUNT).toBe(2);
    expect(CONTEST_COMPOSITION.REQUIRED_HARD_COUNT).toBe(2);
    expect(CONTEST_COMPOSITION.TOTAL_QUESTIONS).toBe(4);
  });

  it('preserves leading zeros in student roll numbers', () => {
    const parsed = createStudentSchema.parse({
      rollNumber: '00124',
      email: 'student00124@nec.edu.in',
      fullName: 'Aarav Kumar',
      departmentId: 1,
      batchId: 1,
    });
    expect(parsed.rollNumber).toBe('00124');
  });

  it('requires mandatory reason and version on timetable updates', () => {
    expect(() =>
      updateTimetableEntrySchema.parse({
        title: 'Updated Day',
        version: 1,
      }),
    ).toThrow();

    const valid = updateTimetableEntrySchema.parse({
      title: 'Updated Day',
      reason: 'Shifted due to college symposium',
      version: 1,
    });
    expect(valid.reason).toBe('Shifted due to college symposium');
  });

  it('enforces pagination defaults and maximum limit of 100', () => {
    const defaults = paginationQuerySchema.parse({});
    expect(defaults.page).toBe(PAGINATION.DEFAULT_PAGE);
    expect(defaults.limit).toBe(PAGINATION.DEFAULT_LIMIT);

    expect(() => paginationQuerySchema.parse({ limit: 101 })).toThrow();
    expect(() => paginationQuerySchema.parse({ page: 0 })).toThrow();
  });

  it('sanitizes sort columns via allowlist and encodes/decodes cursors', () => {
    const parsed = parsePaginationParams(
      { page: '2', limit: '25', sortBy: 'malicious_sql; DROP TABLE users' },
      { createdAt: 's.created_at', rollNumber: 's.roll_number' },
      'createdAt',
    );
    expect(parsed.sortColumn).toBe('s.created_at');
    expect(parsed.offset).toBe(25);

    const cursor = encodeCursor('2026-12-01T10:00:00.000Z', 42);
    expect(decodeCursor(cursor)).toEqual({
      createdAt: '2026-12-01T10:00:00.000Z',
      id: 42,
    });
    expect(escapeLikePattern('100%_test')).toBe('%100\\%\\_test%');
    expect(buildPaginationMeta(2, 25, 60).totalPages).toBe(3);
  });

  it('preserves leading zeros when reading Excel workbooks', () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ['RollNo', 'Email', 'Name'],
      ['00045', '00045@nec.edu.in', 'Divya S'],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, 'Students');
    const buf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

    const readWb = XLSX.read(buf, { type: 'buffer', raw: false, cellText: true });
    const rows = XLSX.utils.sheet_to_json<Record<string, string>>(readWb.Sheets['Students']!, {
      raw: false,
      defval: '',
    });
    expect(rows[0]?.RollNo).toBe('00045');
  });

  it('denies unauthenticated requests and rejects manual admin question creation routes', async () => {
    const app = createApp();

    const health = await request(app).get('/health');
    expect(health.status).toBe(200);

    const unauth = await request(app).get('/api/v1/admin/students');
    expect(unauth.status).toBe(401);

    // Token with invalid role cannot access protected endpoints
    const badRoleToken = jwt.sign({ sub: '1', role: 'TUTOR' }, env.JWT_ACCESS_SECRET);
    const forbidden = await request(app)
      .get('/api/v1/admin/students')
      .set('Authorization', `Bearer ${badRoleToken}`);
    expect(forbidden.status).toBe(401);

    // Deny-by-default auth returns 401 before route matching
    const noManualRouteUnauth = await request(app)
      .post('/api/v1/admin/questions')
      .send({ title: 'Manual' });
    expect(noManualRouteUnauth.status).toBe(401);

    // Verify no manual POST /questions route is registered on adminRouter
    const registeredRoutes = adminRouter.stack
      .filter((layer) => layer.route)
      .map((layer) => ({
        path: layer.route!.path,
        methods: Object.keys((layer.route as unknown as { methods: Record<string, boolean> }).methods),
      }));
    const hasManualQuestionCreate = registeredRoutes.some(
      (r) => r.path === '/questions' && r.methods.includes('post'),
    );
    expect(hasManualQuestionCreate).toBe(false);
  });
});
