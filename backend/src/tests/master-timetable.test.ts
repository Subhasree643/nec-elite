import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createApp } from '../app';
import { env } from '../config/env';
import { runMigrations } from '../db/migrate';
import { closePool, getPool } from '../db/pool';
import { runSeed } from '../db/seed';
import { parseMasterTimetableWorkbook } from '../modules/study-plan/master-timetable.parser';

function buildReferenceMasterWorkbookBuffer(): Buffer {
  const rows: unknown[][] = [
    ['Elite Squad 4th Semester Master Timetable: AI&DS, CSE and IT', '', ''],
    ['', '', ''],
    ['Block', 'Days', 'Courses'],
    ['Foundation courses', 'Days 1-29', 'Problem Solving Techniques (5 days), Python (4), OOP (4), Data Structures (7), COA (4), Operating Systems (5)'],
    ['Common Courses for AI&DS, CSE and IT (Days 1-69, Aptitude daily across Days 1-89)', '', '', '', '', '', ''],
    ['', '', '', '', '', '', ''],
    ['Days', 'Course Name', 'Duration', 'Online Courses to Learn', 'Practice Taken In', 'Company Problems Asked ', 'Assessment (Proctored)'],
    ['Days 1-5', '23CS11C Problem Solving Techniques', '5 days', 'NPTEL: Problem Solving Through Programming in C', 'LeetCode: 455, 55, 45', 'LC 322 Coin Change: Amazon, Google', 'Day 5: timed test, 90 min, 3 problems'],
    ['Days 49-53', '23AD43C / 23IT35C Computer Networks', '5 days', 'NPTEL: Computer Networks', 'LeetCode: 468, 93, 535', 'TCP vs UDP: Cisco', 'Day 53: 30-question CN quiz'],
    ['Days 1-89 (daily)', '23GN04C Aptitude Excellence', '45 min daily', 'NPTEL: Quantitative Aptitude', 'IndiaBix, PrepInsta', 'Time and work: TCS NQT', 'Every Saturday: 30-question test'],
    ['AI & Data Science: Department Courses (Days 70-89)', '', '', '', '', '', ''],
    ['', '', '', '', '', '', ''],
    ['Days', 'Course Name', 'Duration', 'Online Courses to Learn', 'Practice Taken In', 'Company Problems Asked Usually (reported)', 'Assessment (Proctored)'],
    ['Days 70-74', '23AD42C Data Exploration and Visualization', '5 days', 'NPTEL: Data Analytics with Python', 'Kaggle Learn: Data Visualization', 'Design a dashboard: Amazon', 'Day 74: dashboard and EDA demo'],
    ['Days 75-82', '23AD44C Machine Learning', '8 days', 'NPTEL: Introduction to Machine Learning', 'Kaggle: Titanic, House Prices', 'Bias-variance tradeoff: Amazon', 'Day 82: 30-question ML quiz'],
    ['Days 88-89', 'Total Quality Management', '2 days', 'NPTEL: Total Quality Management', 'DMAIC mini-case', 'Explain PDCA: TCS', 'Day 89: 30-question quiz'],
    ['Information Technology: Department Courses (Days 70-89)', '', '', '', '', '', ''],
    ['', '', '', '', '', '', ''],
    ['Days', 'Course Name', 'Duration', 'Online Courses to Learn', 'Practice Taken In', 'Company Problems Asked Usually (reported)', 'Assessment (Proctored)'],
    ['Days 70-73', '23IT42C Business Process Modeling', '4 days', 'Coursera: Process Mining', 'Camunda Modeler BPMN 2.0', 'Pool vs lane: Infosys', 'Day 73: BPMN model submission'],
    ['Days 79-89', 'Contest and Placement Buffer (IT)', '11 days', 'LeetCode and Codeforces contest practice', 'LeetCode Weekly contests', 'Mixed DSA fundamentals', 'Weekly mock contest (2 hrs)'],
    ['Computer Science and Engineering: Department Courses (Days 70-89)', '', '', '', '', '', ''],
    ['', '', '', '', '', '', ''],
    ['Days', 'Course Name', 'Duration', 'Online Courses to Learn', 'Practice Taken In', 'Company Problems Asked Usually (reported)', 'Assessment (Proctored)'],
    ['Days 70-75', '23CS42C Cryptography and Cyber Security', '6 days', 'NPTEL: Cryptography and Network Security', 'TryHackMe, PortSwigger', 'RSA key generation: Cisco', 'Day 75: RSA and AES demo viva'],
    ['Days 82-89', 'Contest and Placement Buffer (CSE)', '8 days', 'LeetCode and Codeforces contest practice', 'LeetCode Weekly contests', 'Mixed DSA fundamentals', 'Weekly mock contest (2 hrs)'],
    ['Day', 'Course', 'Topic and activity'],
    ['1', '23CS11C Problem Solving Techniques', 'Greedy: interval scheduling, exchange arguments'],
    ['49', '23AD43C / 23IT35C Computer Networks', 'OSI and TCP/IP, IP addressing, subnetting'],
    ['Day', 'Course', 'Topic and activity'],
    ['70', '23AD42C Data Exploration and Visualization', 'Visualization principles, chart choice, Matplotlib'],
    ['75', '23AD44C Machine Learning', 'ML types, linear regression, gradient descent'],
    ['88', 'Total Quality Management', 'Deming, PDCA, Kaizen, 5S, ISO 9001'],
    ['Day', 'Course', 'Topic and activity'],
    ['70', '23IT42C Business Process Modeling', 'BPM concepts, BPMN basics'],
    ['79', 'Contest and Placement Buffer', 'Weekly mock contest, mock interview, project and resume work, weak-topic repair'],
    ['Day', 'Course', 'Topic and activity'],
    ['70', '23CS42C Cryptography and Cyber Security', 'Classical ciphers, number theory'],
    ['82', 'Contest and Placement Buffer', 'Weekly mock contest, mock interview, project and resume work, weak-topic repair'],
  ];

  const wb = XLSX.utils.book_new();
  const ws = XLSX.utils.aoa_to_sheet(rows);
  XLSX.utils.book_append_sheet(wb, ws, 'Master Timetable');
  return XLSX.write(wb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;
}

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
});

afterAll(async () => {
  await closePool();
});

describe('Department-Wise Master Timetable Workbook Parser & ACID Allocator', () => {
  it('parses the reference timetable format, course-code aliases, daily aptitude, and disambiguated buffer blocks', () => {
    const buf = buildReferenceMasterWorkbookBuffer();
    const parsed = parseMasterTimetableWorkbook(buf);

    expect(parsed.validationErrors).toEqual([]);
    expect(parsed.courses.length).toBe(10);

    const cn = parsed.courses.find((c) => c.codes.includes('23AD43C'));
    expect(cn?.codes).toEqual(['23AD43C', '23IT35C']);
    expect(cn?.departmentScope).toBe('COMMON');

    const apt = parsed.courses.find((c) => c.codes.includes('23GN04C'));
    expect(apt?.isDailyRecurring).toBe(true);
    expect(apt?.dailyStartDay).toBe(1);
    expect(apt?.dailyEndDay).toBe(89);
    expect(apt?.durationMinutes).toBe(45);

    // Day 79 Buffer belongs ONLY to IT; Day 82 Buffer belongs ONLY to CSE
    const itBuffer = parsed.dayRows.find((d) => d.academicDayNumber === 79);
    expect(itBuffer?.departmentScope).toBe('IT');
    expect(itBuffer?.applicableDepartments).toEqual(['IT']);

    const cseBuffer = parsed.dayRows.find((d) => d.academicDayNumber === 82);
    expect(cseBuffer?.departmentScope).toBe('CSE');
    expect(cseBuffer?.applicableDepartments).toEqual(['CSE']);
  });

  it('allocates department-specific + common + daily aptitude tasks to CSE, IT, and AI&DS students atomically', async () => {
    if (!dbAvailable) {
      console.warn('Skipping live MySQL Master Timetable integration test (MySQL unreachable).');
      return;
    }

    const app = createApp();
    const pool = getPool();
    const suffix = Date.now().toString().slice(-5);
    const createdBatchIds: number[] = [];
    const createdUserEmails: string[] = [];
    let createdImportId: number | null = null;

    try {
      const adminLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: env.SEED_ADMIN_EMAIL, password: env.SEED_ADMIN_PASSWORD });
      expect(adminLogin.status).toBe(200);
      const adminToken = adminLogin.body.data.tokens.accessToken as string;

      // Ensure CSE, IT, and AI&DS departments exist dynamically
      const ensureDept = async (code: string, name: string) => {
        const existing = await pool.query(
          'SELECT id FROM departments WHERE code = ? AND deleted_at IS NULL LIMIT 1',
          [code],
        );
        const rows = existing[0] as Array<{ id: number }>;
        if (rows[0]) return Number(rows[0].id);
        const res = await request(app)
          .post('/api/v1/admin/departments')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({ code, name });
        expect(res.status).toBe(201);
        return res.body.data.id as number;
      };

      const cseDeptId = await ensureDept('CSE', 'Computer Science and Engineering');
      const itDeptId = await ensureDept('IT', 'Information Technology');
      const aidsDeptId = await ensureDept('AI&DS', 'Artificial Intelligence and Data Science');

      // Create ONE multi-department Batch containing CSE, IT, and AI&DS
      const batchRes = await request(app)
        .post('/api/v1/admin/batches')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          departmentIds: [cseDeptId, itDeptId, aidsDeptId],
          name: `TestBatch-${suffix}`,
          academicYear: '2026-2027',
          startDate: '2026-12-01',
        });
      expect(batchRes.status).toBe(201);
      const sharedBatchId = batchRes.body.data.id as number;
      createdBatchIds.push(sharedBatchId);

      // Create 1 student per department in that same multi-dept batch
      const createStudentInDept = async (deptId: number, tag: string) => {
        const email = `${tag.toLowerCase()}.${suffix}@nec.edu.in`;
        createdUserEmails.push(email);
        const sRes = await request(app)
          .post('/api/v1/admin/students')
          .set('Authorization', `Bearer ${adminToken}`)
          .send({
            rollNumber: `${tag}${suffix}`,
            email,
            fullName: `Student ${tag}`,
            departmentId: deptId,
            batchId: sharedBatchId,
          });
        expect(sRes.status).toBe(201);
        return sRes.body.data.issuedCredential as { email: string; initialPassword: string };
      };

      const cseCred = await createStudentInDept(cseDeptId, 'CSE');
      const itCred = await createStudentInDept(itDeptId, 'IT');
      const aidsCred = await createStudentInDept(aidsDeptId, 'AIDS');

      // Admin uploads Master Timetable Workbook targeted to that Batch
      const wbBuf = buildReferenceMasterWorkbookBuffer();
      const analyzeRes = await request(app)
        .post('/api/v1/imports/master-timetable/analyze')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('batchId', String(sharedBatchId))
        .attach('file', wbBuf, 'reference-timetable.xlsx');
      expect(analyzeRes.status).toBe(201);
      expect(analyzeRes.body.data.validationErrors).toEqual([]);
      const importId = analyzeRes.body.data.importId as number;
      createdImportId = importId;

      const commitRes = await request(app)
        .post(`/api/v1/imports/master-timetable/${importId}/commit`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(commitRes.status).toBe(200);
      expect(commitRes.body.data.coursesUpserted).toBe(10);

      const doubleCommit = await request(app)
        .post(`/api/v1/imports/master-timetable/${importId}/commit`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(doubleCommit.status).toBe(409);

      const fetchStudyPlan = async (cred: { email: string; initialPassword: string }) => {
        const login = await request(app).post('/api/v1/auth/login').send({
          email: cred.email,
          password: cred.initialPassword,
        });
        expect(login.status).toBe(200);
        const token = login.body.data.tokens.accessToken as string;
        const plan = await request(app)
          .get('/api/v1/student/study-plan?limit=100')
          .set('Authorization', `Bearer ${token}`);
        expect(plan.status).toBe(200);
        return plan.body as {
          data: Array<{
            academicDayNumber: number;
            subjectName: string;
            courseCode: string | null;
            onlineCourses: string | null;
            assessmentDetails: string | null;
          }>;
          meta: {
            currentAcademicDay: number;
            allowFutureTasks: boolean;
            hiddenFutureTasksCount: number;
          };
        };
      };

      const cseLocked = await fetchStudyPlan(cseCred);
      expect(cseLocked.meta.allowFutureTasks).toBe(false);
      expect(cseLocked.meta.hiddenFutureTasksCount).toBeGreaterThan(0);
      expect(cseLocked.data.every((t) => t.academicDayNumber <= cseLocked.meta.currentAcademicDay)).toBe(true);

      const toggleRes = await request(app)
        .patch('/api/v1/admin/settings/future-tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ allowFutureTasks: true });
      expect(toggleRes.status).toBe(200);

      const csePlan = (await fetchStudyPlan(cseCred)).data;
      const itPlan = (await fetchStudyPlan(itCred)).data;
      const aidsPlan = (await fetchStudyPlan(aidsCred)).data;

      for (const plan of [csePlan, itPlan, aidsPlan]) {
        expect(plan.some((t) => t.courseCode?.includes('23CS11C'))).toBe(true);
        expect(plan.some((t) => t.courseCode === '23AD43C / 23IT35C')).toBe(true);
        expect(plan.filter((t) => t.courseCode?.includes('23GN04C')).length).toBe(89);
        const cnTask = plan.find((t) => t.courseCode === '23AD43C / 23IT35C');
        expect(cnTask?.onlineCourses).toContain('NPTEL: Computer Networks');
        expect(cnTask?.assessmentDetails).toContain('30-question CN quiz');
      }

      expect(csePlan.some((t) => t.courseCode?.includes('23CS42C'))).toBe(true);
      expect(csePlan.some((t) => t.courseCode?.includes('23IT42C'))).toBe(false);
      expect(csePlan.some((t) => t.courseCode?.includes('23AD42C'))).toBe(false);

      expect(itPlan.some((t) => t.courseCode?.includes('23IT42C'))).toBe(true);
      expect(itPlan.some((t) => t.courseCode?.includes('23CS42C'))).toBe(false);
      expect(itPlan.some((t) => t.courseCode?.includes('23AD44C'))).toBe(false);

      expect(aidsPlan.some((t) => t.courseCode?.includes('23AD42C'))).toBe(true);
      expect(aidsPlan.some((t) => t.courseCode?.includes('23AD44C'))).toBe(true);
      expect(aidsPlan.some((t) => t.subjectName === 'Total Quality Management')).toBe(true);
      expect(aidsPlan.some((t) => t.courseCode?.includes('23CS42C'))).toBe(false);
      expect(aidsPlan.some((t) => t.courseCode?.includes('23IT42C'))).toBe(false);

      const relockRes = await request(app)
        .patch('/api/v1/admin/settings/future-tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ allowFutureTasks: false });
      expect(relockRes.status).toBe(200);
      const cseRelocked = await fetchStudyPlan(cseCred);
      expect(cseRelocked.meta.allowFutureTasks).toBe(false);
      expect(cseRelocked.meta.hiddenFutureTasksCount).toBeGreaterThan(0);
    } finally {
      for (const bid of createdBatchIds) {
        await pool.query('DELETE FROM student_batch_assignments WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM notifications WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM curriculum_day_schedules WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM curriculum_courses WHERE batch_id = ?', [bid]);
      }
      if (createdImportId) {
        await pool.query('DELETE FROM master_timetable_imports WHERE id = ?', [createdImportId]);
      }
      for (const email of createdUserEmails) {
        const [uRows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
        for (const u of uRows as Array<{ id: number }>) {
          await pool.query('DELETE FROM students WHERE user_id = ?', [u.id]);
          await pool.query('DELETE FROM users WHERE id = ?', [u.id]);
        }
      }
      for (const bid of createdBatchIds) {
        await pool.query('DELETE FROM batches WHERE id = ?', [bid]);
      }
    }
  });
});
