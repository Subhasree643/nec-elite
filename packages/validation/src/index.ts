import { z } from 'zod';
import {
  ACTIVITY_TYPES,
  BATCH_STATUS,
  PAGINATION,
  PROGRAMMING_LANGUAGES,
  QUESTION_DIFFICULTY,
  STUDY_TASK_STATUS,
  USER_STATUS,
} from '@nec-elite/constants';

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(190),
  password: z.string().min(6, 'Password must be at least 6 characters').max(128),
});

export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Current password is required').max(128),
  newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128),
});

export const forgotPasswordRequestSchema = z.object({
  email: z.string().trim().email('Valid college email is required').max(190),
});

export const verifyResetCodeSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(190),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
});

export const resetPasswordWithCodeSchema = z.object({
  email: z.string().trim().email('Valid email is required').max(190),
  code: z.string().trim().regex(/^\d{6}$/, 'Verification code must be 6 digits'),
  newPassword: z.string().min(6, 'New password must be at least 6 characters').max(128),
});

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(PAGINATION.DEFAULT_PAGE),
  limit: z.coerce
    .number()
    .int()
    .min(1)
    .max(PAGINATION.MAX_LIMIT)
    .default(PAGINATION.DEFAULT_LIMIT),
  search: z.string().trim().max(120).optional(),
  sortBy: z.string().trim().max(50).optional(),
  sortOrder: z.enum(['ASC', 'DESC']).optional().default('DESC'),
  departmentId: z.coerce.number().int().positive().optional(),
  batchId: z.coerce.number().int().positive().optional(),
  status: z.string().trim().max(32).optional(),
  fromDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  toDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  cursor: z.string().trim().max(100).optional(),
});

export const createCoordinatorSchema = z.object({
  email: z.string().trim().email().max(190),
  fullName: z.string().trim().min(2).max(120),
  password: z.string().min(8).max(128),
  batchIds: z.array(z.number().int().positive()).optional().default([]),
});

export const updateCoordinatorSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  status: z.enum([USER_STATUS.ACTIVE, USER_STATUS.INACTIVE]).optional(),
  batchIds: z.array(z.number().int().positive()).optional(),
});

export const createDepartmentSchema = z.object({
  code: z.string().trim().min(2).max(16).toUpperCase(),
  emailCode: z.string().trim().max(32).optional().nullable(),
  name: z.string().trim().min(2).max(120),
});

export const updateDepartmentSchema = z.object({
  code: z.string().trim().min(2).max(16).toUpperCase().optional(),
  emailCode: z.string().trim().max(32).optional().nullable(),
  name: z.string().trim().min(2).max(120).optional(),
});

export const updateAccountStatusSchema = z.object({
  status: z.enum([USER_STATUS.ACTIVE, USER_STATUS.INACTIVE]),
  reason: z.string().trim().max(255).optional(),
});

export const notificationSettingsSchema = z.object({
  dailyNotificationTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/, 'Time must be in 24-hour HH:MM format (e.g. 00:00 or 07:00)'),
  timezone: z.string().trim().min(3).max(64).optional(),
  batchId: z.number().int().positive().optional(),
});

export const createBatchSchema = z
  .object({
    departmentId: z.number().int().positive().optional(),
    departmentIds: z.array(z.number().int().positive()).optional(),
    name: z.string().trim().min(2).max(80),
    academicYear: z.string().trim().min(4).max(20),
    startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
    timezone: z.string().trim().min(3).max(64).optional().default('Asia/Kolkata'),
    dailyNotificationTime: z
      .string()
      .trim()
      .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
      .optional()
      .default('00:00'),
    includeSaturdays: z.boolean().optional().default(true),
    status: z
      .enum([
        BATCH_STATUS.PLANNED,
        BATCH_STATUS.ACTIVE,
        BATCH_STATUS.COMPLETED,
        BATCH_STATUS.ARCHIVED,
      ])
      .optional()
      .default(BATCH_STATUS.ACTIVE),
  })
  .refine((v) => Boolean(v.departmentId) || (v.departmentIds && v.departmentIds.length > 0), {
    message: 'Select at least one department for the batch',
    path: ['departmentIds'],
  });

export const updateBatchSchema = z.object({
  name: z.string().trim().min(2).max(80).optional(),
  academicYear: z.string().trim().min(4).max(20).optional(),
  startDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  status: z
    .enum([
      BATCH_STATUS.PLANNED,
      BATCH_STATUS.ACTIVE,
      BATCH_STATUS.COMPLETED,
      BATCH_STATUS.ARCHIVED,
    ])
    .optional(),
  endDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable().optional(),
  timezone: z.string().trim().min(3).max(64).optional(),
  dailyNotificationTime: z
    .string()
    .trim()
    .regex(/^([01]\d|2[0-3]):[0-5]\d$/)
    .optional(),
  includeSaturdays: z.boolean().optional(),
  holidayDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  workingDates: z.array(z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
  currentAcademicDay: z.number().int().min(1).max(365).optional(),
  allowFutureTasks: z.boolean().optional(),
  departmentIds: z.array(z.number().int().positive()).min(1).optional(),
  version: z.number().int().positive(),
});

export const globalFutureTasksToggleSchema = z.object({
  allowFutureTasks: z.boolean(),
});

/** Preserves leading zeros by keeping rollNumber strictly as trimmed string */
export const createStudentSchema = z.object({
  rollNumber: z
    .string()
    .trim()
    .min(2, 'Roll number is required')
    .max(32)
    .regex(/^[A-Za-z0-9_-]+$/, 'Invalid roll number format'),
  email: z.string().trim().email().max(190),
  fullName: z.string().trim().min(2).max(120),
  password: z.string().min(6).max(128).optional(),
  phone: z.string().trim().max(20).nullable().optional(),
  departmentId: z.number().int().positive(),
  batchId: z.number().int().positive(),
});

export const updateStudentSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{7,20}$/, 'Phone number must be 7-20 valid phone characters')
    .nullable()
    .optional()
    .or(z.literal('')),
  batchId: z.number().int().positive().optional(),
  status: z
    .enum([USER_STATUS.PENDING_APPROVAL, USER_STATUS.ACTIVE, USER_STATUS.INACTIVE])
    .optional(),
  version: z.number().int().positive(),
});

export const approvePendingStudentsSchema = z.object({
  batchId: z.number().int().positive().optional(),
  studentIds: z.array(z.number().int().positive()).optional(),
});

export const studentSelfProfileUpdateSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{7,20}$/, 'Phone number must be 7-20 valid phone characters')
    .nullable()
    .optional()
    .or(z.literal('')),
});

const avatarDataUriSchema = z
  .string()
  .trim()
  .max(900_000, 'Profile picture is too large (max ~650 KB encoded image)')
  .refine(
    (v) => /^data:image\/(png|jpeg|jpg|webp|gif);base64,[A-Za-z0-9+/=]+$/.test(v),
    'Profile picture must be a valid PNG, JPEG, WebP, or GIF image',
  );

export const updateProfileSchema = z.object({
  fullName: z.string().trim().min(2).max(120).optional(),
  phone: z
    .string()
    .trim()
    .regex(/^[0-9+\-\s()]{7,20}$/, 'Phone number must be 7-20 valid phone characters')
    .nullable()
    .optional()
    .or(z.literal('')),
  avatarData: avatarDataUriSchema.nullable().optional(),
});

export const resetProctoringAttemptSchema = z.object({
  reason: z.string().trim().min(3, 'Reason is required to reset blocked attempt').max(255),
});

export const excelMappingSchema = z.object({
  sheetName: z.string().trim().min(1).max(120),
  departmentId: z.number().int().positive().nullable().optional(),
  batchId: z.number().int().positive(),
  columnMapping: z.object({
    rollNumber: z.string().trim().optional(),
    email: z.string().trim().min(1),
    fullName: z.string().trim().optional(),
    departmentCode: z.string().trim().optional(),
    batchLabel: z.string().trim().optional(),
    phone: z.string().trim().optional(),
    password: z.string().trim().optional(),
    electives: z.string().trim().optional(),
  }),
});

export const resetStudentPasswordSchema = z.object({
  password: z.string().min(6).max(128).optional(),
});

export const studyPlanMappingSchema = z.object({
  sheetName: z.string().trim().min(1).max(120),
  columnMapping: z.object({
    rollNumber: z.string().trim().optional(),
    email: z.string().trim().optional(),
    batchName: z.string().trim().optional(),
    departmentCode: z.string().trim().optional(),
    academicDay: z.string().trim().min(1),
    scheduledDate: z.string().trim().optional(),
    subjectName: z.string().trim().min(1),
    topicName: z.string().trim().min(1),
    taskTitle: z.string().trim().optional(),
    taskDescription: z.string().trim().optional(),
    durationMinutes: z.string().trim().optional(),
  }),
});

export const updateStudyTaskStatusSchema = z.object({
  status: z.enum([STUDY_TASK_STATUS.PENDING, STUDY_TASK_STATUS.COMPLETED]),
  version: z.number().int().positive(),
});

export const holidayConfigSchema = z.object({
  calendarDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  isHoliday: z.boolean(),
  label: z.string().trim().min(2).max(120),
});

export const createTimetableEntrySchema = z.object({
  batchId: z.number().int().positive(),
  academicDayNumber: z.number().int().positive(),
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
  title: z.string().trim().min(2).max(160),
  notes: z.string().trim().max(1000).nullable().optional(),
  isLocked: z.boolean().optional().default(true),
});

export const updateTimetableEntrySchema = z.object({
  scheduledDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).optional(),
  title: z.string().trim().min(2).max(160).optional(),
  notes: z.string().trim().max(1000).nullable().optional(),
  isLocked: z.boolean().optional(),
  reason: z.string().trim().min(5, 'Mandatory reason (min 5 chars) is required').max(500),
  version: z.number().int().positive(),
});

export const createActivitySchema = z.object({
  timetableEntryId: z.number().int().positive(),
  title: z.string().trim().min(2).max(160),
  description: z.string().trim().min(2).max(2000),
  activityType: z.enum([
    ACTIVITY_TYPES.CONCEPT,
    ACTIVITY_TYPES.CODING_PRACTICE,
    ACTIVITY_TYPES.ASSESSMENT,
    ACTIVITY_TYPES.WORKSHOP,
  ]),
  topicId: z.number().int().positive().nullable().optional(),
  durationMinutes: z.number().int().min(5).max(480),
});

export const generateAiQuestionsSchema = z.object({
  topicId: z.number().int().positive(),
  difficulty: z.enum([QUESTION_DIFFICULTY.MEDIUM, QUESTION_DIFFICULTY.HARD]),
  count: z.number().int().min(1).max(6).default(2),
});

export const reviewQuestionSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reviewNotes: z.string().trim().max(500).optional(),
});

export const submitAssessmentSchema = z.object({
  mcqAnswers: z.record(z.string(), z.number().int().min(0).max(5)).optional().default({}),
  codingAnswers: z
    .array(
      z.object({
        questionId: z.number().int().positive(),
        language: z.enum([
          PROGRAMMING_LANGUAGES.JAVA,
          PROGRAMMING_LANGUAGES.PYTHON,
          PROGRAMMING_LANGUAGES.CPP,
        ]),
        sourceCode: z.string().min(1).max(100_000),
      }),
    )
    .optional()
    .default([]),
});

export const submitContestMcqSchema = z.object({
  answers: z.record(z.string(), z.number().int().min(0).max(5)),
});

export const sendAdminFeedbackSchema = z
  .object({
    targetScope: z.enum(['INDIVIDUAL', 'BATCH', 'DEPARTMENT']),
    batchId: z.number().int().positive().nullable().optional(),
    departmentId: z.number().int().positive().nullable().optional(),
    studentId: z.number().int().positive().nullable().optional(),
    contestId: z.number().int().positive().nullable().optional(),
    title: z.string().trim().min(2).max(160),
    message: z.string().trim().min(2).max(2000),
  })
  .refine(
    (v) =>
      (v.targetScope === 'INDIVIDUAL' && Boolean(v.studentId)) ||
      (v.targetScope === 'BATCH' && Boolean(v.batchId)) ||
      (v.targetScope === 'DEPARTMENT' && Boolean(v.departmentId)),
    { message: 'Target recipient (studentId, batchId, or departmentId) is required for the selected scope' },
  );

export const generateContestSchema = z.object({
  batchId: z.number().int().positive(),
  title: z.string().trim().min(3).max(160),
  description: z.string().trim().min(5).max(2000),
  startTime: z.string().datetime(),
  endTime: z.string().datetime(),
});

export const contestApprovalSchema = z.object({
  decision: z.enum(['APPROVED', 'REJECTED']),
  reason: z.string().trim().max(500).optional(),
  version: z.number().int().positive(),
});

export const submitCodeSchema = z.object({
  contestId: z.number().int().positive(),
  questionId: z.number().int().positive(),
  language: z.enum([
    PROGRAMMING_LANGUAGES.JAVA,
    PROGRAMMING_LANGUAGES.PYTHON,
    PROGRAMMING_LANGUAGES.CPP,
  ]),
  sourceCode: z.string().min(1, 'Source code cannot be empty').max(65536),
});

export const sendNotificationSchema = z.object({
  batchId: z.number().int().positive(),
  title: z.string().trim().min(2).max(160),
  message: z.string().trim().min(2).max(2000),
  category: z.string().trim().min(2).max(40).default('ANNOUNCEMENT'),
});

export const editCollegeScheduleItemSchema = z.object({
  title: z.string().trim().min(2).max(220).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  slotOrder: z.number().int().min(1).max(30).optional(),
  itemType: z
    .enum([
      'ONLINE_COURSE',
      'TOPIC_LEARNING',
      'CODING_PRACTICE',
      'COMPANY_PROBLEM',
      'PRACTICAL',
      'ASSESSMENT',
      'APTITUDE',
    ])
    .optional(),
  resources: z
    .array(
      z.object({
        resourceType: z.string().trim().min(1).max(32),
        title: z.string().trim().min(1).max(255),
        externalId: z.string().nullable().optional(),
        url: z.string().nullable().optional(),
        linkAvailable: z.boolean().optional().default(false),
        topicHint: z.string().nullable().optional(),
        companyTags: z.string().nullable().optional(),
        difficultyHint: z.string().optional(),
      }),
    )
    .optional(),
  reason: z.string().trim().min(3).max(300),
});

export const addCollegeScheduleItemSchema = z.object({
  departmentId: z.number().int().positive(),
  academicDayNumber: z.number().int().positive(),
  startTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  endTime: z.string().regex(/^\d{2}:\d{2}$/).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(480),
  itemType: z.enum([
    'ONLINE_COURSE',
    'TOPIC_LEARNING',
    'CODING_PRACTICE',
    'COMPANY_PROBLEM',
    'PRACTICAL',
    'ASSESSMENT',
    'APTITUDE',
  ]),
  title: z.string().trim().min(2).max(220),
  description: z.string().trim().max(4000).nullable().optional(),
  reason: z.string().trim().min(3).max(300),
});

export const moveScheduleItemSchema = z.object({
  targetDayNumber: z.number().int().positive(),
  reason: z.string().trim().min(3).max(300),
});

export const swapScheduleDaysSchema = z.object({
  departmentId: z.number().int().positive(),
  dayA: z.number().int().positive(),
  dayB: z.number().int().positive(),
  reason: z.string().trim().min(3).max(300),
});

export const editHomeStudyTaskSchema = z.object({
  title: z.string().trim().min(2).max(220).optional(),
  description: z.string().trim().max(4000).nullable().optional(),
  durationMinutes: z.number().int().min(5).max(480).optional(),
  taskType: z
    .enum([
      'REVISION',
      'ONLINE_RESOURCE',
      'CODING_PROBLEM',
      'COMPANY_PROBLEM',
      'CONCEPTUAL_MCQ',
      'PRACTICE',
    ])
    .optional(),
  reason: z.string().trim().min(3).max(300),
});

export const rescheduleAssessmentSchema = z.object({
  academicDayNumber: z.number().int().positive(),
  durationMinutes: z.number().int().min(10).max(300).optional(),
  proctoringMode: z.string().trim().max(255).nullable().optional(),
  reason: z.string().trim().min(3).max(300),
});

export const batchScheduleApprovalSchema = z.object({
  reason: z.string().trim().max(300).optional(),
  approveContestsToo: z.boolean().optional().default(true),
  activatePendingStudentsToo: z.boolean().optional().default(true),
});

export const studentHeartbeatSchema = z.object({
  pagePath: z.string().trim().min(1).max(140).default('/'),
  eventType: z.string().trim().min(2).max(48).default('HEARTBEAT'),
  details: z.string().trim().max(255).nullable().optional(),
  isClosing: z.boolean().optional().default(false),
});

export const proctoringStartSchema = z
  .object({
    assessmentId: z.number().int().positive().nullable().optional(),
    contestId: z.number().int().positive().nullable().optional(),
    consentAccepted: z.boolean(),
    cameraStatus: z
      .enum(['NOT_STARTED', 'ACTIVE', 'DENIED', 'DISCONNECTED', 'FAILED'])
      .default('NOT_STARTED'),
  })
  .refine((v) => Boolean(v.assessmentId) || Boolean(v.contestId), {
    message: 'Either assessmentId or contestId is required',
  });

export const proctoringEventSchema = z.object({
  eventType: z.enum([
    'CAMERA_GRANTED',
    'CAMERA_DENIED',
    'CAMERA_DISCONNECTED',
    'TAB_SWITCH',
    'WINDOW_BLUR',
    'COPY_ATTEMPT',
    'PASTE_ATTEMPT',
    'CUT_ATTEMPT',
    'CONTEXT_MENU_ATTEMPT',
    'FULLSCREEN_EXIT',
    'SESSION_ENDED',
  ]),
  cameraStatus: z
    .enum(['NOT_STARTED', 'ACTIVE', 'DENIED', 'DISCONNECTED', 'FAILED'])
    .optional(),
  details: z.string().trim().max(255).nullable().optional(),
});

export const proctoringSnapshotSchema = z.object({
  cameraStatus: z.enum(['NOT_STARTED', 'ACTIVE', 'DENIED', 'DISCONNECTED', 'FAILED']),
  snapshotBase64: z.string().max(220_000).nullable().optional(),
});

export const assignStudentElectivesSchema = z.object({
  courseCodes: z.array(z.string().trim().min(3).max(32)).max(10),
});

export const bulkAssignElectivesSchema = z.object({
  batchId: z.number().int().positive(),
  studentIds: z.array(z.number().int().positive()).min(1),
  courseCodes: z.array(z.string().trim().min(3).max(32)).max(10),
});

export const deleteBatchConfirmSchema = z.object({
  confirmBatchName: z.string().trim().min(1).max(80),
});

export const recordAssessmentQuestionOpenSchema = z.object({
  questionKind: z.enum(['MCQ', 'CODING']),
  questionId: z.number().int().positive(),
});

export const submitDailyAptitudeSchema = z.object({
  answers: z.record(z.string(), z.number().int().min(0).max(5)),
});
