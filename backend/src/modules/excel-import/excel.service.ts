import bcrypt from 'bcryptjs';
import { RowDataPacket } from 'mysql2/promise';
import * as XLSX from 'xlsx';
import {
  DEFAULT_STUDENT_PASSWORD,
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
import {
  allocateExistingCurriculumToStudentInTx,
  deriveNameFromEmail,
  deriveRollNumberFromEmail,
  formatStudentDisplayName,
  normalizeDeptToken,
} from '../students/student-identity';
import { upsertStudentElectivesInTx } from '../study-plan/electives.service';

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
  department_id: number | null;
  sheet_row_number: number;
  roll_number: string;
  email: string;
  full_name: string;
  department_code: string | null;
  display_username: string | null;
  phone: string | null;
  row_status: ExcelRowStatus;
  errors_json: string | string[];
}

interface BatchDeptLookupRow extends RowDataPacket {
  id: number;
  code: string;
  email_code: string | null;
  name: string;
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

  const headers = Array.from(new Set(normalizedRows.flatMap((row) => Object.keys(row))));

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
    departmentId?: number | null;
    batchId: number;
    columnMapping: {
      rollNumber?: string;
      email: string;
      fullName?: string;
      departmentCode?: string;
      batchLabel?: string;
      phone?: string;
      electives?: string;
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

  const targetBatchRows = await queryRows<
    RowDataPacket & { id: number; name: string; department_id: number | null }
  >(
    pool,
    'SELECT id, name, department_id FROM batches WHERE id = ? AND deleted_at IS NULL LIMIT 1',
    [body.batchId],
  );
  const targetBatch = targetBatchRows[0];
  if (!targetBatch) {
    throw new NotFoundError('Target batch not found');
  }

  const batchDepartments = await queryRows<BatchDeptLookupRow>(
    pool,
    `SELECT d.id, d.code, d.email_code, d.name
     FROM departments d
     WHERE d.deleted_at IS NULL
       AND (
         d.id = ?
         OR EXISTS (SELECT 1 FROM batch_departments bd WHERE bd.batch_id = ? AND bd.department_id = d.id)
       )
     ORDER BY d.id ASC`,
    [targetBatch.department_id ?? 0, body.batchId],
  );

  const deptByToken = new Map<string, BatchDeptLookupRow>();
  const deptById = new Map<number, BatchDeptLookupRow>();
  const deptByEmailCode = new Map<string, BatchDeptLookupRow>();
  for (const d of batchDepartments) {
    deptById.set(Number(d.id), d);
    deptByToken.set(d.code.trim().toUpperCase(), d);
    deptByToken.set(normalizeDeptToken(d.code), d);
    deptByToken.set(normalizeDeptToken(d.name), d);
    if (d.email_code && d.email_code.trim()) {
      deptByEmailCode.set(d.email_code.trim().toUpperCase(), d);
    }
  }

  const fallbackDepartment =
    (body.departmentId ? deptById.get(body.departmentId) : undefined) ??
    (batchDepartments.length === 1 ? batchDepartments[0] : undefined) ??
    null;

  if (body.departmentId && !deptById.has(body.departmentId)) {
    throw new ValidationError(`Selected department does not belong to batch "${targetBatch.name}"`);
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
    departmentId: number | null;
    departmentCode: string | null;
    rollNumber: string;
    email: string;
    fullName: string;
    displayUsername: string;
    phone: string | null;
    electivesText: string | null;
    rowStatus: ExcelRowStatus;
    errors: string[];
  }> = [];

  let validCount = 0;
  let duplicateInFileCount = 0;
  let alreadyExistsCount = 0;
  let invalidCount = 0;

  sheetRows.forEach((raw, index) => {
    const rowNumber = index + 2;
    const email = normalizeCellValue(raw[body.columnMapping.email]).toLowerCase();
    // Derive Student ID strictly from the email prefix before '@' (preserving leading zeros)
    const rollNumber = email ? deriveRollNumberFromEmail(email) : '';
    const rawName = body.columnMapping.fullName
      ? normalizeCellValue(raw[body.columnMapping.fullName])
      : '';
    const rawDept = body.columnMapping.departmentCode
      ? normalizeCellValue(raw[body.columnMapping.departmentCode])
      : '';
    const rawBatchOverride = body.columnMapping.batchLabel
      ? normalizeCellValue(raw[body.columnMapping.batchLabel])
      : '';
    const phone = body.columnMapping.phone
      ? normalizeCellValue(raw[body.columnMapping.phone]) || null
      : null;
    const electivesText = body.columnMapping.electives
      ? normalizeCellValue(raw[body.columnMapping.electives]) || null
      : null;

    const errors: string[] = [];
    if (!email || !emailRegex.test(email)) {
      errors.push('Invalid or missing email');
    }
    if (!rollNumber || !rollRegex.test(rollNumber)) {
      errors.push('Invalid or missing roll number');
    }

    let resolvedDept: BatchDeptLookupRow | null = null;
    if (rawDept) {
      resolvedDept =
        deptByToken.get(rawDept.trim().toUpperCase()) ??
        deptByToken.get(normalizeDeptToken(rawDept)) ??
        null;
      if (!resolvedDept) {
        errors.push(`Department "${rawDept}" is not mapped to batch "${targetBatch.name}"`);
      }
    } else if (email) {
      // Configurable email department-code matching (e.g., 24104003 -> 104 -> CSE, 24105xxx -> 105 -> IT)
      const localPart = (email.split('@')[0] ?? '').toUpperCase();
      for (const [eCode, dObj] of deptByEmailCode.entries()) {
        if (localPart.includes(eCode)) {
          resolvedDept = dObj;
          break;
        }
      }
      if (!resolvedDept && fallbackDepartment) {
        resolvedDept = fallbackDepartment;
      } else if (!resolvedDept) {
        errors.push('Department is required (map a Department column or configure department email code)');
      }
    } else if (fallbackDepartment) {
      resolvedDept = fallbackDepartment;
    } else {
      errors.push('Department is required (select a department or map a Department column)');
    }

    // Use Excel full name when provided; safely extract normalized email username fallback when omitted
    const effectiveName =
      rawName && rawName.length >= 2
        ? rawName
        : email
          ? deriveNameFromEmail(email)
          : '';
    if (!effectiveName || effectiveName.length < 2) {
      errors.push('Student name or valid email is required to establish student profile name');
    }
    if (phone && !/^[0-9+\-\s()]{7,20}$/.test(phone)) {
      errors.push(`Invalid phone number format "${phone}"`);
    }

    const displayUsername = resolvedDept
      ? formatStudentDisplayName(
          effectiveName,
          resolvedDept.code,
          rawBatchOverride || targetBatch.name,
          rollNumber,
        )
      : effectiveName;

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
      departmentId: resolvedDept ? Number(resolvedDept.id) : null,
      departmentCode: resolvedDept ? resolvedDept.code : rawDept || null,
      rollNumber,
      email,
      fullName: effectiveName,
      displayUsername,
      phone,
      electivesText,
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
          (import_batch_id, department_id, sheet_row_number, roll_number, email, full_name, department_code, display_username, phone, electives_text, row_status, errors_json)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          importBatchId,
          row.departmentId,
          row.rowNumber,
          row.rollNumber,
          row.email,
          row.fullName,
          row.departmentCode,
          row.displayUsername,
          row.phone,
          row.electivesText,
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
        fallbackDepartment ? Number(fallbackDepartment.id) : null,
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
    `SELECT id, department_id, sheet_row_number, roll_number, email, full_name, department_code, display_username, phone, row_status, errors_json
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
    departmentCode: r.department_code,
    displayUsername: r.display_username ?? r.full_name,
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
    if (staged.status !== EXCEL_IMPORT_STATUS.VALIDATED || !staged.batch_id) {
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

    const defaultPassword = DEFAULT_STUDENT_PASSWORD;
    const defaultPasswordHash = await bcrypt.hash(defaultPassword, 10);

    let importedCount = 0;
    const issuedCredentials: IssuedStudentCredentialDto[] = [];
    for (const row of validRows) {
      const targetDeptId = row.department_id ?? staged.department_id;
      if (!targetDeptId) {
        throw new ValidationError(`Missing resolved department for row ${row.sheet_row_number}`);
      }
      const displayUsername = (row.display_username || row.full_name).slice(0, 120);

      const userRes = await executeStatement(
        conn,
        'INSERT INTO users (email, password_hash, full_name, role, status, must_change_password) VALUES (?, ?, ?, ?, ?, 1)',
        [
          row.email,
          defaultPasswordHash,
          displayUsername,
          ROLES.STUDENT,
          USER_STATUS.PENDING_APPROVAL,
        ],
      );
      const userId = Number(userRes.insertId);

      const studentRes = await executeStatement(
        conn,
        'INSERT INTO students (user_id, roll_number, department_id, phone) VALUES (?, ?, ?, ?)',
        [userId, row.roll_number, targetDeptId, row.phone],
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

      await allocateExistingCurriculumToStudentInTx(
        conn,
        studentId,
        Number(targetDeptId),
        Number(staged.batch_id),
      );

      if (row.electives_text && staged.batch_id) {
        const codes = String(row.electives_text)
          .split(/[,;\s]+/)
          .map((c) => c.trim().toUpperCase())
          .filter((c) => /^(23SH01E|23SH02E|23SH03E|23SH06E)$/.test(c));
        if (codes.length > 0) {
          await upsertStudentElectivesInTx(conn, {
            batchId: Number(staged.batch_id),
            studentId,
            courseCodes: codes,
            source: 'EXCEL_IMPORT',
            assignedById: actor.id,
          });
        }
      }

      issuedCredentials.push({
        studentId,
        rollNumber: row.roll_number,
        fullName: displayUsername,
        email: row.email,
        passwordPolicyNotice: 'Temporary initial password assigned securely; change on first login.',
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
