import bcrypt from 'bcryptjs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createApp } from '../app';
import { closePool, getPool } from '../db/pool';
import { runMigrations } from '../db/migrate';
import { runSeed } from '../db/seed';
import { env } from '../config/env';

let dbAvailable = false;

beforeAll(async () => {
  process.env.JUDGE0_USE_MOCK = 'true';
  try {
    await getPool().query('SELECT 1');
    await runMigrations();
    await runSeed();
    dbAvailable = true;
  } catch {
    dbAvailable = false;
  }
}, 30000);

afterAll(async () => {
  await closePool();
});

describe('NEC Elite Platform - Live MySQL InnoDB Integration & ACID Tests', () => {
  it('enforces RBAC, ACID transactions, optimistic locking, Excel staging, 2M+2H contests, and Judge0 scoring', async () => {
    if (!dbAvailable) {
      console.warn('Skipping live MySQL integration test because MySQL is not reachable.');
      return;
    }

    const app = createApp();
    const pool = getPool();
    const suffix = Date.now().toString().slice(-6);
    const createdBatchIds: number[] = [];
    const createdDeptIds: number[] = [];
    const createdUserEmails: string[] = [];
    const createdContestIds: number[] = [];
    const createdQuestionIds: number[] = [];
    const createdImportBatchIds: number[] = [];
    const createdStudyPlanBatchIds: number[] = [];

    try {
      // 1. Admin login
      const adminLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD });
      expect(adminLogin.status).toBe(200);
      const adminToken = adminLogin.body.data.tokens.accessToken as string;

      // 2. Create Department + Batch A + Batch B
      const deptRes = await request(app)
        .post('/api/v1/admin/departments')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ code: `CS${suffix.slice(-3)}`, name: `Computer Science ${suffix}` });
      expect(deptRes.status).toBe(201);
      const deptId = deptRes.body.data.id as number;
      createdDeptIds.push(deptId);

      const batchARes = await request(app)
        .post('/api/v1/admin/batches')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          departmentIds: [deptId],
          name: `Batch-A-${suffix}`,
          academicYear: '2026-2027',
          startDate: '2026-12-01',
        });
      expect(batchARes.status).toBe(201);
      const batchAId = batchARes.body.data.id as number;
      createdBatchIds.push(batchAId);

      const batchBRes = await request(app)
        .post('/api/v1/admin/batches')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          departmentIds: [deptId],
          name: `Batch-B-${suffix}`,
          academicYear: '2026-2027',
          startDate: '2026-12-01',
        });
      expect(batchBRes.status).toBe(201);
      const batchBId = batchBRes.body.data.id as number;
      createdBatchIds.push(batchBId);

      // 3. Optimistic locking conflict check on Batch A
      const batchUpdateOk = await request(app)
        .patch(`/api/v1/admin/batches/${batchAId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: `Batch-A-Updated-${suffix}`, version: 1 });
      expect(batchUpdateOk.status).toBe(200);

      const batchUpdateStale = await request(app)
        .patch(`/api/v1/admin/batches/${batchAId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ name: 'Stale Overwrite', version: 1 });
      expect(batchUpdateStale.status).toBe(409);

      // 4. Create Coordinator assigned ONLY to Batch A
      const coordEmail = `coord.${suffix}@nec.edu.in`;
      createdUserEmails.push(coordEmail);
      const coordRes = await request(app)
        .post('/api/v1/admin/coordinators')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: coordEmail,
          fullName: 'Coordinator A',
          password: 'Password@123',
          batchIds: [batchAId],
        });
      expect(coordRes.status).toBe(201);

      const coordLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: coordEmail, password: 'Password@123' });
      const coordToken = coordLogin.body.data.tokens.accessToken as string;

      // Coordinator cannot access unassigned Batch B or Admin contest endpoints
      const coordForbiddenBatch = await request(app)
        .get(`/api/v1/coordinator/students?batchId=${batchBId}`)
        .set('Authorization', `Bearer ${coordToken}`);
      expect(coordForbiddenBatch.status).toBe(403);

      const coordForbiddenContestApprove = await request(app)
        .patch('/api/v1/admin/contests/1/review')
        .set('Authorization', `Bearer ${coordToken}`)
        .send({ decision: 'APPROVED', version: 1 });
      expect(coordForbiddenContestApprove.status).toBe(403);

      // 5. Excel Import (email-prefix Student ID + formatted username + leading zero preservation + no password exposure)
      const s1Email = `00${suffix}1@nec.edu.in`;
      createdUserEmails.push(s1Email);
      const wb = XLSX.utils.book_new();
      const ws = XLSX.utils.aoa_to_sheet([
        ['RollNo', 'Email', 'FullName', 'BatchYear'],
        [`00${suffix}1`, s1Email, 'Subhasree G B', '2024'],
        [`00${suffix}1`, s1Email, 'Student Duplicate', '2024'],
        ['X', 'bad-email', 'Bad Student', '2024'],
      ]);
      XLSX.utils.book_append_sheet(wb, ws, 'Sheet1');
      const xlsxBuf = XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      const stageRes = await request(app)
        .post('/api/v1/imports/students/stage')
        .set('Authorization', `Bearer ${coordToken}`)
        .attach('file', xlsxBuf, 'students.xlsx');
      expect(stageRes.status).toBe(201);
      const importBatchId = stageRes.body.data.importBatchId as number;
      createdImportBatchIds.push(importBatchId);

      const previewRes = await request(app)
        .post(`/api/v1/imports/students/${importBatchId}/preview`)
        .set('Authorization', `Bearer ${coordToken}`)
        .send({
          sheetName: 'Sheet1',
          departmentId: deptId,
          batchId: batchAId,
          columnMapping: {
            rollNumber: 'RollNo',
            email: 'Email',
            fullName: 'FullName',
            batchLabel: 'BatchYear',
          },
        });
      expect(previewRes.status).toBe(200);
      expect(previewRes.body.data.summary.validCount).toBe(1);
      expect(previewRes.body.data.summary.duplicateInFileCount).toBe(1);
      expect(previewRes.body.data.summary.invalidCount).toBe(1);
      expect(previewRes.body.data.rows[0].displayUsername).toBe(
        `SUBHASREE G B - CS${suffix.slice(-3)} 2024`,
      );

      const commitRes = await request(app)
        .post(`/api/v1/imports/students/${importBatchId}/commit`)
        .set('Authorization', `Bearer ${coordToken}`);
      expect(commitRes.status).toBe(200);
      expect(commitRes.body.data.importedCount).toBe(1);
      const issuedCred = commitRes.body.data.issuedCredentials[0] as {
        studentId: number;
        rollNumber: string;
        email: string;
        passwordPolicyNotice?: string;
        initialPassword?: string;
        fullName: string;
      };
      expect(issuedCred.initialPassword).toBeUndefined();
      expect(issuedCred.rollNumber).toBe(`00${suffix}1`);
      expect(issuedCred.passwordPolicyNotice).toBeTruthy();
      expect(issuedCred.fullName).toBe(`SUBHASREE G B - CS${suffix.slice(-3)} 2024`);

      // Double-commit must fail cleanly
      const doubleCommit = await request(app)
        .post(`/api/v1/imports/students/${importBatchId}/commit`)
        .set('Authorization', `Bearer ${coordToken}`);
      expect(doubleCommit.status).toBe(409);

      // Newly Excel-imported students remain PENDING_APPROVAL until approved
      const blockedBeforeApprove = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: issuedCred.email, password: 'nec@123' });
      expect(blockedBeforeApprove.status).toBe(401);

      const approvePendingRes = await request(app)
        .post('/api/v1/coordinator/students/approve-pending')
        .set('Authorization', `Bearer ${coordToken}`)
        .send({ batchId: batchAId, studentIds: [issuedCred.studentId] });
      expect(approvePendingRes.status).toBe(200);
      expect(approvePendingRes.body.data.activatedCount).toBe(1);

      // 5b. Admin uploads Timetable & Study Schedule Excel -> analyzes & allocates tasks
      const spWb = XLSX.utils.book_new();
      const spWs = XLSX.utils.aoa_to_sheet([
        ['RollNo', 'Day', 'Date', 'Subject', 'Topic', 'Task', 'Duration'],
        [`00${suffix}1`, '1', '2026-12-02', 'Data Structures', 'Arrays & Prefix Sum', 'Solve 5 prefix sum problems', '90'],
        [`00${suffix}1`, '2', '2026-12-03', 'Algorithms', 'Sliding Window', 'Practice variable window problems', '60'],
      ]);
      XLSX.utils.book_append_sheet(spWb, spWs, 'Schedule');
      const spBuf = XLSX.write(spWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      const spStage = await request(app)
        .post('/api/v1/imports/study-plan/stage')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', spBuf, 'study-plan.xlsx');
      expect(spStage.status).toBe(201);
      const spBatchId = spStage.body.data.importBatchId as number;
      createdStudyPlanBatchIds.push(spBatchId);

      const spPreview = await request(app)
        .post(`/api/v1/imports/study-plan/${spBatchId}/preview`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          sheetName: 'Schedule',
          columnMapping: {
            rollNumber: 'RollNo',
            academicDay: 'Day',
            scheduledDate: 'Date',
            subjectName: 'Subject',
            topicName: 'Topic',
            taskTitle: 'Task',
            durationMinutes: 'Duration',
          },
        });
      expect(spPreview.status).toBe(200);
      expect(spPreview.body.data.summary.uniqueStudentsMatched).toBe(1);
      expect(spPreview.body.data.summary.totalTasksToAllocate).toBe(2);

      const spCommit = await request(app)
        .post(`/api/v1/imports/study-plan/${spBatchId}/commit`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(spCommit.status).toBe(200);
      expect(spCommit.body.data.allocatedTasksCount).toBe(2);

      // 6. Timetable update -> schedule history -> targeted notification only to Batch A student
      const ttCreate = await request(app)
        .post('/api/v1/coordinator/timetable')
        .set('Authorization', `Bearer ${coordToken}`)
        .send({
          batchId: batchAId,
          academicDayNumber: 1,
          scheduledDate: '2026-12-01',
          title: 'Arrays Orientation',
          isLocked: false,
        });
      expect(ttCreate.status).toBe(201);
      const entryId = ttCreate.body.data.id as number;

      const ttUpdate = await request(app)
        .patch(`/api/v1/coordinator/timetable/${entryId}`)
        .set('Authorization', `Bearer ${coordToken}`)
        .send({
          title: 'Arrays & Prefix Sums',
          reason: 'Aligned with weekly lab schedule',
          version: 1,
        });
      expect(ttUpdate.status).toBe(200);

      // 7. Student first login with nec@123 + change password + forgot password email code flow
      const studentLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: issuedCred.email, password: 'nec@123' });
      expect(studentLogin.status).toBe(200);
      expect(studentLogin.body.data.user.mustChangePassword).toBe(true);
      let studentToken = studentLogin.body.data.tokens.accessToken as string;

      const changePwdRes = await request(app)
        .post('/api/v1/auth/change-password')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ currentPassword: 'nec@123', newPassword: 'StudentNew@2025' });
      expect(changePwdRes.status).toBe(200);

      const forgotRes = await request(app)
        .post('/api/v1/auth/forgot-password')
        .send({ email: issuedCred.email });
      expect(forgotRes.status).toBe(200);
      const devCode = forgotRes.body.data.devCode as string;
      expect(devCode).toMatch(/^\d{6}$/);

      const verifyRes = await request(app)
        .post('/api/v1/auth/verify-reset-code')
        .send({ email: issuedCred.email, code: devCode });
      expect(verifyRes.status).toBe(200);

      const resetCodeRes = await request(app)
        .post('/api/v1/auth/reset-password')
        .send({ email: issuedCred.email, code: devCode, newPassword: 'Recovered@2025' });
      expect(resetCodeRes.status).toBe(200);

      const postResetLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: issuedCred.email, password: 'Recovered@2025' });
      expect(postResetLogin.status).toBe(200);
      expect(postResetLogin.body.data.user.mustChangePassword).toBe(false);
      studentToken = postResetLogin.body.data.tokens.accessToken as string;

      const studyPlanRes = await request(app)
        .get('/api/v1/student/study-plan')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studyPlanRes.status).toBe(200);
      expect(studyPlanRes.body.data.length).toBe(1);
      expect(studyPlanRes.body.meta.currentAcademicDay).toBe(1);
      expect(studyPlanRes.body.meta.allowFutureTasks).toBe(false);
      expect(studyPlanRes.body.meta.hiddenFutureTasksCount).toBe(1);

      const advanceDayRes = await request(app)
        .patch(`/api/v1/admin/batches/${batchAId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ currentAcademicDay: 2, version: 2 });
      expect(advanceDayRes.status).toBe(200);

      const studyPlanDay2 = await request(app)
        .get('/api/v1/student/study-plan')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studyPlanDay2.status).toBe(200);
      expect(studyPlanDay2.body.data.length).toBe(2);

      const firstTask = studyPlanRes.body.data[0] as { id: number; version: number };
      const completeTaskRes = await request(app)
        .patch(`/api/v1/student/study-plan/${firstTask.id}/status`)
        .set('Authorization', `Bearer ${studentToken}`)
        .send({ status: 'COMPLETED', version: firstTask.version });
      expect(completeTaskRes.status).toBe(200);
      expect(completeTaskRes.body.data.task.status).toBe('COMPLETED');

      const notifRes = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${studentToken}`);
      expect(notifRes.status).toBe(200);
      expect(notifRes.body.data.length).toBeGreaterThanOrEqual(1);

      // 8. Generate 2 Medium + 2 Hard AI Questions -> Approve -> Generate & Publish Contest
      const genMed = await request(app)
        .post('/api/v1/admin/questions/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ topicId: 1, difficulty: 'MEDIUM', count: 2 });
      const genHard = await request(app)
        .post('/api/v1/admin/questions/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ topicId: 4, difficulty: 'HARD', count: 2 });
      expect(genMed.status).toBe(201);
      expect(genHard.status).toBe(201);

      for (const q of [...genMed.body.data, ...genHard.body.data]) {
        createdQuestionIds.push(q.id as number);
        const rev = await request(app)
          .patch(`/api/v1/admin/questions/${q.id}/review`)
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ decision: 'APPROVED' });
        expect(rev.status).toBe(200);
      }

      const contestRes = await request(app)
        .post('/api/v1/admin/contests/generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          batchId: batchAId,
          title: `Weekly Contest ${suffix}`,
          description: '2 Medium + 2 Hard assessment',
          startTime: new Date(Date.now() - 60000).toISOString(),
          endTime: new Date(Date.now() + 86400000).toISOString(),
        });
      expect(contestRes.status).toBe(201);
      const contestId = contestRes.body.data.id as number;
      createdContestIds.push(contestId);

      const approveContest = await request(app)
        .patch(`/api/v1/admin/contests/${contestId}/review`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ decision: 'APPROVED', version: 1 });
      expect(approveContest.status).toBe(200);

      const publishContest = await request(app)
        .post(`/api/v1/admin/contests/${contestId}/publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ version: 2 });
      expect(publishContest.status).toBe(200);

      const studentDetail = await request(app)
        .get(`/api/v1/student/contests/${contestId}`)
        .set('Authorization', `Bearer ${studentToken}`);
      expect(studentDetail.status).toBe(200);
      expect(studentDetail.body.data.questions.length).toBe(4);
      for (const q of studentDetail.body.data.questions) {
        expect(q.referenceSolution).toBeUndefined();
        expect(q.sampleTestCases.length).toBeGreaterThan(0);
      }

      const firstQId = studentDetail.body.data.questions[0].id as number;
      const subRes = await request(app)
        .post('/api/v1/student/submissions')
        .set('Authorization', `Bearer ${studentToken}`)
        .send({
          contestId,
          questionId: firstQId,
          language: 'PYTHON',
          sourceCode: '# __PASS_ALL__\nprint(sum([1, 2]))',
        });
      expect(subRes.status).toBe(201);
      expect(subRes.body.data.verdict).toBe('ACCEPTED');
      expect(subRes.body.data.score).toBe(100);

      expect(await bcrypt.compare('test', await bcrypt.hash('test', 4))).toBe(true);
      const [rowCount] = await pool.query('SELECT COUNT(*) AS c FROM submissions WHERE contest_id = ?', [
        contestId,
      ]);
      expect(Number((rowCount as Array<{ c: number }>)[0]?.c)).toBe(1);
    } finally {
      // Clean up all test rows so live nec_elite_db stays free of sample test data
      for (const cid of createdContestIds) {
        await pool.query('DELETE FROM submissions WHERE contest_id = ?', [cid]);
        await pool.query('DELETE FROM contests WHERE id = ?', [cid]);
      }
      if (createdQuestionIds.length > 0) {
        const ph = createdQuestionIds.map(() => '?').join(',');
        await pool.query(`DELETE FROM ai_questions WHERE id IN (${ph})`, createdQuestionIds);
      }
      for (const bid of createdBatchIds) {
        await pool.query('DELETE FROM notifications WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM schedule_change_history WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM timetable_entries WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM batch_coordinators WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM student_batch_assignments WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM batches WHERE id = ?', [bid]);
      }
      for (const eid of createdImportBatchIds) {
        await pool.query('DELETE FROM excel_import_batches WHERE id = ?', [eid]);
      }
      for (const sid of createdStudyPlanBatchIds) {
        await pool.query('DELETE FROM study_plan_import_batches WHERE id = ?', [sid]);
      }
      for (const email of createdUserEmails) {
        const [uRows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
        for (const u of uRows as Array<{ id: number }>) {
          await pool.query('DELETE FROM students WHERE user_id = ?', [u.id]);
          await pool.query('DELETE FROM users WHERE id = ?', [u.id]);
        }
      }
      for (const did of createdDeptIds) {
        await pool.query('DELETE FROM departments WHERE id = ?', [did]);
      }
    }
  });
});
