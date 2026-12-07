import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createApp } from '../app';
import { env } from '../config/env';
import { runMigrations } from '../db/migrate';
import { closePool, getPool } from '../db/pool';
import { runSeed } from '../db/seed';
import { getNowInTimezone } from '../utils/timezone';

let dbAvailable = false;

beforeAll(async () => {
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

function shiftIsoDate(dateStr: string, deltaDays: number): string {
  const [y, m, d] = dateStr.split('-').map(Number);
  const dt = new Date(Date.UTC(y!, m! - 1, d! + deltaDays));
  return dt.toISOString().slice(0, 10);
}

describe('Live MySQL E2E — Assessment Day Lock, Past Opened-Question Visibility, MCQ Reveal & Batch Controls', () => {
  it('enforces day-only attempt, opened-question-only past review, post-day MCQ answer reveal, electives, and batch controls', async () => {
    if (!dbAvailable) {
      console.warn('Skipping live MySQL E2E assessment rules test (MySQL unreachable).');
      return;
    }

    const app = createApp();
    const pool = getPool();
    const suffix = Date.now().toString().slice(-6);
    const todayIst = getNowInTimezone('Asia/Kolkata').dateStr;
    const yesterdayIst = shiftIsoDate(todayIst, -1);
    const tomorrowIst = shiftIsoDate(todayIst, 1);

    let batchId: number | null = null;
    let studentUserId: number | null = null;
    let studentId: number | null = null;
    const assessmentIds: number[] = [];

    try {
      const adminLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD });
      expect(adminLogin.status).toBe(200);
      const adminToken = adminLogin.body.data.tokens.accessToken as string;

      // Ensure CSE dept exists
      const [deptRows] = await pool.query(
        "SELECT id FROM departments WHERE code = 'CSE' AND deleted_at IS NULL LIMIT 1",
      );
      let deptId = Number((deptRows as Array<{ id: number }>)[0]?.id ?? 0);
      if (!deptId) {
        const dRes = await request(app)
          .post('/api/v1/admin/departments')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ code: 'CSE', name: 'Computer Science and Engineering' });
        deptId = Number(dRes.body.data.id);
      }

      // Create dedicated test batch
      const batchRes = await request(app)
        .post('/api/v1/admin/batches')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          departmentIds: [deptId],
          name: `RulesTest-${suffix}`,
          academicYear: '2026-2027',
          startDate: yesterdayIst,
        });
      expect(batchRes.status).toBe(201);
      batchId = Number(batchRes.body.data.id);

      // Create & activate test student
      const stuEmail = `rules_${suffix}@nec.edu.in`;
      const stuPwd = 'TestStu@12345';
      const stuRes = await request(app)
        .post('/api/v1/admin/students')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          rollNumber: `RT${suffix}`,
          email: stuEmail,
          fullName: 'Assessment Rules Test Student',
          password: stuPwd,
          departmentId: deptId,
          batchId,
        });
      expect(stuRes.status).toBe(201);
      studentId = Number(stuRes.body.data.id);
      studentUserId = Number(stuRes.body.data.userId);

      // Login as test student
      const stuLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: stuEmail, password: stuPwd });
      expect(stuLogin.status).toBe(200);
      const stuToken = stuLogin.body.data.tokens.accessToken as string;

      // Seed 1 topic + 2 coding Qs + 3 assessments (today, past, future)
      const [topRes] = await pool.query(
        "SELECT id FROM topics WHERE slug = 'greedy-test' LIMIT 1",
      );
      let topicId = Number((topRes as Array<{ id: number }>)[0]?.id ?? 0);
      if (!topicId) {
        const [ins] = await pool.query(
          "INSERT INTO topics (slug, name, description) VALUES ('greedy-test', 'Greedy Algorithms Test', 'Test')",
        );
        topicId = Number((ins as { insertId: number }).insertId);
      }

      const [cq1] = await pool.query(
        `INSERT INTO ai_questions (topic_id, title, description, difficulty, constraints_text, reference_solution, content_hash, time_limit_ms, memory_limit_kb, created_by_source, review_status)
         VALUES (?, ?, 'Return input', 'EASY', '1<=N<=10', 'print(1)', ?, 1000, 128000, 'AI', 'APPROVED')`,
        [topicId, `Coding Q1 ${suffix}`, `h1_${suffix}`],
      );
      const q1Id = Number((cq1 as { insertId: number }).insertId);
      const [cq2] = await pool.query(
        `INSERT INTO ai_questions (topic_id, title, description, difficulty, constraints_text, reference_solution, content_hash, time_limit_ms, memory_limit_kb, created_by_source, review_status)
         VALUES (?, ?, 'Return input 2', 'MEDIUM', '1<=N<=10', 'print(2)', ?, 1000, 128000, 'AI', 'APPROVED')`,
        [topicId, `Coding Q2 ${suffix}`, `h2_${suffix}`],
      );
      const q2Id = Number((cq2 as { insertId: number }).insertId);

      const createAssess = async (title: string, dayNum: number, schedDate: string) => {
        const [ar] = await pool.query(
          `INSERT INTO assessments
            (batch_id, department_id, assessment_kind, title, academic_day_number, scheduled_date, duration_minutes, coding_question_count, mcq_question_count, passing_percent, status, validation_status)
           VALUES (?, ?, 'COURSE_ASSESSMENT', ?, ?, ?, 60, 2, 2, 50.00, 'PUBLISHED', 'VALID')`,
          [batchId, deptId, title, dayNum, schedDate],
        );
        const aid = Number((ar as { insertId: number }).insertId);
        assessmentIds.push(aid);
        await pool.query(
          'INSERT INTO assessment_coding_questions (assessment_id, question_id, slot_order, max_score) VALUES (?, ?, 1, 100), (?, ?, 2, 100)',
          [aid, q1Id, aid, q2Id],
        );
        const [m1] = await pool.query(
          `INSERT INTO mcq_questions (topic_id, batch_id, assessment_id, difficulty, question_text, options_json, correct_option_index, explanation, created_by_source, review_status)
           VALUES (?, ?, ?, 'EASY', ?, '["Opt A","Opt B","Opt C","Opt D"]', 2, 'Opt C is right because invariant X holds.', 'SYSTEM', 'APPROVED')`,
          [topicId, batchId, aid, `MCQ 1 (${title})`],
        );
        const [m2] = await pool.query(
          `INSERT INTO mcq_questions (topic_id, batch_id, assessment_id, difficulty, question_text, options_json, correct_option_index, explanation, created_by_source, review_status)
           VALUES (?, ?, ?, 'MEDIUM', ?, '["1","2","3","4"]', 1, 'Option 2 is valid.', 'SYSTEM', 'APPROVED')`,
          [topicId, batchId, aid, `MCQ 2 (${title})`],
        );
        return {
          aid,
          m1Id: Number((m1 as { insertId: number }).insertId),
          m2Id: Number((m2 as { insertId: number }).insertId),
        };
      };

      const pastAssess = await createAssess(`Past Missed Assess ${suffix}`, 1, yesterdayIst);
      const todayAssess = await createAssess(`Today Assess ${suffix}`, 2, todayIst);
      const futureAssess = await createAssess(`Future Assess ${suffix}`, 3, tomorrowIst);

      // 1. Future assessment cannot be accessed or submitted
      const futureGet = await request(app)
        .get(`/api/v1/student/assessments/${futureAssess.aid}`)
        .set('Authorization', `Bearer ${stuToken}`);
      expect(futureGet.status).toBe(403);

      // 2. Past unopened assessment: can load read-only ONLY with 0 opened questions, cannot open/submit
      const pastUnopenedGet = await request(app)
        .get(`/api/v1/student/assessments/${pastAssess.aid}`)
        .set('Authorization', `Bearer ${stuToken}`);
      expect(pastUnopenedGet.status).toBe(200);
      expect(pastUnopenedGet.body.data.isReadOnly).toBe(true);
      expect(pastUnopenedGet.body.data.canSubmit).toBe(false);
      expect(pastUnopenedGet.body.data.codingQuestions).toEqual([]);
      expect(pastUnopenedGet.body.data.mcqs).toEqual([]);

      const pastOpenPing = await request(app)
        .post(`/api/v1/student/assessments/${pastAssess.aid}/open-question`)
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ questionKind: 'CODING', questionId: q1Id });
      expect(pastOpenPing.status).toBe(403);

      const pastSubmit = await request(app)
        .post(`/api/v1/student/assessments/${pastAssess.aid}/submit`)
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ mcqAnswers: {}, codingAnswers: [] });
      expect(pastSubmit.status).toBe(403);

      // 3. Assigned day assessment: open ONLY Q1 and MCQ1, submit TODAY, verify answers/explanations remain HIDDEN today!
      const openQ1 = await request(app)
        .post(`/api/v1/student/assessments/${todayAssess.aid}/open-question`)
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ questionKind: 'CODING', questionId: q1Id });
      expect(openQ1.status).toBe(200);

      const todaySubmit = await request(app)
        .post(`/api/v1/student/assessments/${todayAssess.aid}/submit`)
        .set('Authorization', `Bearer ${stuToken}`)
        .send({
          mcqAnswers: { [String(todayAssess.m1Id)]: 2 },
          codingAnswers: [{ questionId: q1Id, language: 'PYTHON', sourceCode: 'print("submitted_today_solution")' }],
        });
      expect(todaySubmit.status).toBe(201);
      // Rule 3: Even right after submitting on today's assessment day, answersRevealed MUST be false and explanations/correctOptionIndex omitted!
      expect(todaySubmit.body.data.answersRevealed).toBe(false);
      expect(todaySubmit.body.data.mcqReview[0].correctOptionIndex).toBeUndefined();
      expect(todaySubmit.body.data.mcqReview[0].isCorrect).toBeUndefined();
      expect(todaySubmit.body.data.mcqReview[0].explanation).toBeUndefined();
      expect(todaySubmit.body.data.submittedCodingAnswers[0].sourceCode).toBe(
        'print("submitted_today_solution")',
      );

      // 4. Advance this assessment into the past (simulate assessment day has ended):
      // Rule 2 & 3: NOW student sees ONLY Q1 + submitted sourceCode + MCQ1 (NOT Q2 or MCQ2!), AND correct answers + explanation are revealed!
      await pool.query('UPDATE assessments SET scheduled_date = ? WHERE id = ?', [
        yesterdayIst,
        todayAssess.aid,
      ]);
      const endedGet = await request(app)
        .get(`/api/v1/student/assessments/${todayAssess.aid}`)
        .set('Authorization', `Bearer ${stuToken}`);
      expect(endedGet.status).toBe(200);
      expect(endedGet.body.data.accessState).toBe('PAST_READ_ONLY');
      expect(endedGet.body.data.canSubmit).toBe(false);
      expect(endedGet.body.data.answersRevealed).toBe(true);
      expect(endedGet.body.data.codingQuestions.map((q: { id: number }) => q.id)).toEqual([q1Id]);
      expect(endedGet.body.data.mcqs.map((m: { id: number }) => m.id)).toEqual([todayAssess.m1Id]);
      expect(endedGet.body.data.mcqReview).toHaveLength(1);
      expect(endedGet.body.data.mcqReview[0].correctOptionIndex).toBe(2);
      expect(endedGet.body.data.mcqReview[0].isCorrect).toBe(true);
      expect(endedGet.body.data.mcqReview[0].explanation).toContain('invariant X holds');
      expect(endedGet.body.data.submittedCodingAnswers[0].sourceCode).toBe(
        'print("submitted_today_solution")',
      );

      // 5. Admin dashboard batch filter isolates cleanly
      const dashFiltered = await request(app)
        .get(`/api/v1/admin/dashboard?batchId=${batchId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(dashFiltered.status).toBe(200);
      expect(dashFiltered.body.data.selectedBatchId).toBe(batchId);
      expect(dashFiltered.body.data.students).toBe(1);

      // 6. Electives update works cleanly
      const elecPut = await request(app)
        .put('/api/v1/student/electives')
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ courseCodes: ['23SH01E', '23SH03E'] });
      expect(elecPut.status).toBe(200);
      expect(elecPut.body.data.map((r: { courseCode: string }) => r.courseCode)).toEqual([
        '23SH01E',
        '23SH03E',
      ]);

      // 7. Batch deletion requires exact batch name confirmation & succeeds safely
      const delBad = await request(app)
        .delete(`/api/v1/admin/batches/${batchId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ confirmBatchName: 'wrong-name' });
      expect(delBad.status).toBe(400);

      const delGood = await request(app)
        .delete(`/api/v1/admin/batches/${batchId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ confirmBatchName: `RulesTest-${suffix}` });
      expect(delGood.status).toBe(200);
      expect(delGood.body.data.deleted).toBe(true);
    } finally {
      if (assessmentIds.length > 0) {
        await pool.query(`DELETE FROM assessments WHERE id IN (${assessmentIds.map(() => '?').join(',')})`, assessmentIds);
      }
      if (studentId) {
        await pool.query('DELETE FROM student_batch_assignments WHERE student_id = ?', [studentId]);
        await pool.query('DELETE FROM student_streaks WHERE student_id = ?', [studentId]);
        await pool.query('DELETE FROM students WHERE id = ?', [studentId]);
      }
      if (studentUserId) {
        await pool.query('DELETE FROM users WHERE id = ?', [studentUserId]);
      }
      if (batchId) {
        await pool.query('DELETE FROM batch_departments WHERE batch_id = ?', [batchId]);
        await pool.query('DELETE FROM batches WHERE id = ?', [batchId]);
      }
    }
  });
});
