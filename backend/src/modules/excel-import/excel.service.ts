import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import * as XLSX from 'xlsx';
import {
  EXCEL_IMPORT_STATUS,
  EXCEL_ROW_STATUS,
  ROLES,
  USER_STATUS,
  type ExcelRowStatus,
} from '@nec-elite/constants';
import type {
  ExcelCommitResponse,
  ExcelPreviewResponse,
  ExcelPreviewRowDto,
  ExcelStageResponse,
  IssuedStudentCredentialDto,
} from '@nec-elite/shared-types';
import { executeStatement, getPool, queryRows, withTransaction } from '../../db/pool';
import { assertBatchScope, RequestUser } from '../../middleware/auth';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors';
import { buildPaginationMeta, parsePaginationParams } from '../../utils/pagination';
import { recordAuditLog } from '../audit/audit.service';
import { generateSecureInitialPassword } from '../study-plan/study-plan.service';

interface StagedBatchRow extends RowDataPacket {
  id: number;
  uploaded_by_id: number;
  department_id: number | null;
  batch_id: number | null;
  file_name: string;
  selected_sheet: string | null;
  headers_json: string | string[] | null;
  raw_rows_json: string | null;
  status: 'STAGED' | 'VALIDATED' | 'COMMITTED' | 'FAILED';
  total_rows: number;
  valid_rows: number;
  imported_rows: number;
}

interface ImportRowDb extends RowDataPacket {
  id: number;
  sheet_row_number: number;
  roll_number: string;
  email: string;
  full_name: string;
  phone: string | null;
  row_status: ExcelRowStatus;
  errors_json: string | string[];
}

function normalizeCellValue(val: unknown): string {
  if (val === null || val === undefined) return '';
  return String(val).trim();
}

export async function stageExcelUpload(
  actor: RequestUser,
  fileName: string,
  buffer: Buffer,
): Promise<ExcelStageResponse> {
  const workbook = XLSX.read(buffer, { type: 'buffer', raw: false, cellText: true });
  const sheets = workbook.SheetNames;
  if (sheets.length === 0) {
    throw new ValidationError('Uploaded workbook contains no sheets');
  }

  const selectedSheet = sheets[0]!;
  const sheet = workbook.Sheets[selectedSheet]!;
  const rows = XLSX.utils.sheet_to_json<Record<string, unknown>>(sheet, {
    raw: false,
    defval: '',
  });

  const normalizedRows = rows.map((row) => {
    const clean: Record<string, string> = {};
    for (const [key, val] of Object.entries(row)) {
      clean[key.trim()] = normalizeCellValue(val);
    }
    return clean;
  });

  const headers = Array.from(
    new Set(normalizedRows.flatMap((row) => Object.keys(row))),
  );

  // Store parsed sheets metadata so user can re-map any sheet during preview
  const allSheetsData: Record<string, Array<Record<string, string>>> = {};
  for (const sheetName of sheets) {
    const s = workbook.Sheets[sheetName]!;
    const sRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(s, {
      raw: false,
      defval: '',
    });
    allSheetsData[sheetName] = sRows.map((row) => {
      const clean: Record<string, string> = {};
      for (const [key, val] of Object.entries(row)) {
        clean[key.trim()] = normalizeCellValue(val);
      }
      return clean;
    });
  }

  const pool = getPool();
  const res = await executeStatement(
    pool,
    `INSERT INTO excel_import_batches
      (uploaded_by_id, file_name, selected_sheet, headers_json, raw_rows_json, status, total_rows)
     VALUES (?, ?, ?, ?, ?, ?, ?)`,
    [
      actor.id,
      fileName,
      selectedSheet,
      JSON.stringify(headers),
      JSON.stringify(allSheetsData),
      EXCEL_IMPORT_STATUS.STAGED,
      normalizedRows.length,
    ],
  );

  return {
    importBatchId: Number(res.insertId),
    fileName,
    sheets,
    selectedSheet,
    headers,
    sampleRows: normalizedRows.slice(0, 5),
    totalRows: normalizedRows.length,
  };
}

export async function previewExcelImport(
  actor: RequestUser,
  importBatchId: number,
  body: {
    sheetName: string;
    departmentId: number;
    batchId: number;
    columnMapping: {
      rollNumber: string;
      email: string;
      fullName: string;
      phone?: string;
    };
  },
  rawQuery: unknown,
): Promise<ExcelPreviewResponse> {
  assertBatchScope(actor, body.batchId);

  const pool = getPool();
  const batchRows = await queryRows<StagedBatchRow>(
    pool,
    'SELECT * FROM excel_import_batches WHERE id = ? LIMIT 1',
    [importBatchId],
  );
  const staged = batchRows[0];
  if (!staged) {
    throw new NotFoundError('Staged import batch not found');
  }
  if (staged.status === EXCEL_IMPORT_STATUS.COMMITTED) {
    throw new ConflictError('This import batch has already been committed');
  }

  const allSheets = JSON.parse(staged.raw_rows_json || '{}') as Record<
    string,
    Array<Record<string, string>>
  >;
  const sheetRows = allSheets[body.sheetName];
  if (!sheetRows) {
    throw new ValidationError(`Sheet "${body.sheetName}" was not found in uploaded workbook`);
  }

  const existingUsers = await queryRows<RowDataPacket & { email: string }>(
    pool,
    'SELECT LOWER(email) AS email FROM users WHERE deleted_at IS NULL',
  );
  const existingEmailSet = new Set(existingUsers.map((u) => u.email));

  const existingStudents = await queryRows<RowDataPacket & { roll_number: string }>(
    pool,
    'SELECT roll_number FROM students WHERE deleted_at IS NULL',
  );
  const existingRollSet = new Set(existingStudents.map((s) => s.roll_number));

  const seenEmails = new Set<string>();
  const seenRolls = new Set<string>();
  const emailRegex = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
  const rollRegex = /^[A-Za-z0-9_-]{2,32}$/;

  const evaluatedRows: Array<{
    rowNumber: number;
    rollNumber: string;
    email: string;
    fullName: string;
    phone: string | null;
    rowStatus: ExcelRowStatus;
    errors: string[];
  }> = [];

  let validCount = 0;
  let duplicateInFileCount = 0;
  let alreadyExistsCount = 0;
  let invalidCount = 0;

  sheetRows.forEach((raw, index) => {
    const rowNumber = index + 2; // Header is row 1
    const rollNumber = normalizeCellValue(raw[body.columnMapping.rollNumber]);
    const email = normalizeCellValue(raw[body.columnMapping.email]).toLowerCase();
    const fullName = normalizeCellValue(raw[body.columnMapping.fullName]);
    const phone = body.columnMapping.phone
      ? normalizeCellValue(raw[body.columnMapping.phone]) || null
      : null;

    const errors: string[] = [];
    if (!rollNumber || !rollRegex.test(rollNumber)) {
      errors.push('Invalid or missing roll number');
    }
    if (!email || !emailRegex.test(email)) {
      errors.push('Invalid or missing email');
    }
    if (!fullName || fullName.length < 2) {
      errors.push('Full name must be at least 2 characters');
    }

    let rowStatus: ExcelRowStatus = EXCEL_ROW_STATUS.VALID;
    if (errors.length > 0) {
      rowStatus = EXCEL_ROW_STATUS.INVALID;
      invalidCount++;
    } else if (seenEmails.has(email) || seenRolls.has(rollNumber)) {
      rowStatus = EXCEL_ROW_STATUS.DUPLICATE_IN_FILE;
      errors.push('Duplicate email or roll number within Excel file');
      duplicateInFileCount++;
    } else if (existingEmailSet.has(email) || existingRollSet.has(rollNumber)) {
      rowStatus = EXCEL_ROW_STATUS.ALREADY_EXISTS;
      errors.push('Student email or roll number already exists in database');
      alreadyExistsCount++;
    } else {
      validCount++;
    }

    if (email) seenEmails.add(email);
    if (rollNumber) seenRolls.add(rollNumber);

    evaluatedRows.push({
      rowNumber,
      rollNumber,
      email,
      fullName,
      phone,
      rowStatus,
      errors,
    });
  });

  await withTransaction(async (conn) => {
    await executeStatement(conn, 'DELETE FROM excel_import_rows WHERE import_batch_id = ?', [
      importBatchId,
    ]);

    for (const row of evaluatedRows) {
      await executeStatement(
        conn,
        `INSERT INTO excel_import_rows
          (import_batch_id, sheet_row_number, roll_number, email, full_name, phone, row_status, errors_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          importBatchId,
          row.rowNumber,
          row.rollNumber,
          row.email,
          row.fullName,
          row.phone,
          row.rowStatus,
          JSON.stringify(row.errors),
        ],
      );
    }

    await executeStatement(
      conn,
      `UPDATE excel_import_batches
       SET department_id = ?, batch_id = ?, selected_sheet = ?, status = ?, total_rows = ?, valid_rows = ?
       WHERE id = ?`,
      [
        body.departmentId,
        body.batchId,
        body.sheetName,
        EXCEL_IMPORT_STATUS.VALIDATED,
        evaluatedRows.length,
        validCount,
        importBatchId,
      ],
    );
  });

  const paginationParams = parsePaginationParams(
    rawQuery,
    { rowNumber: 'sheet_row_number', status: 'row_status' },
    'rowNumber',
  );
  const pagedRows = await queryRows<ImportRowDb>(
    pool,
    `SELECT id, sheet_row_number, roll_number, email, full_name, phone, row_status, errors_json
     FROM excel_import_rows
     WHERE import_batch_id = ?
     ORDER BY sheet_row_number ASC, id ASC
     LIMIT ? OFFSET ?`,
    [importBatchId, paginationParams.limit, paginationParams.offset],
  );

  const rowsDto: ExcelPreviewRowDto[] = pagedRows.map((r) => ({
    id: Number(r.id),
    rowNumber: Number(r.sheet_row_number),
    rollNumber: r.roll_number,
    email: r.email,
    fullName: r.full_name,
    phone: r.phone,
    rowStatus: r.row_status,
    errors:
      typeof r.errors_json === 'string'
        ? (JSON.parse(r.errors_json) as string[])
        : r.errors_json,
  }));

  return {
    importBatchId,
    status: EXCEL_IMPORT_STATUS.VALIDATED,
    summary: {
      totalRows: evaluatedRows.length,
      validCount,
      duplicateInFileCount,
      alreadyExistsCount,
      invalidCount,
    },
    rows: rowsDto,
    pagination: buildPaginationMeta(
      paginationParams.page,
      paginationParams.limit,
      evaluatedRows.length,
    ),
  };
}

export async function commitExcelImport(
  actor: RequestUser,
  importBatchId: number,
  ipAddress: string | null,
): Promise<ExcelCommitResponse> {
  return withTransaction(async (conn) => {
    const batchRows = await queryRows<StagedBatchRow>(
      conn,
      'SELECT * FROM excel_import_batches WHERE id = ? FOR UPDATE',
      [importBatchId],
    );
    const staged = batchRows[0];
    if (!staged) {
      throw new NotFoundError('Staged import batch not found');
    }
    if (staged.status === EXCEL_IMPORT_STATUS.COMMITTED) {
      throw new ConflictError('Import batch has already been committed');
    }
    if (staged.status !== EXCEL_IMPORT_STATUS.VALIDATED || !staged.department_id || !staged.batch_id) {
      throw new ValidationError('Preview and validate the Excel sheet before committing');
    }

    assertBatchScope(actor, Number(staged.batch_id));

    const allRows = await queryRows<ImportRowDb>(
      conn,
      'SELECT * FROM excel_import_rows WHERE import_batch_id = ? ORDER BY sheet_row_number ASC',
      [importBatchId],
    );

    const validRows = allRows.filter((r) => r.row_status === EXCEL_ROW_STATUS.VALID);
    const duplicateInFileCount = allRows.filter(
      (r) => r.row_status === EXCEL_ROW_STATUS.DUPLICATE_IN_FILE,
    ).length;
    const alreadyExistsCount = allRows.filter(
      (r) => r.row_status === EXCEL_ROW_STATUS.ALREADY_EXISTS,
    ).length;
    const invalidCount = allRows.filter((r) => r.row_status === EXCEL_ROW_STATUS.INVALID).length;

    let importedCount = 0;
    const issuedCredentials: IssuedStudentCredentialDto[] = [];
    for (const row of validRows) {
      const initialPassword = generateSecureInitialPassword(row.roll_number);
      const passwordHash = await bcrypt.hash(initialPassword, 10);
      const userRes = await executeStatement(
        conn,
        'INSERT INTO users (email, password_hash, full_name, role, status) VALUES (?, ?, ?, ?, ?)',
        [row.email, passwordHash, row.full_name, ROLES.STUDENT, USER_STATUS.ACTIVE],
      );
      const userId = Number(userRes.insertId);

      const studentRes = await executeStatement(
        conn,
        'INSERT INTO students (user_id, roll_number, department_id, phone) VALUES (?, ?, ?, ?)',
        [userId, row.roll_number, staged.department_id, row.phone],
      );
      const studentId = Number(studentRes.insertId);

      await executeStatement(
        conn,
        'INSERT INTO student_batch_assignments (student_id, batch_id, is_current) VALUES (?, ?, 1)',
        [studentId, staged.batch_id],
      );
      await executeStatement(
        conn,
        'INSERT INTO student_streaks (student_id, current_streak, longest_streak) VALUES (?, 0, 0)',
        [studentId],
      );
      issuedCredentials.push({
        studentId,
        rollNumber: row.roll_number,
        fullName: row.full_name,
        email: row.email,
        initialPassword,
      });
      importedCount++;
    }

    await executeStatement(
      conn,
      'UPDATE excel_import_batches SET status = ?, imported_rows = ?, committed_at = NOW() WHERE id = ?',
      [EXCEL_IMPORT_STATUS.COMMITTED, importedCount, importBatchId],
    );

    await recordAuditLog(conn, {
      actorId: actor.id,
      actorRole: actor.role,
      action: 'EXCEL_STUDENT_IMPORT_COMMITTED',
      entityType: 'EXCEL_IMPORT',
      entityId: importBatchId,
      details: {
        batchId: staged.batch_id,
        importedCount,
        duplicateInFileCount,
        alreadyExistsCount,
        invalidCount,
      },
      ipAddress,
    });

    return {
      importBatchId,
      status: EXCEL_IMPORT_STATUS.COMMITTED,
      importedCount,
      skippedCount: allRows.length - importedCount,
      summary: {
        totalRows: allRows.length,
        validCount: validRows.length,
        duplicateInFileCount,
        alreadyExistsCount,
        invalidCount,
      },
      issuedCredentials,
    };
  });
}
