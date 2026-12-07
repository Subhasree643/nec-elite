import fs from 'node:fs';
import request from 'supertest';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import * as XLSX from 'xlsx';
import { createApp } from '../app';
import { env } from '../config/env';
import { runMigrations } from '../db/migrate';
import { closePool, getPool } from '../db/pool';
import { runSeed } from '../db/seed';
import { initTemporaryTestStudents, TEMPORARY_TEST_STUDENTS } from '../db/init-test-students';
import { purgeExpiredStudentLoginActivity } from '../modules/activity/login-activity.service';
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
    ['53', '23AD43C / 23IT35C Computer Networks', 'Sockets, Wireshark, Packet Tracer labs; quiz'],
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
}, 30000);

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
        const email = `${tag.toLowerCase()}${suffix}@nec.edu.in`;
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
        return sRes.body.data.issuedCredential as {
          studentId: number;
          rollNumber: string;
          email: string;
          passwordPolicyNotice?: string;
        };
      };

      const cseCred = await createStudentInDept(cseDeptId, 'CSE');
      const itCred = await createStudentInDept(itDeptId, 'IT');
      const aidsCred = await createStudentInDept(aidsDeptId, 'AIDS');

      // Verify no plaintext password exposure + email prefix equals rollNumber
      expect((cseCred as unknown as Record<string, unknown>).initialPassword).toBeUndefined();
      expect(cseCred.rollNumber).toBe(cseCred.email.split('@')[0]);

      // Admin uploads Master Timetable Workbook via single-step automated upload-and-generate endpoint
      const wbBuf = buildReferenceMasterWorkbookBuffer();
      const autoGenRes = await request(app)
        .post('/api/v1/imports/master-timetable/upload-and-generate')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('batchId', String(sharedBatchId))
        .attach('file', wbBuf, 'reference-timetable.xlsx');
      expect(autoGenRes.status).toBe(201);
      expect(autoGenRes.body.data.coursesUpserted).toBe(10);
      expect(autoGenRes.body.data.collegeItemsCreated).toBeGreaterThan(0);
      expect(autoGenRes.body.data.homeStudyPlansCreated).toBeGreaterThan(0);
      expect(autoGenRes.body.data.assessmentsScheduled).toBeGreaterThan(0);
      expect(autoGenRes.body.data.weeklyContestsGenerated).toBeGreaterThan(0);
      expect(autoGenRes.body.data.scheduleApprovalStatus).toBe('PENDING_APPROVAL');
      const importId = autoGenRes.body.data.importId as number;
      createdImportId = importId;

      const doubleCommit = await request(app)
        .post(`/api/v1/imports/master-timetable/${importId}/commit`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(doubleCommit.status).toBe(409);

      // Coordinator & Admin can inspect the entire generated schedule immediately (including Sunday Rule & future weeks)
      const coordEmail = `coord.mt.${suffix}@nec.edu.in`;
      createdUserEmails.push(coordEmail);
      const coordRes = await request(app)
        .post('/api/v1/admin/coordinators')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          email: coordEmail,
          fullName: 'Timetable Coordinator',
          password: 'Password@123',
          batchIds: [sharedBatchId],
        });
      const coordUserId = coordRes.body.data.id as number;
      const coordLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: coordEmail, password: 'Password@123' });
      const coordToken = coordLogin.body.data.tokens.accessToken as string;

      const coordOverviewRes = await request(app)
        .get(`/api/v1/coordinator/schedule/${sharedBatchId}`)
        .set('Authorization', `Bearer ${coordToken}`);
      expect(coordOverviewRes.status).toBe(200);
      const calendarDays = coordOverviewRes.body.data.calendar as Array<{
        dayType: string;
        academicDayNumber: number | null;
        calendarDate: string;
      }>;
      const sundayRows = calendarDays.filter((c) => c.dayType === 'SUNDAY');
      expect(sundayRows.length).toBeGreaterThan(0);
      expect(sundayRows.every((s) => s.academicDayNumber === null)).toBe(true);
      expect(coordOverviewRes.body.data.contests.length).toBeGreaterThanOrEqual(sundayRows.length);

      // Swap Day 1 <-> Day 2 and verify schedule change history, then swap back
      const swapRes = await request(app)
        .post(`/api/v1/coordinator/schedule/${sharedBatchId}/swap-days`)
        .set('Authorization', `Bearer ${coordToken}`)
        .send({
          departmentId: cseDeptId,
          dayA: 1,
          dayB: 2,
          reason: 'Instructor swap test',
        });
      expect(swapRes.status).toBe(200);
      const swapBackRes = await request(app)
        .post(`/api/v1/coordinator/schedule/${sharedBatchId}/swap-days`)
        .set('Authorization', `Bearer ${coordToken}`)
        .send({
          departmentId: cseDeptId,
          dayA: 1,
          dayB: 2,
          reason: 'Restore original Day 1 and Day 2 order',
        });
      expect(swapBackRes.status).toBe(200);

      // Condition 1: Before schedule approval, students MUST NOT see unapproved schedules or assessments
      const csePreApprovalLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: cseCred.email, password: 'nec@123' });
      const preToken = csePreApprovalLogin.body.data.tokens.accessToken as string;
      const preCollegeRes = await request(app)
        .get('/api/v1/student/college-schedule')
        .set('Authorization', `Bearer ${preToken}`);
      expect(preCollegeRes.status).toBe(200);
      expect(preCollegeRes.body.data.items).toEqual([]);
      const preAssessRes = await request(app)
        .get('/api/v1/student/assessments')
        .set('Authorization', `Bearer ${preToken}`);
      expect(preAssessRes.status).toBe(200);
      expect(preAssessRes.body.data).toEqual([]);

      // Coordinator approves & publishes the batch schedule (without auto-publishing weekly contests yet so contest workflow is tested separately)
      const publishSchedRes = await request(app)
        .post(`/api/v1/coordinator/schedule/${sharedBatchId}/approve-publish`)
        .set('Authorization', `Bearer ${coordToken}`)
        .send({
          reason: 'Verified Day 1..N schedule',
          approveContestsToo: false,
          activatePendingStudentsToo: false,
        });
      expect(publishSchedRes.status).toBe(200);
      expect(publishSchedRes.body.data.published).toBe(true);

      const fetchStudyPlan = async (cred: { email: string }) => {
        const login = await request(app).post('/api/v1/auth/login').send({
          email: cred.email,
          password: 'nec@123',
        });
        expect(login.status).toBe(200);
        const token = login.body.data.tokens.accessToken as string;
        const plan = await request(app)
          .get('/api/v1/student/study-plan?limit=100')
          .set('Authorization', `Bearer ${token}`);
        expect(plan.status).toBe(200);
        return {
          token,
          ...(plan.body as {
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
          }),
        };
      };

      const cseLocked = await fetchStudyPlan(cseCred);
      expect(cseLocked.meta.allowFutureTasks).toBe(false);
      expect(cseLocked.meta.hiddenFutureTasksCount).toBeGreaterThan(0);
      expect(cseLocked.data.every((t) => t.academicDayNumber <= cseLocked.meta.currentAcademicDay)).toBe(true);

      // Verify Flexible Duration-Based Schedule + Specific Daily Aptitude + 6-Section Home Study Plan
      const collegeDay1Res = await request(app)
        .get('/api/v1/student/college-schedule')
        .set('Authorization', `Bearer ${cseLocked.token}`);
      expect(collegeDay1Res.status).toBe(200);
      const collegeItems = collegeDay1Res.body.data.items as Array<{
        id: number;
        itemType: string;
        title: string;
        description: string | null;
        startTime: string | null;
        endTime: string | null;
        durationMinutes: number;
        academicDayNumber: number;
        resources: Array<{ title: string; url: string | null; linkAvailable: boolean }>;
      }>;
      expect(collegeItems.length).toBeGreaterThan(0);
      expect(collegeItems.every((i) => i.academicDayNumber <= cseLocked.meta.currentAcademicDay)).toBe(true);
      for (const slot of collegeItems) {
        expect(slot.startTime).toBeNull();
        expect(slot.endTime).toBeNull();
        expect(slot.durationMinutes).toBeGreaterThan(0);
      }

      const day1Apt = collegeItems.find((i) => i.itemType === 'APTITUDE' && i.academicDayNumber === 1);
      expect(day1Apt).toBeTruthy();
      expect(day1Apt!.title).toContain('Percentages');
      expect(day1Apt!.description).toContain('Daily Target: 20 Practice Questions');
      expect(day1Apt!.description).not.toContain('Weeks 3-4');
      expect(day1Apt!.resources.some((r) => Boolean(r.url && r.linkAvailable))).toBe(true);

      // Toggle In-College item completion
      const markCollegeDone = await request(app)
        .patch(`/api/v1/student/college-schedule/${collegeItems[0]!.id}/status`)
        .set('Authorization', `Bearer ${cseLocked.token}`)
        .send({ status: 'COMPLETED' });
      expect(markCollegeDone.status).toBe(200);
      expect(markCollegeDone.body.data.status).toBe('COMPLETED');

      const homeDay1Res = await request(app)
        .get('/api/v1/student/home-study-plan')
        .set('Authorization', `Bearer ${cseLocked.token}`);
      expect(homeDay1Res.status).toBe(200);
      const homePlans = homeDay1Res.body.data.plans as Array<{
        academicDayNumber: number;
        totalMinutes: number;
        tasks: Array<{ id: number; taskType: string; title: string; description: string | null; sourceTag: string }>;
      }>;
      expect(homePlans.length).toBeGreaterThanOrEqual(1);
      expect(homePlans[0]!.totalMinutes).toBeGreaterThanOrEqual(300);
      expect(homePlans[0]!.totalMinutes).toBeLessThanOrEqual(360);
      const homeTaskTypes = new Set(homePlans[0]!.tasks.map((t) => t.taskType));
      expect(homeTaskTypes.has('REVISION')).toBe(true);
      expect(homeTaskTypes.has('ONLINE_RESOURCE')).toBe(true);
      expect(homeTaskTypes.has('COMPANY_PROBLEM')).toBe(true);
      expect(homeTaskTypes.has('CODING_PROBLEM')).toBe(true);
      expect(homeTaskTypes.has('PRACTICE')).toBe(true);
      expect(homeTaskTypes.has('CONCEPTUAL_MCQ')).toBe(true);
      expect(homePlans[0]!.tasks.some((t) => t.title.includes('System Supplementary'))).toBe(false);

      const markHomeDone = await request(app)
        .patch(`/api/v1/student/home-study-plan/tasks/${homePlans[0]!.tasks[0]!.id}/status`)
        .set('Authorization', `Bearer ${cseLocked.token}`)
        .send({ status: 'COMPLETED' });
      expect(markHomeDone.status).toBe(200);

      const toggleRes = await request(app)
        .patch('/api/v1/admin/settings/future-tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ allowFutureTasks: true });
      expect(toggleRes.status).toBe(200);

      const cseFull = await fetchStudyPlan(cseCred);
      const itFull = await fetchStudyPlan(itCred);
      const aidsFull = await fetchStudyPlan(aidsCred);

      const csePlan = cseFull.data;
      const itPlan = itFull.data;
      const aidsPlan = aidsFull.data;

      for (const plan of [csePlan, itPlan, aidsPlan]) {
        expect(plan.some((t) => t.courseCode?.includes('23CS11C'))).toBe(true);
        expect(plan.some((t) => t.courseCode === '23AD43C / 23IT35C')).toBe(true);
        expect(plan.filter((t) => t.courseCode?.includes('23GN04C')).length).toBe(89);
        const cnDay49 = plan.find((t) => t.courseCode === '23AD43C / 23IT35C' && t.academicDayNumber === 49);
        const cnDay53 = plan.find((t) => t.courseCode === '23AD43C / 23IT35C' && t.academicDayNumber === 53);
        expect(cnDay49?.onlineCourses).toContain('NPTEL: Computer Networks');
        expect(cnDay49?.assessmentDetails).toBeNull();
        expect(cnDay53?.assessmentDetails).toContain('30-question CN quiz');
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

      // Verify direct verified links on Coin Change & unverified fallback handling
      const allCollegeRes = await request(app)
        .get('/api/v1/student/college-schedule')
        .set('Authorization', `Bearer ${cseFull.token}`);
      const allCollegeItems = allCollegeRes.body.data.items as Array<{
        resources: Array<{ title: string; url: string | null; linkAvailable: boolean }>;
      }>;
      const flatRes = allCollegeItems.flatMap((i) => i.resources);
      expect(flatRes.some((r) => r.url === 'https://leetcode.com/problems/coin-change/' && r.linkAvailable)).toBe(true);

      // Verify In-App Assessments & Strict Saturday-Only APS Visibility Gate + Condition 2 (future Monthly Mock stays hidden)
      const [dbSatRows] = await pool.query(
        "SELECT id FROM assessments WHERE batch_id = ? AND assessment_kind = 'SATURDAY_APTITUDE' ORDER BY id ASC LIMIT 1",
        [sharedBatchId],
      );
      const satApsId = Number((dbSatRows as Array<{ id: number }>)[0]!.id);

      // Push SATURDAY_APTITUDE off today to verify Saturday-only gate hides non-today APS from students
      await pool.query(
        'UPDATE assessments SET scheduled_date = DATE_ADD(CURDATE(), INTERVAL 7 DAY) WHERE id = ?',
        [satApsId],
      );
      const assessmentsBlockedSat = await request(app)
        .get('/api/v1/student/assessments')
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(assessmentsBlockedSat.status).toBe(200);
      expect(
        (assessmentsBlockedSat.body.data as Array<{ id: number }>).some((a) => a.id === satApsId),
      ).toBe(false);

      const satDetailBlocked = await request(app)
        .get(`/api/v1/student/assessments/${satApsId}`)
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(satDetailBlocked.status).toBe(403);

      // Check SQL DAYOFWEEK(CURDATE()): if today is Saturday (7), moving scheduled_date = CURDATE() unlocks APS!
      const [dwRows] = await pool.query('SELECT DAYOFWEEK(CURDATE()) AS dw');
      const isSaturdayToday = Number((dwRows as Array<{ dw: number }>)[0]!.dw) === 7;
      if (isSaturdayToday) {
        await pool.query('UPDATE assessments SET scheduled_date = CURDATE() WHERE id = ?', [satApsId]);
      }

      const assessmentsBeforeFutureRes = await request(app)
        .get('/api/v1/student/assessments')
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(assessmentsBeforeFutureRes.status).toBe(200);
      const visibleNow = assessmentsBeforeFutureRes.body.data as Array<{
        id: number;
        assessmentKind: string;
        mcqQuestionCount: number;
        durationMinutes: number;
      }>;
      if (isSaturdayToday) {
        const satApt = visibleNow.find((a) => a.assessmentKind === 'SATURDAY_APTITUDE');
        expect(satApt).toBeTruthy();
        expect(satApt!.mcqQuestionCount).toBe(30);
        expect(satApt!.durationMinutes).toBe(30);
      } else {
        expect(visibleNow.some((a) => a.assessmentKind === 'SATURDAY_APTITUDE')).toBe(false);
      }
      // Future Monthly Mock is NOT visible before its scheduled_date
      expect(visibleNow.some((a) => a.assessmentKind === 'MONTHLY_APTITUDE_MOCK')).toBe(false);

      // Simulate Monthly Mock's scheduled date arriving -> becomes visible
      await pool.query(
        "UPDATE assessments SET scheduled_date = CURDATE() WHERE batch_id = ? AND assessment_kind = 'MONTHLY_APTITUDE_MOCK'",
        [sharedBatchId],
      );
      const assessmentsRes = await request(app)
        .get('/api/v1/student/assessments')
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(assessmentsRes.status).toBe(200);
      const assessments = assessmentsRes.body.data as Array<{
        id: number;
        assessmentKind: string;
        mcqQuestionCount: number;
        durationMinutes: number;
      }>;
      expect(assessments.some((a) => a.assessmentKind === 'COURSE_ASSESSMENT')).toBe(true);
      const monthApt = assessments.find((a) => a.assessmentKind === 'MONTHLY_APTITUDE_MOCK');
      expect(monthApt).toBeTruthy();
      expect(monthApt!.mcqQuestionCount).toBe(60);
      expect(monthApt!.durationMinutes).toBe(60);

      const monthDetail = await request(app)
        .get(`/api/v1/student/assessments/${monthApt!.id}`)
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(monthDetail.status).toBe(200);
      expect(monthDetail.body.data.mcqs.length).toBe(60);
      expect(monthDetail.body.data.mcqs[0].correctOptionIndex).toBeUndefined();

      const mcqAns: Record<string, number> = {};
      for (const m of monthDetail.body.data.mcqs as Array<{ id: number }>) {
        mcqAns[String(m.id)] = 0;
      }
      const monthSubmit = await request(app)
        .post(`/api/v1/student/assessments/${monthApt!.id}/submit`)
        .set('Authorization', `Bearer ${cseFull.token}`)
        .send({ mcqAnswers: mcqAns, codingAnswers: [] });
      expect(monthSubmit.status).toBe(201);
      expect(monthSubmit.body.data.attempt.submittedAt).toBeTruthy();

      // Verify Auto-Generated Sunday Weekly Contest (2E + 2M + 2H + 15 MCQs, Coordinator Approval, Next-Day Leaderboard)
      const adminContestsRes = await request(app)
        .get(`/api/v1/admin/contests?batchId=${sharedBatchId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(adminContestsRes.status).toBe(200);
      const week1Contest = (adminContestsRes.body.data as Array<{
        id: number;
        weekNumber: number;
        easyCount: number;
        mediumCount: number;
        hardCount: number;
        mcqCount: number;
        status: string;
        version: number;
      }>).find((c) => c.weekNumber === 1);
      expect(week1Contest).toBeTruthy();
      expect(week1Contest!.easyCount).toBe(2);
      expect(week1Contest!.mediumCount).toBe(2);
      expect(week1Contest!.hardCount).toBe(2);
      expect(week1Contest!.mcqCount).toBe(15);
      expect(week1Contest!.status).toBe('PENDING_APPROVAL');

      const coordApprove = await request(app)
        .patch(`/api/v1/coordinator/contests/${week1Contest!.id}/review`)
        .set('Authorization', `Bearer ${coordToken}`)
        .send({ decision: 'APPROVED', version: week1Contest!.version });
      expect(coordApprove.status).toBe(200);

      // Adjust start_time & end_time to open now while leaderboard_publish_at is tomorrow (Monday)
      await pool.query(
        'UPDATE contests SET start_time = DATE_SUB(NOW(), INTERVAL 1 HOUR), end_time = DATE_ADD(NOW(), INTERVAL 2 HOUR), leaderboard_publish_at = DATE_ADD(NOW(), INTERVAL 1 DAY) WHERE id = ?',
        [week1Contest!.id],
      );

      const coordPublish = await request(app)
        .post(`/api/v1/coordinator/contests/${week1Contest!.id}/publish`)
        .set('Authorization', `Bearer ${coordToken}`)
        .send({ version: 2 });
      expect(coordPublish.status).toBe(200);

      const studentContest = await request(app)
        .get(`/api/v1/student/contests/${week1Contest!.id}`)
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(studentContest.status).toBe(200);
      expect(studentContest.body.data.questions.length).toBe(6);
      expect(studentContest.body.data.mcqs.length).toBe(15);

      const contestMcqAns: Record<string, number> = {};
      for (const m of studentContest.body.data.mcqs as Array<{ id: number }>) {
        contestMcqAns[String(m.id)] = 0;
      }
      const mcqSubRes = await request(app)
        .post(`/api/v1/student/contests/${week1Contest!.id}/mcqs/submit`)
        .set('Authorization', `Bearer ${cseFull.token}`)
        .send({ answers: contestMcqAns });
      expect(mcqSubRes.status).toBe(201);

      // Before Monday publish time, student leaderboard displays waiting state
      const lbBeforeMonday = await request(app)
        .get(`/api/v1/student/contests/${week1Contest!.id}/leaderboard`)
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(lbBeforeMonday.status).toBe(200);
      expect(lbBeforeMonday.body.meta.isPublished).toBe(false);
      expect(lbBeforeMonday.body.data).toEqual([]);

      // Simulate Monday release -> leaderboard visible with Dept, Coding, MCQ, Total Score
      await pool.query('UPDATE contests SET leaderboard_publish_at = DATE_SUB(NOW(), INTERVAL 1 MINUTE) WHERE id = ?', [
        week1Contest!.id,
      ]);
      const lbMonday = await request(app)
        .get(`/api/v1/student/contests/${week1Contest!.id}/leaderboard`)
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(lbMonday.status).toBe(200);
      expect(lbMonday.body.meta.isPublished).toBe(true);
      expect(lbMonday.body.data.length).toBe(1);
      expect(lbMonday.body.data[0].departmentCode).toBe('CSE');

      // Admin Contest Result Analysis & Department-Wise Feedback Notification
      const analysisAdmin = await request(app)
        .get(`/api/v1/admin/contests/${week1Contest!.id}/analysis`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(analysisAdmin.status).toBe(200);
      expect(analysisAdmin.body.data.departmentStats.length).toBe(3);

      const fbRes = await request(app)
        .post('/api/v1/admin/feedback')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          targetScope: 'DEPARTMENT',
          batchId: sharedBatchId,
          departmentId: cseDeptId,
          contestId: week1Contest!.id,
          title: 'CSE Week 1 Review',
          message: 'Great work completing the conceptual MCQs; focus on DP transitions next.',
        });
      expect(fbRes.status).toBe(201);
      expect(fbRes.body.data.recipientCount).toBe(1);

      // Verify CSE student received feedback notification, while IT student did NOT
      const cseNotifs = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(
        (cseNotifs.body.data as Array<{ title: string }>).some((n) => n.title === 'CSE Week 1 Review'),
      ).toBe(true);
      const itNotifs = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${itFull.token}`);
      expect(
        (itNotifs.body.data as Array<{ title: string }>).some((n) => n.title === 'CSE Week 1 Review'),
      ).toBe(false);

      const relockRes = await request(app)
        .patch('/api/v1/admin/settings/future-tasks')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ allowFutureTasks: false });
      expect(relockRes.status).toBe(200);
      const cseRelocked = await fetchStudyPlan(cseCred);
      expect(cseRelocked.meta.allowFutureTasks).toBe(false);
      expect(cseRelocked.meta.hiddenFutureTasksCount).toBeGreaterThan(0);

      // Verify 3 Temporary Test Accounts creation, idempotency, dept mapping override, isTestAccount flag, and login
      const testPwd = `TempTest#${suffix}`;
      const [preTestUsers] = await pool.query(
        'SELECT email FROM users WHERE LOWER(email) IN (?, ?, ?) AND deleted_at IS NULL',
        TEMPORARY_TEST_STUDENTS.map((s) => s.email.toLowerCase()),
      );
      const preExistingTestEmails = new Set(
        (preTestUsers as Array<{ email: string }>).map((u) => u.email.toLowerCase()),
      );
      for (const spec of TEMPORARY_TEST_STUDENTS) {
        if (!preExistingTestEmails.has(spec.email.toLowerCase())) {
          createdUserEmails.push(spec.email);
        }
      }
      const init1 = await initTemporaryTestStudents({
        batchId: sharedBatchId,
        password: testPwd,
      });
      expect(init1.createdCount + init1.existingCount).toBe(3);
      const init2 = await initTemporaryTestStudents({
        batchId: sharedBatchId,
        password: testPwd,
      });
      expect(init2.createdCount).toBe(0);
      expect(init2.existingCount).toBe(3);

      const testLoginRes = await request(app)
        .post('/api/v1/auth/login')
        .send({
          email: '24104034@nec.edu.in',
          password: preExistingTestEmails.has('24104034@nec.edu.in') ? 'nec@123' : testPwd,
        });
      expect(testLoginRes.status).toBe(200);
      expect(testLoginRes.body.data.user.isTestAccount).toBe(true);

      // Verify Proctoring Session, Non-Disqualification on 1 Tab Switch, Flagging on 3+, Live Snapshot Wipe, & Invigilator View
      const procStartRes = await request(app)
        .post('/api/v1/student/proctoring/session/start')
        .set('Authorization', `Bearer ${cseFull.token}`)
        .send({ contestId: week1Contest!.id, consentAccepted: true, cameraStatus: 'ACTIVE' });
      expect(procStartRes.status).toBe(201);
      const procSessionId = procStartRes.body.data.sessionId as number;

      await request(app)
        .post(`/api/v1/student/proctoring/session/${procSessionId}/snapshot`)
        .set('Authorization', `Bearer ${cseFull.token}`)
        .send({ cameraStatus: 'ACTIVE', snapshotBase64: 'data:image/jpeg;base64,/9j/4AAQSkZJRg==' })
        .expect(200);

      const ev1 = await request(app)
        .post(`/api/v1/student/proctoring/session/${procSessionId}/event`)
        .set('Authorization', `Bearer ${cseFull.token}`)
        .send({ eventType: 'TAB_SWITCH', details: 'Single accidental switch' });
      expect(ev1.status).toBe(200);
      expect(ev1.body.data.flaggedForReview).toBe(false);

      await request(app)
        .post(`/api/v1/student/proctoring/session/${procSessionId}/event`)
        .set('Authorization', `Bearer ${cseFull.token}`)
        .send({ eventType: 'COPY_ATTEMPT' });
      const ev3 = await request(app)
        .post(`/api/v1/student/proctoring/session/${procSessionId}/event`)
        .set('Authorization', `Bearer ${cseFull.token}`)
        .send({ eventType: 'WINDOW_BLUR' });
      expect(ev3.body.data.flaggedForReview).toBe(true);

      const invigRes = await request(app)
        .get(`/api/v1/coordinator/invigilation/sessions?batchId=${sharedBatchId}`)
        .set('Authorization', `Bearer ${coordToken}`);
      expect(invigRes.status).toBe(200);
      const activeProc = (invigRes.body.data as Array<{ id: number; latestSnapshotBase64: string | null; flaggedForReview: boolean }>).find(
        (s) => s.id === procSessionId,
      );
      expect(activeProc?.flaggedForReview).toBe(true);
      expect(activeProc?.latestSnapshotBase64).toContain('data:image/jpeg');

      await request(app)
        .post(`/api/v1/student/proctoring/session/${procSessionId}/end`)
        .set('Authorization', `Bearer ${cseFull.token}`)
        .expect(200);

      const invigEndedRes = await request(app)
        .get(`/api/v1/admin/invigilation/sessions?batchId=${sharedBatchId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const endedProc = (invigEndedRes.body.data as Array<{ id: number; latestSnapshotBase64: string | null }>).find(
        (s) => s.id === procSessionId,
      );
      expect(endedProc?.latestSnapshotBase64).toBeNull();

      // Verify Student Login Activity Monitoring, Heartbeat, Excel Export & 48h Purge
      await request(app)
        .post('/api/v1/student/activity/heartbeat')
        .set('Authorization', `Bearer ${cseFull.token}`)
        .send({ pagePath: '/student/roadmap', eventType: 'PAGE_VIEW' })
        .expect(200);

      const activityRes = await request(app)
        .get(`/api/v1/admin/login-activity?batchId=${sharedBatchId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(activityRes.status).toBe(200);
      expect(activityRes.body.data.retentionHours).toBe(48);
      expect(activityRes.body.data.sessions.length).toBeGreaterThan(0);

      const exportRes = await request(app)
        .get(`/api/v1/admin/login-activity/export?batchId=${sharedBatchId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .buffer(true)
        .parse((res, cb) => {
          const chunks: Buffer[] = [];
          res.on('data', (c: Buffer) => chunks.push(c));
          res.on('end', () => cb(null, Buffer.concat(chunks)));
        });
      expect(exportRes.status).toBe(200);
      const exportedWb = XLSX.read(exportRes.body as Buffer, { type: 'buffer' });
      expect(exportedWb.SheetNames).toContain('Student Login Activity (48h)');
      const exportedRows = XLSX.utils.sheet_to_json<Record<string, unknown>>(
        exportedWb.Sheets['Student Login Activity (48h)']!,
      );
      expect(exportedRows.length).toBeGreaterThan(0);
      expect(exportedRows.some((r) => String(r['Email'] ?? '') === cseCred.email)).toBe(true);

      await pool.query(
        `INSERT INTO student_login_sessions
           (student_id, user_id, batch_id, department_id, login_at, last_activity_at, active_seconds, is_active, close_reason)
         SELECT id, user_id, ?, department_id, DATE_SUB(NOW(), INTERVAL 52 HOUR), DATE_SUB(NOW(), INTERVAL 50 HOUR), 600, 0, 'EXPIRED'
         FROM students WHERE id = ?`,
        [sharedBatchId, cseCred.studentId],
      );
      const purged = await purgeExpiredStudentLoginActivity();
      expect(purged.deletedSessions).toBeGreaterThanOrEqual(1);
      // Confirm student account & assessment attempts remain intact after 48h session purge
      const [intactRows] = await pool.query(
        'SELECT COUNT(*) AS cnt FROM assessment_attempts WHERE student_id = ?',
        [cseCred.studentId],
      );
      expect(Number((intactRows as Array<{ cnt: number }>)[0]!.cnt)).toBeGreaterThanOrEqual(1);

      // Verify Daily Midnight Notification Job & Duplicate Prevention (dedupe_key)
      const day1CalDate = (
        coordOverviewRes.body.data.calendar as Array<{ dayType: string; calendarDate: string }>
      ).find((c) => c.dayType === 'WORKING')!.calendarDate;
      const notifJob1 = await request(app)
        .post('/api/v1/admin/notifications/run-daily-job')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ targetDate: day1CalDate });
      expect(notifJob1.status).toBe(200);
      expect(notifJob1.body.data.sentNotifications).toBeGreaterThan(0);

      const notifJob2 = await request(app)
        .post('/api/v1/admin/notifications/run-daily-job')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ targetDate: day1CalDate });
      expect(notifJob2.status).toBe(200);
      expect(notifJob2.body.data.sentNotifications).toBe(0);

      // Verify Contest Published / Reminder Notifications match visible contests and include direct contest deep links
      const cseContestsAfter = await request(app)
        .get('/api/v1/student/contests')
        .set('Authorization', `Bearer ${cseFull.token}`);
      expect(cseContestsAfter.status).toBe(200);
      expect(
        (cseContestsAfter.body.data as Array<{ id: number }>).some((c) => c.id === week1Contest!.id),
      ).toBe(true);
      const cseContestNotifs = await request(app)
        .get('/api/v1/notifications')
        .set('Authorization', `Bearer ${cseFull.token}`);
      const contestNotif = (
        cseContestNotifs.body.data as Array<{
          category: string;
          referenceId?: number | null;
          targetPath?: string | null;
        }>
      ).find((n) => n.category === 'CONTEST_PUBLISHED' || n.category === 'CONTEST_REMINDER');
      expect(contestNotif?.referenceId).toBe(week1Contest!.id);
      expect(contestNotif?.targetPath).toBe(`/student/contests/${week1Contest!.id}`);

      // Verify Configurable Daily Notification Time Settings (GET & PATCH)
      const updateNotifTime = await request(app)
        .patch('/api/v1/admin/settings/notifications')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ dailyNotificationTime: '07:00', timezone: 'Asia/Kolkata' });
      expect(updateNotifTime.status).toBe(200);
      const readNotifTime = await request(app)
        .get('/api/v1/admin/settings/notifications')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(readNotifTime.body.data.dailyNotificationTime).toBe('07:00');
      expect(readNotifTime.body.data.defaultTimezone).toBe('Asia/Kolkata');

      // Verify Batch Edit Impact Preview + Batch Edit (preserving completed assessment)
      const impactRes = await request(app)
        .post(`/api/v1/admin/batches/${sharedBatchId}/edit-impact-preview`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          startDate: '2026-12-01',
          holidayDates: ['2026-12-25'],
          includeSaturdays: true,
        });
      expect(impactRes.status).toBe(200);
      expect(impactRes.body.data.preservedCompletedAssessmentsCount).toBeGreaterThanOrEqual(1);

      const freshOverview = await request(app)
        .get(`/api/v1/coordinator/schedule/${sharedBatchId}`)
        .set('Authorization', `Bearer ${coordToken}`);
      const batchDetailBefore = freshOverview.body.data.batch as { version: number };
      const editBatchRes = await request(app)
        .patch(`/api/v1/admin/batches/${sharedBatchId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          academicYear: '2026-2030',
          holidayDates: ['2026-12-25'],
          version: batchDetailBefore.version,
        });
      expect(editBatchRes.status).toBe(200);
      expect(editBatchRes.body.data.academicYear).toBe('2026-2030');

      // Verify Student Active/Inactive Management (session & login blocked cleanly, reactivated with records intact)
      await request(app)
        .patch(`/api/v1/admin/students/${cseCred.studentId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'INACTIVE', reason: 'Temporary leave' })
        .expect(200);
      await request(app)
        .get('/api/v1/student/dashboard')
        .set('Authorization', `Bearer ${cseFull.token}`)
        .expect(401);
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: cseCred.email, password: 'nec@123' })
        .expect(401);
      await request(app)
        .patch(`/api/v1/admin/students/${cseCred.studentId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'ACTIVE', reason: 'Returned' })
        .expect(200);
      const reactivatedLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: cseCred.email, password: 'nec@123' });
      expect(reactivatedLogin.status).toBe(200);

      // Verify Coordinator Active/Inactive Management (session & login blocked cleanly, assignments preserved)
      await request(app)
        .patch(`/api/v1/admin/coordinators/${coordUserId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'INACTIVE', reason: 'Test deactivation' })
        .expect(200);
      await request(app)
        .get('/api/v1/coordinator/dashboard')
        .set('Authorization', `Bearer ${coordToken}`)
        .expect(401);
      await request(app)
        .post('/api/v1/auth/login')
        .send({ email: coordEmail, password: 'Password@123' })
        .expect(401);
      await request(app)
        .patch(`/api/v1/admin/coordinators/${coordUserId}/status`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ status: 'ACTIVE' })
        .expect(200);
      const reactivatedCoord = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: coordEmail, password: 'Password@123' });
      expect(reactivatedCoord.status).toBe(200);
      expect(reactivatedCoord.body.data.user.assignedBatchIds).toContain(sharedBatchId);
    } finally {
      for (const bid of createdBatchIds) {
        await pool.query('DELETE FROM proctoring_sessions WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM admin_feedback WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM batch_coordinators WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM student_batch_assignments WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM notifications WHERE batch_id = ?', [bid]);

        const [cRows] = await pool.query('SELECT id FROM contests WHERE batch_id = ?', [bid]);
        const cIds = (cRows as Array<{ id: number }>).map((r) => r.id);
        const [aRows] = await pool.query('SELECT id FROM assessments WHERE batch_id = ?', [bid]);
        const aIds = (aRows as Array<{ id: number }>).map((r) => r.id);

        const qIdSet = new Set<number>();
        if (cIds.length > 0) {
          const ph = cIds.map(() => '?').join(',');
          const [cqRows] = await pool.query(`SELECT question_id FROM contest_questions WHERE contest_id IN (${ph})`, cIds);
          for (const q of cqRows as Array<{ question_id: number }>) qIdSet.add(Number(q.question_id));
          await pool.query(`DELETE FROM submissions WHERE contest_id IN (${ph})`, cIds);
          await pool.query(`DELETE FROM contest_mcq_submissions WHERE contest_id IN (${ph})`, cIds);
        }
        if (aIds.length > 0) {
          const ph = aIds.map(() => '?').join(',');
          const [aqRows] = await pool.query(`SELECT question_id FROM assessment_coding_questions WHERE assessment_id IN (${ph})`, aIds);
          for (const q of aqRows as Array<{ question_id: number }>) qIdSet.add(Number(q.question_id));
          await pool.query(`DELETE FROM assessment_attempts WHERE assessment_id IN (${ph})`, aIds);
        }

        await pool.query('DELETE FROM mcq_questions WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM contests WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM assessments WHERE batch_id = ?', [bid]);

        const qIds = Array.from(qIdSet);
        if (qIds.length > 0) {
          const ph = qIds.map(() => '?').join(',');
          await pool.query(`DELETE FROM ai_questions WHERE id IN (${ph})`, qIds);
        }

        await pool.query('DELETE FROM schedule_item_change_history WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM batch_academic_calendar WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM home_study_plans WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM batch_college_schedule_items WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM curriculum_resources WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM curriculum_day_schedules WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM curriculum_courses WHERE batch_id = ?', [bid]);
      }
      if (createdImportId) {
        await pool.query('DELETE FROM master_timetable_imports WHERE id = ?', [createdImportId]);
      }
      for (const email of createdUserEmails) {
        const [uRows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
        for (const u of uRows as Array<{ id: number }>) {
          await pool.query(
            'DELETE sls FROM student_login_sessions sls INNER JOIN students s ON s.id = sls.student_id WHERE s.user_id = ?',
            [u.id],
          );
          await pool.query(
            'DELETE ps FROM proctoring_sessions ps INNER JOIN students s ON s.id = ps.student_id WHERE s.user_id = ?',
            [u.id],
          );
          await pool.query(
            'DELETE sba FROM student_batch_assignments sba INNER JOIN students s ON s.id = sba.student_id WHERE s.user_id = ?',
            [u.id],
          );
          await pool.query('DELETE FROM students WHERE user_id = ?', [u.id]);
          await pool.query('DELETE FROM users WHERE id = ?', [u.id]);
        }
      }
      for (const bid of createdBatchIds) {
        await pool.query('DELETE FROM batches WHERE id = ?', [bid]);
      }
      await pool.query(
        "UPDATE platform_settings SET setting_value = '00:00' WHERE setting_key = 'daily_notification_time'",
      );
    }
  });

  it('verifies reference Excel workbook, Friday-to-Saturday APS fix, startDate->endDate auto-recalculation, fullscreen 3-exit termination & Admin reset, profile avatar/phone, email-name extraction, analytics/AI practice, and Admin leaderboard', async () => {
    if (!dbAvailable) {
      return;
    }
    const app = createApp();
    const pool = getPool();
    const adminLogin = await request(app).post('/api/v1/auth/login').send({
      email: env.SEED_ADMIN_EMAIL,
      password: env.SEED_ADMIN_PASSWORD,
    });
    expect(adminLogin.status).toBe(200);
    const adminToken = adminLogin.body.data.tokens.accessToken as string;

    const [deptRows] = await pool.query(
      "SELECT id, code FROM departments WHERE code IN ('CSE', 'IT', 'AI&DS') AND deleted_at IS NULL",
    );
    const depts = deptRows as Array<{ id: number; code: string }>;
    const cseDept = depts.find((d) => d.code === 'CSE')!;
    const suffix = Date.now().toString().slice(-6);
    const createdBatchIds: number[] = [];
    const createdImportIds: number[] = [];
    const createdExcelImportIds: number[] = [];
    const createdUserEmails: string[] = [];

    try {
      // 1. Create a Monday-starting batch WITH includeSaturdays = false AND NO explicit endDate
      const bRes = await request(app)
        .post('/api/v1/admin/batches')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          departmentIds: depts.map((d) => d.id),
          name: `REF_APS_${suffix}`,
          academicYear: '2026-2030',
          startDate: '2026-11-30', // Monday
          includeSaturdays: false,
          timezone: 'Asia/Kolkata',
        });
      expect(bRes.status).toBe(201);
      const batchId = Number(bRes.body.data.id);
      createdBatchIds.push(batchId);

      // Verify Admin Dashboard enriched metrics return cleanly
      const dashRes = await request(app)
        .get('/api/v1/admin/dashboard')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(dashRes.status).toBe(200);
      expect(dashRes.body.data.studentsActive).toBeTypeOf('number');
      expect(dashRes.body.data.coordinatorsActive).toBeTypeOf('number');
      expect(Array.isArray(dashRes.body.data.departmentDistribution)).toBe(true);
      expect(Array.isArray(dashRes.body.data.batchDistribution)).toBe(true);

      // 2. Test Excel Student Import with Email-Username Fallback Name & Phone
      const fallbackEmail = `s.ramesh_${suffix}@nec.edu.in`;
      createdUserEmails.push(fallbackEmail);
      const stuWb = XLSX.utils.book_new();
      const stuSheet = XLSX.utils.aoa_to_sheet([
        ['Email', 'Name', 'Department', 'Phone'],
        [fallbackEmail, '', 'CSE', '+91 9876543210'],
      ]);
      XLSX.utils.book_append_sheet(stuWb, stuSheet, 'Students');
      const stuBuf = XLSX.write(stuWb, { type: 'buffer', bookType: 'xlsx' }) as Buffer;

      const stageRes = await request(app)
        .post('/api/v1/imports/students/stage')
        .set('Authorization', `Bearer ${adminToken}`)
        .attach('file', stuBuf, 'fallback-students.xlsx');
      expect(stageRes.status).toBe(201);
      const importBatchId = Number(stageRes.body.data.importBatchId);
      createdExcelImportIds.push(importBatchId);

      const previewStu = await request(app)
        .post(`/api/v1/imports/students/${importBatchId}/preview`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({
          sheetName: 'Students',
          batchId,
          departmentId: cseDept.id,
          columnMapping: {
            email: 'Email',
            fullName: 'Name',
            departmentCode: 'Department',
            phone: 'Phone',
          },
        });
      expect(previewStu.status).toBe(200);
      expect(previewStu.body.data.summary.validCount).toBe(1);
      expect(previewStu.body.data.rows[0].fullName).toContain('S RAMESH');

      const commitStu = await request(app)
        .post(`/api/v1/imports/students/${importBatchId}/commit`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(commitStu.status).toBe(200);
      const importedStudentId = Number(commitStu.body.data.issuedCredentials[0].studentId);

      // Activate imported student
      await request(app)
        .post('/api/v1/admin/students/approve-pending')
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ studentIds: [importedStudentId] })
        .expect(200);

      // 3. Upload REAL Reference Excel Workbook (if present in workspace artifacts) else fallback workbook
      const realWorkbookPath =
        'C:/Users/Subasree/.gemini/antigravity/brain/bf42fd27-b8cf-4a52-ab35-b903c76a97b1/.user_uploaded/media_1796457516425_79e82cf5.xlsx';
      const wbBuffer = fs.existsSync(realWorkbookPath)
        ? fs.readFileSync(realWorkbookPath)
        : buildReferenceMasterWorkbookBuffer();

      const previewMaster = await request(app)
        .post('/api/v1/imports/master-timetable/analyze')
        .set('Authorization', `Bearer ${adminToken}`)
        .field('batchId', String(batchId))
        .attach('file', wbBuffer, 'Elite_Squad_Master_Timetable_AIDS_CSE_IT_v2.xlsx');
      expect(previewMaster.status).toBe(201);
      expect(previewMaster.body.data.validationErrors).toEqual([]);
      const masterImportId = Number(previewMaster.body.data.importId);
      createdImportIds.push(masterImportId);

      const commitMaster = await request(app)
        .post(`/api/v1/imports/master-timetable/${masterImportId}/commit`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({});
      expect(commitMaster.status).toBe(200);

      // Publish the batch schedule
      await request(app)
        .post(`/api/v1/admin/schedule/${batchId}/approve-publish`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ approveContestsToo: true, activatePendingStudentsToo: true })
        .expect(200);

      // Verify Saturday Aptitude Assessment was generated even though includeSaturdays = false!
      const [satAssessRows] = await pool.query(
        "SELECT id, scheduled_date, status, mcq_question_count FROM assessments WHERE batch_id = ? AND assessment_kind = 'SATURDAY_APTITUDE'",
        [batchId],
      );
      const satAssessments = satAssessRows as Array<{
        id: number;
        scheduled_date: Date | string;
        status: string;
        mcq_question_count: number;
      }>;
      expect(satAssessments.length).toBeGreaterThanOrEqual(1);
      expect(satAssessments[0]!.status).toBe('PUBLISHED');
      expect(satAssessments[0]!.mcq_question_count).toBe(30);

      // Verify structured details_json populated on batch_college_schedule_items
      const [detailCheckRows] = await pool.query(
        'SELECT details_json FROM batch_college_schedule_items WHERE batch_id = ? LIMIT 1',
        [batchId],
      );
      expect((detailCheckRows as Array<{ details_json: unknown }>)[0]?.details_json).toBeTruthy();

      // 4. Verify Batch startDate edit automatically recalculates endDate & logs change history
      const beforeEditBatch = await request(app)
        .get(`/api/v1/admin/schedule/${batchId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const origEndDate = beforeEditBatch.body.data.batch.endDate as string;
      const origVer = Number(beforeEditBatch.body.data.batch.version);

      const shiftedBatchRes = await request(app)
        .patch(`/api/v1/admin/batches/${batchId}`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ startDate: '2026-12-07', version: origVer });
      expect(shiftedBatchRes.status).toBe(200);
      expect(shiftedBatchRes.body.data.endDate).not.toBe(origEndDate);

      const afterEditSched = await request(app)
        .get(`/api/v1/admin/schedule/${batchId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      const historyActions = (
        afterEditSched.body.data.changeHistory as Array<{ actionType: string }>
      ).map((h) => h.actionType);
      expect(historyActions).toContain('BATCH_CALENDAR_RECALCULATED');

      // 5. Verify Student Profile Picture Upload/Replace/Remove & Phone Update
      const stuLogin = await request(app)
        .post('/api/v1/auth/login')
        .send({ email: fallbackEmail, password: 'nec@123' });
      expect(stuLogin.status).toBe(200);
      expect(stuLogin.body.data.user.phone).toBe('+91 9876543210');
      const stuToken = stuLogin.body.data.tokens.accessToken as string;

      const tinyPng =
        'data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
      const profPatch = await request(app)
        .patch('/api/v1/auth/profile')
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ phone: '+91 9998887776', avatarData: tinyPng });
      expect(profPatch.status).toBe(200);
      expect(profPatch.body.data.avatarData).toBe(tinyPng);
      expect(profPatch.body.data.phone).toBe('+91 9998887776');

      const profRemoveAvatar = await request(app)
        .delete('/api/v1/auth/profile/avatar')
        .set('Authorization', `Bearer ${stuToken}`);
      expect(profRemoveAvatar.status).toBe(200);
      expect(profRemoveAvatar.body.data.avatarData).toBeNull();

      // 6. Verify Fullscreen 3-Exit Permanent Termination + Admin Reset on a Course Assessment
      const [courseAssessRows] = await pool.query(
        "SELECT id FROM assessments WHERE batch_id = ? AND assessment_kind = 'COURSE_ASSESSMENT' LIMIT 1",
        [batchId],
      );
      let testAssessId = (courseAssessRows as Array<{ id: number }>)[0]?.id;
      if (!testAssessId) {
        testAssessId = satAssessments[0]!.id;
      }

      const startProc = await request(app)
        .post('/api/v1/student/proctoring/session/start')
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ assessmentId: testAssessId, consentAccepted: true, cameraStatus: 'ACTIVE' });
      expect(startProc.status).toBe(201);
      const procSid = Number(startProc.body.data.sessionId);

      const exit1 = await request(app)
        .post(`/api/v1/student/proctoring/session/${procSid}/event`)
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ eventType: 'FULLSCREEN_EXIT' });
      expect(exit1.status).toBe(200);
      expect(exit1.body.data.fullscreenExitCount).toBe(1);
      expect(exit1.body.data.isTerminated).toBe(false);

      const exit2 = await request(app)
        .post(`/api/v1/student/proctoring/session/${procSid}/event`)
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ eventType: 'FULLSCREEN_EXIT' });
      expect(exit2.status).toBe(200);
      expect(exit2.body.data.fullscreenExitCount).toBe(2);
      expect(exit2.body.data.isTerminated).toBe(false);

      const exit3 = await request(app)
        .post(`/api/v1/student/proctoring/session/${procSid}/event`)
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ eventType: 'FULLSCREEN_EXIT' });
      expect(exit3.status).toBe(200);
      expect(exit3.body.data.fullscreenExitCount).toBe(3);
      expect(exit3.body.data.isTerminated).toBe(true);

      // Re-starting or submitting blocked assessment returns 403 Forbidden
      const blockedStart = await request(app)
        .post('/api/v1/student/proctoring/session/start')
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ assessmentId: testAssessId, consentAccepted: true, cameraStatus: 'ACTIVE' });
      expect(blockedStart.status).toBe(403);

      // Admin resets blocked attempt cleanly
      const resetRes = await request(app)
        .post(`/api/v1/admin/assessments/${testAssessId}/students/${importedStudentId}/reset-attempt`)
        .set('Authorization', `Bearer ${adminToken}`)
        .send({ reason: 'Approved technical retry after invigilation check' });
      expect(resetRes.status).toBe(200);
      expect(resetRes.body.data.reset).toBe(true);

      // Student can start proctoring again after Admin reset
      const restartProc = await request(app)
        .post('/api/v1/student/proctoring/session/start')
        .set('Authorization', `Bearer ${stuToken}`)
        .send({ assessmentId: testAssessId, consentAccepted: true, cameraStatus: 'ACTIVE' });
      expect(restartProc.status).toBe(201);

      // 7. Verify Student Analytics + AI Practice + Admin Leaderboard + Notification Delivery Log
      const stuAnalyticsRes = await request(app)
        .get('/api/v1/student/analytics/topics')
        .set('Authorization', `Bearer ${stuToken}`);
      expect(stuAnalyticsRes.status).toBe(200);
      expect(stuAnalyticsRes.body.data.overview).toBeDefined();

      const stuPracticeRes = await request(app)
        .get('/api/v1/student/practice/ai')
        .set('Authorization', `Bearer ${stuToken}`);
      expect(stuPracticeRes.status).toBe(200);
      expect(typeof stuPracticeRes.body.data.summary).toBe('string');

      const lbRes = await request(app)
        .get(`/api/v1/admin/contests/leaderboard?batchId=${batchId}`)
        .set('Authorization', `Bearer ${adminToken}`);
      expect(lbRes.status).toBe(200);
      expect(Array.isArray(lbRes.body.data.entries)).toBe(true);

      const notifHistRes = await request(app)
        .get('/api/v1/admin/notifications/history')
        .set('Authorization', `Bearer ${adminToken}`);
      expect(notifHistRes.status).toBe(200);
      expect(Array.isArray(notifHistRes.body.data)).toBe(true);
    } finally {
      for (const bid of createdBatchIds) {
        await pool.query('DELETE FROM proctoring_sessions WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM admin_feedback WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM batch_coordinators WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM student_batch_assignments WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM notifications WHERE batch_id = ?', [bid]);
        const [cRows] = await pool.query('SELECT id FROM contests WHERE batch_id = ?', [bid]);
        const cIds = (cRows as Array<{ id: number }>).map((r) => r.id);
        const [aRows] = await pool.query('SELECT id FROM assessments WHERE batch_id = ?', [bid]);
        const aIds = (aRows as Array<{ id: number }>).map((r) => r.id);
        const qIdSet = new Set<number>();
        if (cIds.length > 0) {
          const ph = cIds.map(() => '?').join(',');
          const [cqRows] = await pool.query(
            `SELECT question_id FROM contest_questions WHERE contest_id IN (${ph})`,
            cIds,
          );
          for (const q of cqRows as Array<{ question_id: number }>) qIdSet.add(Number(q.question_id));
          await pool.query(`DELETE FROM submissions WHERE contest_id IN (${ph})`, cIds);
          await pool.query(`DELETE FROM contest_mcq_submissions WHERE contest_id IN (${ph})`, cIds);
        }
        if (aIds.length > 0) {
          const ph = aIds.map(() => '?').join(',');
          const [aqRows] = await pool.query(
            `SELECT question_id FROM assessment_coding_questions WHERE assessment_id IN (${ph})`,
            aIds,
          );
          for (const q of aqRows as Array<{ question_id: number }>) qIdSet.add(Number(q.question_id));
          await pool.query(`DELETE FROM assessment_attempts WHERE assessment_id IN (${ph})`, aIds);
        }
        await pool.query('DELETE FROM mcq_questions WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM contests WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM assessments WHERE batch_id = ?', [bid]);
        const qIds = Array.from(qIdSet);
        if (qIds.length > 0) {
          const ph = qIds.map(() => '?').join(',');
          await pool.query(`DELETE FROM ai_questions WHERE id IN (${ph})`, qIds);
        }
        await pool.query('DELETE FROM schedule_item_change_history WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM batch_academic_calendar WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM home_study_plans WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM batch_college_schedule_items WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM curriculum_resources WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM curriculum_day_schedules WHERE batch_id = ?', [bid]);
        await pool.query('DELETE FROM curriculum_courses WHERE batch_id = ?', [bid]);
      }
      for (const iid of createdImportIds) {
        await pool.query('DELETE FROM master_timetable_imports WHERE id = ?', [iid]);
      }
      for (const eid of createdExcelImportIds) {
        await pool.query('DELETE FROM excel_import_batches WHERE id = ?', [eid]);
      }
      for (const email of createdUserEmails) {
        const [uRows] = await pool.query('SELECT id FROM users WHERE email = ?', [email]);
        for (const u of uRows as Array<{ id: number }>) {
          await pool.query(
            'DELETE sls FROM student_login_sessions sls INNER JOIN students s ON s.id = sls.student_id WHERE s.user_id = ?',
            [u.id],
          );
          await pool.query(
            'DELETE ps FROM proctoring_sessions ps INNER JOIN students s ON s.id = ps.student_id WHERE s.user_id = ?',
            [u.id],
          );
          await pool.query(
            'DELETE sba FROM student_batch_assignments sba INNER JOIN students s ON s.id = sba.student_id WHERE s.user_id = ?',
            [u.id],
          );
          await pool.query('DELETE FROM students WHERE user_id = ?', [u.id]);
          await pool.query('DELETE FROM users WHERE id = ?', [u.id]);
        }
      }
      for (const bid of createdBatchIds) {
        await pool.query('DELETE FROM batches WHERE id = ?', [bid]);
      }
    }
  }, 120000);
});
