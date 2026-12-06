import type {
  ActivityType,
  BatchStatus,
  ContestStatus,
  ExcelImportStatus,
  ExcelRowStatus,
  ProgrammingLanguage,
  QuestionDifficulty,
  QuestionReviewStatus,
  StudyPlanMatchScope,
  StudyTaskStatus,
  SubmissionVerdict,
  UserRole,
  UserStatus,
} from '@nec-elite/constants';

export interface ApiErrorDetail {
  field?: string;
  message: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: ApiErrorDetail[];
  };
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
}

export interface PaginationMeta {
  page: number;
  limit: number;
  totalRecords: number;
  totalPages: number;
  nextCursor?: string | null;
}

export interface PaginatedResponse<T> {
  success: true;
  data: T[];
  pagination: PaginationMeta;
}

export interface AuthUser {
  id: number;
  email: string;
  fullName: string;
  role: UserRole;
  status: UserStatus;
  mustChangePassword?: boolean;
  isTestAccount?: boolean;
  studentId?: number | null;
  rollNumber?: string | null;
  batchId?: number | null;
  assignedBatchIds?: number[];
}

export interface ForgotPasswordResponseDto {
  sent: boolean;
  message: string;
  deliveryMode?: 'EMAIL' | 'DEV_PREVIEW';
  devCode?: string;
}

export interface AuthTokens {
  accessToken: string;
  refreshToken?: string;
  expiresInSeconds: number;
}

export interface LoginResponseData {
  user: AuthUser;
  tokens: AuthTokens;
}

export interface DepartmentDto {
  id: number;
  code: string;
  emailCode?: string | null;
  name: string;
  createdAt: string;
}

export type ScheduleApprovalStatus =
  | 'NONE'
  | 'PENDING_APPROVAL'
  | 'APPROVED'
  | 'PUBLISHED'
  | 'REJECTED';

export interface BatchDto {
  id: number;
  departmentId: number | null;
  departmentCode: string;
  departmentName: string;
  departments?: Array<{ id: number; code: string; name: string }>;
  name: string;
  academicYear: string;
  startDate: string;
  endDate: string | null;
  timezone?: string;
  dailyNotificationTime?: string;
  includeSaturdays?: boolean;
  status: BatchStatus;
  currentAcademicDay: number;
  allowFutureTasks: boolean;
  scheduleApprovalStatus?: ScheduleApprovalStatus;
  studentCount: number;
  coordinatorCount: number;
  version: number;
  createdAt: string;
}

export interface BatchEditImpactDto {
  calendarDaysCount: number;
  affectedCollegeItemsCount: number;
  affectedHomePlansCount: number;
  affectedUpcomingAssessmentsCount: number;
  preservedCompletedAssessmentsCount: number;
  affectedUpcomingContestsCount: number;
  preservedStartedOrCompletedContestsCount: number;
  warnings: string[];
}

export interface DailyNotificationSettingsDto {
  dailyNotificationTime: string;
  defaultTimezone: string;
  batchId?: number | null;
}

export interface CoordinatorDto {
  id: number;
  email: string;
  fullName: string;
  status: UserStatus;
  assignedBatches: Array<{ id: number; name: string }>;
  createdAt: string;
}

export interface StudentDto {
  id: number;
  userId: number;
  rollNumber: string;
  email: string;
  fullName: string;
  phone: string | null;
  departmentId: number;
  departmentCode: string;
  batchId: number | null;
  batchName: string | null;
  status: UserStatus;
  isTestAccount?: boolean;
  version: number;
  createdAt: string;
}

export interface HolidayConfigDto {
  id: number;
  batchId: number;
  calendarDate: string;
  isHoliday: boolean;
  label: string;
  createdAt: string;
}

export interface LearningActivityDto {
  id: number;
  timetableEntryId: number;
  title: string;
  description: string;
  activityType: ActivityType;
  topicName: string | null;
  durationMinutes: number;
  completedByMe?: boolean;
}

export interface TimetableEntryDto {
  id: number;
  batchId: number;
  academicDayNumber: number;
  scheduledDate: string;
  title: string;
  notes: string | null;
  isLocked: boolean;
  version: number;
  activities: LearningActivityDto[];
  updatedAt: string;
}

export interface ScheduleChangeHistoryDto {
  id: number;
  timetableEntryId: number;
  batchId: number;
  batchName: string;
  academicDayNumber: number;
  oldPayload: Record<string, unknown>;
  newPayload: Record<string, unknown>;
  changedById: number;
  changedByName: string;
  reason: string;
  createdAt: string;
}

export interface ExcelStageResponse {
  importBatchId: number;
  fileName: string;
  sheets: string[];
  selectedSheet: string;
  headers: string[];
  sampleRows: Array<Record<string, string>>;
  totalRows: number;
}

export interface ExcelPreviewRowDto {
  id: number;
  rowNumber: number;
  rollNumber: string;
  email: string;
  fullName: string;
  departmentCode?: string | null;
  displayUsername?: string;
  phone: string | null;
  rowStatus: ExcelRowStatus;
  errors: string[];
}

export interface ExcelPreviewResponse {
  importBatchId: number;
  status: ExcelImportStatus;
  summary: {
    totalRows: number;
    validCount: number;
    duplicateInFileCount: number;
    alreadyExistsCount: number;
    invalidCount: number;
  };
  rows: ExcelPreviewRowDto[];
  pagination: PaginationMeta;
}

export interface IssuedStudentCredentialDto {
  studentId: number;
  rollNumber: string;
  fullName: string;
  email: string;
  passwordPolicyNotice?: string;
}

export interface StudentCreatedResponseDto extends StudentDto {
  issuedCredential?: IssuedStudentCredentialDto;
}

export interface ExcelCommitResponse {
  importBatchId: number;
  status: ExcelImportStatus;
  importedCount: number;
  skippedCount: number;
  summary: ExcelPreviewResponse['summary'];
  issuedCredentials?: IssuedStudentCredentialDto[];
}

export interface StudyPlanPreviewRowDto {
  id: number;
  rowNumber: number;
  targetIdentifier: string;
  matchScope: StudyPlanMatchScope;
  academicDayNumber: number;
  scheduledDate: string | null;
  subjectName: string;
  topicName: string;
  taskTitle: string;
  durationMinutes: number;
  matchedStudentCount: number;
  errors: string[];
}

export interface StudyPlanPreviewResponse {
  importBatchId: number;
  status: ExcelImportStatus;
  summary: {
    totalRows: number;
    matchedRows: number;
    unmatchedRows: number;
    invalidRows: number;
    uniqueStudentsMatched: number;
    totalTasksToAllocate: number;
  };
  rows: StudyPlanPreviewRowDto[];
  pagination: PaginationMeta;
}

export interface StudyPlanCommitResponse {
  importBatchId: number;
  status: ExcelImportStatus;
  matchedStudentsCount: number;
  allocatedTasksCount: number;
  notifiedStudentsCount: number;
}

export interface PersonalizedStudyTaskDto {
  id: number;
  studentId: number;
  departmentId?: number | null;
  courseId?: number | null;
  courseCode?: string | null;
  academicDayNumber: number;
  scheduledDate: string | null;
  subjectName: string;
  topicName: string;
  taskTitle: string;
  taskDescription: string | null;
  onlineCourses?: string | null;
  practiceResources?: string | null;
  companyProblems?: string | null;
  assessmentDetails?: string | null;
  durationMinutes: number;
  status: StudyTaskStatus;
  completedAt: string | null;
  isFutureDay?: boolean;
  version: number;
}

export interface StudentRoadmapMetaDto {
  currentAcademicDay: number;
  allowFutureTasks: boolean;
  hiddenFutureTasksCount: number;
}

export interface MasterTimetableDepartmentSummaryDto {
  departmentCode: string;
  departmentId: number | null;
  departmentName: string | null;
  eligibleStudentsCount: number;
  coursesCount: number;
  dayEntriesCount: number;
  tasksToAllocateCount: number;
}

export interface MasterTimetableCoursePreviewDto {
  courseName: string;
  codes: string[];
  departmentScope: string;
  applicableDepartments: string[];
  daysLabel: string;
  durationLabel: string;
  isDailyRecurring: boolean;
  dayTopicsCount: number;
}

export interface MasterTimetablePreviewResponse {
  importId: number;
  batchId?: number | null;
  batchName?: string | null;
  fileName: string;
  workbookTitle: string | null;
  status: ExcelImportStatus;
  sheets: string[];
  coursesCount: number;
  dayEntriesCount: number;
  totalTasksToAllocate: number;
  matchedStudentsCount: number;
  validationErrors: string[];
  departmentBreakdown: MasterTimetableDepartmentSummaryDto[];
  courses: MasterTimetableCoursePreviewDto[];
}

export interface MasterTimetableCommitResponse {
  importId: number;
  batchId?: number | null;
  batchName?: string | null;
  status: ExcelImportStatus;
  coursesUpserted: number;
  dayEntriesUpserted: number;
  matchedStudentsCount: number;
  allocatedTasksCount: number;
  notifiedStudentsCount: number;
  resourcesExtracted?: number;
  collegeItemsCreated?: number;
  homeStudyPlansCreated?: number;
  assessmentsScheduled?: number;
  weeklyContestsGenerated?: number;
  studentsImportedPending?: number;
  flaggedAssessmentsCount?: number;
  flaggedContestsCount?: number;
  scheduleApprovalStatus?: ScheduleApprovalStatus;
  departmentBreakdown: MasterTimetableDepartmentSummaryDto[];
}

export interface BatchCalendarDayDto {
  id: number;
  batchId: number;
  calendarDate: string;
  dayType: 'WORKING' | 'SUNDAY' | 'HOLIDAY';
  academicDayNumber: number | null;
  weekNumber: number;
  label: string | null;
}

export interface ScheduleItemChangeHistoryDto {
  id: number;
  batchId: number;
  entityKind: 'COLLEGE_ITEM' | 'HOME_TASK' | 'ASSESSMENT' | 'BATCH_SCHEDULE';
  entityId: number;
  academicDayNumber: number | null;
  actionType: string;
  previousValue: Record<string, unknown> | null;
  newValue: Record<string, unknown> | null;
  changedById: number;
  changedByName: string;
  reason: string;
  createdAt: string;
}

export interface BatchScheduleOverviewResponse {
  batch: BatchDto;
  calendar: BatchCalendarDayDto[];
  collegeItems: CollegeScheduleItemDto[];
  homePlans: HomeStudyPlanDto[];
  assessments: AssessmentSummaryDto[];
  contests: ContestDto[];
  courses: Array<{
    id: number;
    canonicalKey: string;
    primaryCode: string | null;
    courseName: string;
    departmentScope: string;
    daysLabel: string;
    durationLabel: string;
    isDailyRecurring: boolean;
    onlineCourses: string | null;
    practiceResources: string | null;
    companyProblems: string | null;
    assessmentDetails: string | null;
  }>;
  changeHistory: ScheduleItemChangeHistoryDto[];
}

export interface ResourceLinkDto {
  id?: number;
  resourceType: string;
  title: string;
  externalId?: string | null;
  url: string | null;
  linkAvailable: boolean;
  topicHint?: string | null;
  companyTags?: string | null;
  difficultyHint?: string;
}

export interface CollegeScheduleItemDto {
  id: number;
  batchId: number;
  departmentId: number;
  courseId: number | null;
  academicDayNumber: number;
  scheduledDate: string;
  startTime: string | null;
  endTime: string | null;
  durationMinutes: number;
  slotOrder: number;
  itemType: string;
  title: string;
  description: string | null;
  resources: ResourceLinkDto[];
  topics: string[];
  isSystemGenerated: boolean;
  sourceTag: string;
  status: 'PENDING' | 'COMPLETED';
  completedAt: string | null;
}

export interface HomeStudyTaskDto {
  id: number;
  homeStudyPlanId: number;
  batchId: number;
  departmentId: number;
  courseId: number | null;
  academicDayNumber: number;
  taskOrder: number;
  taskType: string;
  title: string;
  description: string | null;
  topicName: string;
  durationMinutes: number;
  resources: ResourceLinkDto[];
  sourceTag: string;
  status: 'PENDING' | 'COMPLETED';
  completedAt: string | null;
}

export interface HomeStudyPlanDto {
  id: number;
  batchId: number;
  departmentId: number;
  academicDayNumber: number;
  scheduledDate: string;
  totalMinutes: number;
  syllabusTopics: string[];
  tasks: HomeStudyTaskDto[];
}

export interface McqQuestionDto {
  id: number;
  difficulty: 'EASY' | 'MEDIUM' | 'HARD';
  questionText: string;
  options: string[];
  sourceReference?: string | null;
}

export interface AssessmentAttemptSummaryDto {
  id: number;
  mcqScore: number;
  codingScore: number;
  totalScore: number;
  maxScore: number;
  percentScore: number;
  passed: boolean;
  submittedAt: string;
}

export interface AssessmentSummaryDto {
  id: number;
  batchId: number;
  departmentId: number | null;
  departmentCode?: string | null;
  courseId: number | null;
  assessmentKind: 'COURSE_ASSESSMENT' | 'SATURDAY_APTITUDE' | 'MONTHLY_APTITUDE_MOCK' | 'CONCEPTUAL_MCQ';
  title: string;
  description: string | null;
  academicDayNumber: number;
  scheduledDate: string;
  durationMinutes: number;
  codingQuestionCount: number;
  mcqQuestionCount: number;
  passingCriteria: string | null;
  passingPercent: number;
  targetPercent: number | null;
  proctoringMode: string | null;
  topicsText: string | null;
  mockSource: string | null;
  status: string;
  validationStatus?: 'VALID' | 'FLAGGED';
  validationIssues?: string[] | null;
  attempt?: AssessmentAttemptSummaryDto | null;
}

export interface AssessmentDetailDto extends AssessmentSummaryDto {
  mcqs: McqQuestionDto[];
  codingQuestions: StudentContestQuestionDto[];
  mcqReview?: Array<{
    mcqId: number;
    questionText: string;
    selectedOption: number | null;
    correctOptionIndex: number;
    isCorrect: boolean;
    explanation: string;
  }>;
}

export interface AdminFeedbackDto {
  id: number;
  senderId: number;
  senderName: string;
  targetScope: 'INDIVIDUAL' | 'BATCH' | 'DEPARTMENT';
  batchId: number | null;
  batchName: string | null;
  departmentId: number | null;
  departmentCode: string | null;
  studentId: number | null;
  studentName: string | null;
  contestId: number | null;
  title: string;
  message: string;
  recipientCount: number;
  createdAt: string;
}

export interface QuestionTestCaseAdminDto {
  id: number;
  inputData: string;
  expectedOutput: string;
  isHidden: boolean;
  weight: number;
}

export interface AdminQuestionDto {
  id: number;
  topicId: number;
  topicName: string;
  title: string;
  description: string;
  difficulty: QuestionDifficulty;
  constraintsText: string;
  referenceSolution: string;
  timeLimitMs: number;
  memoryLimitKb: number;
  reviewStatus: QuestionReviewStatus;
  createdBySource: 'AI';
  testCases: QuestionTestCaseAdminDto[];
  createdAt: string;
}

export interface StudentContestQuestionDto {
  id: number;
  slotOrder: number;
  topicName: string;
  title: string;
  description: string;
  difficulty: QuestionDifficulty;
  constraintsText: string;
  timeLimitMs: number;
  memoryLimitKb: number;
  sampleTestCases: Array<{
    id: number;
    inputData: string;
    expectedOutput: string;
  }>;
}

export interface ContestDto {
  id: number;
  batchId: number;
  batchName: string;
  weekNumber?: number | null;
  academicDayStart?: number | null;
  academicDayEnd?: number | null;
  title: string;
  description: string;
  status: ContestStatus;
  startTime: string;
  endTime: string;
  questionCount: number;
  easyCount?: number;
  mediumCount: number;
  hardCount: number;
  mcqCount?: number;
  isAutoGenerated?: boolean;
  leaderboardPublishAt?: string | null;
  validationStatus?: 'VALID' | 'FLAGGED';
  validationIssues?: string[] | null;
  version: number;
  createdAt: string;
}

export interface ContestDetailForStudentDto extends ContestDto {
  questions: StudentContestQuestionDto[];
  mcqs?: McqQuestionDto[];
  mcqSubmission?: {
    correctCount: number;
    totalQuestions: number;
    mcqScore: number;
    submittedAt: string;
  } | null;
}

export interface SubmissionDto {
  id: number;
  contestId: number;
  contestTitle?: string;
  questionId: number;
  questionTitle?: string;
  studentId: number;
  language: ProgrammingLanguage;
  sourceCode?: string;
  verdict: SubmissionVerdict;
  score: number;
  passedTestCases: number;
  totalTestCases: number;
  executionTimeMs: number | null;
  memoryUsedKb: number | null;
  compileOutput: string | null;
  runtimeError: string | null;
  createdAt: string;
}

export interface LeaderboardEntryDto {
  rank: number;
  studentId: number;
  rollNumber: string;
  fullName: string;
  departmentCode?: string;
  codingScore?: number;
  mcqScore?: number;
  totalScore: number;
  solvedCount: number;
  totalTimeMs: number;
  completionStatus?: string;
}

export interface TopicMetricDto {
  topicId: number;
  topicName: string;
  attemptedCount: number;
  solvedCount: number;
  accuracyPercent: number;
  isWeakTopic: boolean;
}

export interface BadgeDto {
  id: number;
  code: string;
  name: string;
  description: string;
  earnedAt: string | null;
}

export interface StudentStreakDto {
  currentStreak: number;
  longestStreak: number;
  lastActivityDate: string | null;
}

export interface NotificationDto {
  id: number;
  title: string;
  message: string;
  category: string;
  referenceType?: string | null;
  referenceId?: number | null;
  targetPath?: string | null;
  isRead: boolean;
  readAt: string | null;
  createdAt: string;
}

export interface StudentLoginActivityEventDto {
  id: number;
  eventType: string;
  pagePath: string;
  details: string | null;
  occurredAt: string;
}

export interface StudentLoginActivitySessionDto {
  sessionId: number;
  studentId: number;
  rollNumber: string;
  studentName: string;
  email: string;
  departmentCode: string;
  batchName: string | null;
  loginDate: string;
  loginTime: string;
  logoutTime: string | null;
  sessionDurationSeconds: number;
  dailyUsageSeconds: number;
  sessionsCountForDay: number;
  lastActivityTime: string;
  isActive: boolean;
  closeReason: string | null;
  pagesAccessed: string[];
  events: StudentLoginActivityEventDto[];
}

export interface ProctoringEventDto {
  id: number;
  proctoringSessionId: number;
  eventType: string;
  severity: 'INFO' | 'WARNING' | 'HIGH';
  details: string | null;
  occurredAt: string;
}

export interface ProctoringSessionDto {
  id: number;
  studentId: number;
  rollNumber: string;
  studentName: string;
  departmentCode: string;
  batchName: string | null;
  assessmentId: number | null;
  contestId: number | null;
  examTitle: string;
  examStatus: 'IN_PROGRESS' | 'SUBMITTED' | 'ENDED';
  cameraStatus: 'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'DISCONNECTED' | 'FAILED';
  consentAccepted: boolean;
  latestSnapshotBase64: string | null;
  tabSwitchCount: number;
  copyPasteCount: number;
  violationCount: number;
  flaggedForReview: boolean;
  startedAt: string;
  lastHeartbeatAt: string;
  endedAt: string | null;
  submittedAt: string | null;
  recentEvents?: ProctoringEventDto[];
}

export interface AuditLogDto {
  id: number;
  actorId: number | null;
  actorName: string | null;
  actorRole: UserRole | null;
  action: string;
  entityType: string;
  entityId: string;
  details: Record<string, unknown>;
  ipAddress: string | null;
  createdAt: string;
}
