import type {
  AdminContestLeaderboardEntryDto,
  AdminDashboardSummaryDto,
  AdminFeedbackDto,
  AdminNotificationLogDto,
  AdminQuestionDto,
  AiPracticeRecommendationsDto,
  ApiErrorResponse,
  ApiSuccessResponse,
  AssessmentDetailDto,
  AssessmentSummaryDto,
  AuditLogDto,
  AuthTokens,
  AuthUser,
  BadgeDto,
  BatchDeleteImpactDto,
  BatchDto,
  BatchEditImpactDto,
  CollegeScheduleItemDto,
  ContestDetailForStudentDto,
  ContestDto,
  CoordinatorDto,
  DailyAptitudeQuizDto,
  DailyNotificationSettingsDto,
  DepartmentDto,
  ExcelCommitResponse,
  ExcelPreviewResponse,
  ExcelStageResponse,
  ForgotPasswordResponseDto,
  HolidayConfigDto,
  HomeStudyPlanDto,
  IssuedStudentCredentialDto,
  LeaderboardEntryDto,
  LoginResponseData,
  MasterTimetableCommitResponse,
  MasterTimetablePreviewResponse,
  NotificationDto,
  PaginatedResponse,
  PersonalizedStudyTaskDto,
  ProctoringEventDto,
  ProctoringSessionDto,
  ScheduleChangeHistoryDto,
  StudentCreatedResponseDto,
  StudentDto,
  StudentElectiveRegistrationDto,
  StudentLoginActivitySessionDto,
  StudentRoadmapMetaDto,
  StudentStreakDto,
  StudyPlanCommitResponse,
  StudyPlanPreviewResponse,
  SubmissionDto,
  TimetableEntryDto,
  TopicMetricDto,
} from '@nec-elite/shared-types';
import type {
  ProgrammingLanguage,
  QuestionDifficulty,
  StudyTaskStatus,
} from '@nec-elite/constants';

export class ApiClientError extends Error {
  public readonly status: number;
  public readonly code: string;
  public readonly details?: Array<{ field?: string; message: string }>;

  constructor(
    status: number,
    code: string,
    message: string,
    details?: Array<{ field?: string; message: string }>,
  ) {
    super(message);
    this.name = 'ApiClientError';
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

export interface TokenStore {
  getAccessToken: () => Promise<string | null> | string | null;
  getRefreshToken?: () => Promise<string | null> | string | null;
  setTokens: (tokens: AuthTokens) => Promise<void> | void;
  clearTokens: () => Promise<void> | void;
}

export interface ApiClientConfig {
  baseUrl: string;
  tokenStore: TokenStore;
  useCookieRefresh?: boolean;
  onUnauthorized?: () => void;
}

export interface PaginationParams {
  page?: number;
  limit?: number;
  search?: string;
  sortBy?: string;
  sortOrder?: 'ASC' | 'DESC';
  departmentId?: number;
  batchId?: number;
  status?: string;
  fromDate?: string;
  toDate?: string;
  cursor?: string;
}

function toQueryString(params?: Record<string, unknown>): string {
  if (!params) return '';
  const search = new URLSearchParams();
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null && value !== '') {
      search.append(key, String(value));
    }
  }
  const str = search.toString();
  return str ? `?${str}` : '';
}

export class NecEliteApiClient {
  private readonly baseUrl: string;
  private readonly tokenStore: TokenStore;
  private readonly useCookieRefresh: boolean;
  private readonly onUnauthorized?: () => void;
  private refreshPromise: Promise<string | null> | null = null;

  constructor(config: ApiClientConfig) {
    this.baseUrl = config.baseUrl.replace(/\/+$/, '');
    this.tokenStore = config.tokenStore;
    this.useCookieRefresh = Boolean(config.useCookieRefresh);
    this.onUnauthorized = config.onUnauthorized;
  }

  private async refreshAccessToken(): Promise<string | null> {
    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    this.refreshPromise = (async () => {
      try {
        const refreshToken = this.tokenStore.getRefreshToken
          ? await this.tokenStore.getRefreshToken()
          : null;

        if (!this.useCookieRefresh && !refreshToken) {
          return null;
        }

        const res = await fetch(`${this.baseUrl}/api/v1/auth/refresh`, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          credentials: this.useCookieRefresh ? 'include' : 'omit',
          body: JSON.stringify(refreshToken ? { refreshToken } : {}),
        });

        if (!res.ok) {
          await this.tokenStore.clearTokens();
          this.onUnauthorized?.();
          return null;
        }

        const json = (await res.json()) as ApiSuccessResponse<AuthTokens>;
        await this.tokenStore.setTokens(json.data);
        return json.data.accessToken;
      } catch {
        return null;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  private async request<T>(
    path: string,
    init: RequestInit = {},
    retryOnAuth = true,
  ): Promise<T> {
    const token = await this.tokenStore.getAccessToken();
    const headers = new Headers(init.headers);

    if (token) {
      headers.set('Authorization', `Bearer ${token}`);
    }
    if (!(init.body instanceof FormData) && !headers.has('Content-Type')) {
      headers.set('Content-Type', 'application/json');
    }

    const res = await fetch(`${this.baseUrl}${path}`, {
      ...init,
      headers,
      credentials: this.useCookieRefresh ? 'include' : 'omit',
    });

    if (res.status === 401 && retryOnAuth && !path.includes('/auth/login')) {
      const nextToken = await this.refreshAccessToken();
      if (nextToken) {
        return this.request<T>(path, init, false);
      }
    }

    const payload = (await res.json()) as T | ApiErrorResponse;
    if (!res.ok) {
      const errPayload = payload as ApiErrorResponse;
      throw new ApiClientError(
        res.status,
        errPayload?.error?.code ?? 'API_ERROR',
        errPayload?.error?.message ?? `Request failed with status ${res.status}`,
        errPayload?.error?.details,
      );
    }

    return payload as T;
  }

  // Auth
  login(email: string, password: string) {
    return this.request<ApiSuccessResponse<LoginResponseData>>('/api/v1/auth/login', {
      method: 'POST',
      body: JSON.stringify({ email, password }),
    });
  }

  me() {
    return this.request<ApiSuccessResponse<AuthUser>>('/api/v1/auth/me');
  }

  updateMyProfile(body: {
    fullName?: string;
    phone?: string | null;
    avatarData?: string | null;
  }) {
    return this.request<ApiSuccessResponse<AuthUser>>('/api/v1/auth/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  removeMyAvatar() {
    return this.request<ApiSuccessResponse<AuthUser>>('/api/v1/auth/profile/avatar', {
      method: 'DELETE',
    });
  }

  changePassword(currentPassword: string, newPassword: string) {
    return this.request<ApiSuccessResponse<{ changed: boolean }>>('/api/v1/auth/change-password', {
      method: 'POST',
      body: JSON.stringify({ currentPassword, newPassword }),
    });
  }

  forgotPassword(email: string) {
    return this.request<ApiSuccessResponse<ForgotPasswordResponseDto>>(
      '/api/v1/auth/forgot-password',
      {
        method: 'POST',
        body: JSON.stringify({ email }),
      },
    );
  }

  verifyResetCode(email: string, code: string) {
    return this.request<ApiSuccessResponse<{ valid: boolean }>>(
      '/api/v1/auth/verify-reset-code',
      {
        method: 'POST',
        body: JSON.stringify({ email, code }),
      },
    );
  }

  resetPasswordWithCode(email: string, code: string, newPassword: string) {
    return this.request<ApiSuccessResponse<{ reset: boolean }>>(
      '/api/v1/auth/reset-password',
      {
        method: 'POST',
        body: JSON.stringify({ email, code, newPassword }),
      },
    );
  }

  async logout() {
    const refreshToken = this.tokenStore.getRefreshToken
      ? await this.tokenStore.getRefreshToken()
      : null;
    try {
      await this.request<ApiSuccessResponse<{ loggedOut: boolean }>>('/api/v1/auth/logout', {
        method: 'POST',
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      });
    } finally {
      await this.tokenStore.clearTokens();
    }
  }

  // Admin: Academic, Coordinators, Students
  getAdminDashboard(batchId?: number) {
    return this.request<ApiSuccessResponse<AdminDashboardSummaryDto>>(
      `/api/v1/admin/dashboard${toQueryString(batchId ? { batchId } : undefined)}`,
    );
  }

  getCoordinatorDashboard() {
    return this.request<ApiSuccessResponse<Record<string, number>>>('/api/v1/coordinator/dashboard');
  }

  getBatchReports(rolePrefix: 'admin' | 'coordinator', batchId?: number) {
    return this.request<
      ApiSuccessResponse<
        Array<{
          batchId: number;
          batchName: string;
          studentCount: number;
          totalSubmissions: number;
          averageScore: number | null;
        }>
      >
    >(`/api/v1/${rolePrefix}/reports${toQueryString(batchId ? { batchId } : undefined)}`);
  }

  listDepartments(params?: PaginationParams) {
    return this.request<PaginatedResponse<DepartmentDto>>(
      `/api/v1/admin/departments${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  createDepartment(body: { code: string; emailCode?: string | null; name: string }) {
    return this.request<ApiSuccessResponse<DepartmentDto>>('/api/v1/admin/departments', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  updateDepartment(id: number, body: { code?: string; emailCode?: string | null; name?: string }) {
    return this.request<ApiSuccessResponse<DepartmentDto>>(`/api/v1/admin/departments/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  listBatches(rolePrefix: 'admin' | 'coordinator', params?: PaginationParams) {
    return this.request<PaginatedResponse<BatchDto>>(
      `/api/v1/${rolePrefix}/batches${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  createBatch(body: {
    departmentId?: number;
    departmentIds?: number[];
    name: string;
    academicYear: string;
    startDate: string;
    endDate?: string | null;
    timezone?: string;
    dailyNotificationTime?: string;
    includeSaturdays?: boolean;
    status?: string;
  }) {
    return this.request<ApiSuccessResponse<BatchDto>>('/api/v1/admin/batches', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  previewBatchEditImpact(id: number, body: Record<string, unknown>) {
    return this.request<ApiSuccessResponse<BatchEditImpactDto>>(
      `/api/v1/admin/batches/${id}/edit-impact-preview`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  updateBatch(id: number, body: Record<string, unknown>) {
    return this.request<ApiSuccessResponse<BatchDto>>(`/api/v1/admin/batches/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  previewBatchDeleteImpact(id: number) {
    return this.request<ApiSuccessResponse<BatchDeleteImpactDto>>(
      `/api/v1/admin/batches/${id}/delete-impact`,
    );
  }

  deleteBatch(id: number, confirmBatchName: string) {
    return this.request<ApiSuccessResponse<{ deleted: boolean; batchId: number }>>(
      `/api/v1/admin/batches/${id}`,
      {
        method: 'DELETE',
        body: JSON.stringify({ confirmBatchName }),
      },
    );
  }

  listStudentElectives(rolePrefix: 'admin' | 'coordinator', studentId: number) {
    return this.request<ApiSuccessResponse<StudentElectiveRegistrationDto[]>>(
      `/api/v1/${rolePrefix}/students/${studentId}/electives`,
    );
  }

  assignStudentElectives(
    rolePrefix: 'admin' | 'coordinator',
    studentId: number,
    courseCodes: string[],
  ) {
    return this.request<ApiSuccessResponse<StudentElectiveRegistrationDto[]>>(
      `/api/v1/${rolePrefix}/students/${studentId}/electives`,
      {
        method: 'PUT',
        body: JSON.stringify({ courseCodes }),
      },
    );
  }

  bulkAssignElectives(
    rolePrefix: 'admin' | 'coordinator',
    body: { batchId: number; studentIds: number[]; courseCodes: string[] },
  ) {
    return this.request<ApiSuccessResponse<{ updatedCount: number }>>(
      `/api/v1/${rolePrefix}/students/electives/bulk`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  getNotificationSettings(batchId?: number) {
    return this.request<ApiSuccessResponse<DailyNotificationSettingsDto>>(
      `/api/v1/admin/settings/notifications${toQueryString({ batchId })}`,
    );
  }

  updateNotificationSettings(body: {
    dailyNotificationTime: string;
    timezone?: string;
    batchId?: number;
  }) {
    return this.request<ApiSuccessResponse<DailyNotificationSettingsDto>>(
      '/api/v1/admin/settings/notifications',
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    );
  }

  setGlobalFutureTasksVisibility(allowFutureTasks: boolean) {
    return this.request<ApiSuccessResponse<{ updatedBatches: number; allowFutureTasks: boolean }>>(
      '/api/v1/admin/settings/future-tasks',
      {
        method: 'PATCH',
        body: JSON.stringify({ allowFutureTasks }),
      },
    );
  }

  listCoordinators(params?: PaginationParams) {
    return this.request<PaginatedResponse<CoordinatorDto>>(
      `/api/v1/admin/coordinators${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  createCoordinator(body: {
    email: string;
    fullName: string;
    password: string;
    batchIds?: number[];
  }) {
    return this.request<ApiSuccessResponse<CoordinatorDto>>('/api/v1/admin/coordinators', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  updateCoordinator(
    id: number,
    body: { fullName?: string; status?: 'ACTIVE' | 'INACTIVE'; batchIds?: number[] },
  ) {
    return this.request<ApiSuccessResponse<{ updated: boolean }>>(`/api/v1/admin/coordinators/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  updateCoordinatorStatus(id: number, status: 'ACTIVE' | 'INACTIVE', reason?: string) {
    return this.request<ApiSuccessResponse<{ id: number; status: 'ACTIVE' | 'INACTIVE' }>>(
      `/api/v1/admin/coordinators/${id}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
      },
    );
  }

  updateStudentStatus(studentId: number, status: 'ACTIVE' | 'INACTIVE', reason?: string) {
    return this.request<ApiSuccessResponse<StudentDto>>(
      `/api/v1/admin/students/${studentId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status, reason }),
      },
    );
  }

  listStudents(rolePrefix: 'admin' | 'coordinator', params?: PaginationParams) {
    return this.request<PaginatedResponse<StudentDto>>(
      `/api/v1/${rolePrefix}/students${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  createStudent(rolePrefix: 'admin' | 'coordinator', body: Record<string, unknown>) {
    return this.request<ApiSuccessResponse<StudentCreatedResponseDto>>(
      `/api/v1/${rolePrefix}/students`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  resetStudentPassword(studentId: number, password?: string) {
    return this.request<ApiSuccessResponse<IssuedStudentCredentialDto>>(
      `/api/v1/admin/students/${studentId}/reset-password`,
      {
        method: 'POST',
        body: JSON.stringify(password ? { password } : {}),
      },
    );
  }

  approvePendingStudents(
    rolePrefix: 'admin' | 'coordinator',
    body: { batchId?: number; studentIds?: number[] },
  ) {
    return this.request<ApiSuccessResponse<{ activatedCount: number }>>(
      `/api/v1/${rolePrefix}/students/approve-pending`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  updateStudent(rolePrefix: 'admin' | 'coordinator', id: number, body: Record<string, unknown>) {
    return this.request<ApiSuccessResponse<StudentDto>>(`/api/v1/${rolePrefix}/students/${id}`, {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  deactivateStudent(id: number) {
    return this.request<ApiSuccessResponse<{ deleted: boolean }>>(`/api/v1/admin/students/${id}`, {
      method: 'DELETE',
    });
  }

  getStudentProfile() {
    return this.request<ApiSuccessResponse<Record<string, unknown>>>('/api/v1/student/profile');
  }

  updateStudentProfile(body: { fullName?: string; phone?: string | null }) {
    return this.request<ApiSuccessResponse<{ updated: boolean }>>('/api/v1/student/profile', {
      method: 'PATCH',
      body: JSON.stringify(body),
    });
  }

  // Excel Imports
  stageStudentExcel(formData: FormData) {
    return this.request<ApiSuccessResponse<ExcelStageResponse>>('/api/v1/imports/students/stage', {
      method: 'POST',
      body: formData,
    });
  }

  previewStudentExcel(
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
        password?: string;
      };
    },
    params?: PaginationParams,
  ) {
    return this.request<ApiSuccessResponse<ExcelPreviewResponse>>(
      `/api/v1/imports/students/${importBatchId}/preview${toQueryString(params as Record<string, unknown>)}`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  commitStudentExcel(importBatchId: number) {
    return this.request<ApiSuccessResponse<ExcelCommitResponse>>(
      `/api/v1/imports/students/${importBatchId}/commit`,
      { method: 'POST' },
    );
  }

  // Personalized Study Plan Excel Allocation
  stageStudyPlanExcel(formData: FormData) {
    return this.request<ApiSuccessResponse<ExcelStageResponse>>('/api/v1/imports/study-plan/stage', {
      method: 'POST',
      body: formData,
    });
  }

  previewStudyPlanExcel(
    importBatchId: number,
    body: {
      sheetName: string;
      columnMapping: {
        rollNumber?: string;
        email?: string;
        batchName?: string;
        departmentCode?: string;
        academicDay: string;
        scheduledDate?: string;
        subjectName: string;
        topicName: string;
        taskTitle?: string;
        taskDescription?: string;
        durationMinutes?: string;
      };
    },
    params?: PaginationParams,
  ) {
    return this.request<ApiSuccessResponse<StudyPlanPreviewResponse>>(
      `/api/v1/imports/study-plan/${importBatchId}/preview${toQueryString(params as Record<string, unknown>)}`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  commitStudyPlanExcel(importBatchId: number) {
    return this.request<ApiSuccessResponse<StudyPlanCommitResponse>>(
      `/api/v1/imports/study-plan/${importBatchId}/commit`,
      { method: 'POST' },
    );
  }

  // Department-Wise Master Timetable Workbook (reference-timetable.xlsx)
  analyzeMasterTimetable(formData: FormData) {
    return this.request<ApiSuccessResponse<MasterTimetablePreviewResponse>>(
      '/api/v1/imports/master-timetable/analyze',
      {
        method: 'POST',
        body: formData,
      },
    );
  }

  uploadAndGenerateMasterTimetable(formData: FormData) {
    return this.request<
      ApiSuccessResponse<MasterTimetableCommitResponse & { preview: MasterTimetablePreviewResponse }>
    >('/api/v1/imports/master-timetable/upload-and-generate', {
      method: 'POST',
      body: formData,
    });
  }

  commitMasterTimetable(importId: number) {
    return this.request<ApiSuccessResponse<MasterTimetableCommitResponse>>(
      `/api/v1/imports/master-timetable/${importId}/commit`,
      { method: 'POST' },
    );
  }

  // Schedule Management Dashboard (Admin & Coordinator)
  getBatchScheduleOverview(
    rolePrefix: 'admin' | 'coordinator',
    batchId: number,
    params?: { departmentId?: number; academicDay?: number },
  ) {
    return this.request<ApiSuccessResponse<Record<string, unknown>>>(
      `/api/v1/${rolePrefix}/schedule/${batchId}${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  editCollegeScheduleItem(
    rolePrefix: 'admin' | 'coordinator',
    itemId: number,
    body: Record<string, unknown>,
  ) {
    return this.request<ApiSuccessResponse<{ updated: boolean }>>(
      `/api/v1/${rolePrefix}/schedule/college-items/${itemId}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    );
  }

  addCollegeScheduleItem(
    rolePrefix: 'admin' | 'coordinator',
    batchId: number,
    body: Record<string, unknown>,
  ) {
    return this.request<ApiSuccessResponse<{ id: number }>>(
      `/api/v1/${rolePrefix}/schedule/${batchId}/college-items`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  }

  deleteCollegeScheduleItem(
    rolePrefix: 'admin' | 'coordinator',
    itemId: number,
    reason: string,
  ) {
    return this.request<ApiSuccessResponse<{ deleted: boolean }>>(
      `/api/v1/${rolePrefix}/schedule/college-items/${itemId}`,
      { method: 'DELETE', body: JSON.stringify({ reason }) },
    );
  }

  moveCollegeScheduleItem(
    rolePrefix: 'admin' | 'coordinator',
    itemId: number,
    targetDayNumber: number,
    reason: string,
  ) {
    return this.request<ApiSuccessResponse<{ moved: boolean }>>(
      `/api/v1/${rolePrefix}/schedule/college-items/${itemId}/move`,
      { method: 'POST', body: JSON.stringify({ targetDayNumber, reason }) },
    );
  }

  swapScheduleDays(
    rolePrefix: 'admin' | 'coordinator',
    batchId: number,
    body: { departmentId: number; dayA: number; dayB: number; reason: string },
  ) {
    return this.request<ApiSuccessResponse<{ swapped: boolean }>>(
      `/api/v1/${rolePrefix}/schedule/${batchId}/swap-days`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  }

  editHomeStudyTask(
    rolePrefix: 'admin' | 'coordinator',
    taskId: number,
    body: Record<string, unknown>,
  ) {
    return this.request<ApiSuccessResponse<{ updated: boolean }>>(
      `/api/v1/${rolePrefix}/schedule/home-tasks/${taskId}`,
      { method: 'PATCH', body: JSON.stringify(body) },
    );
  }

  rescheduleAssessment(
    rolePrefix: 'admin' | 'coordinator',
    assessmentId: number,
    body: {
      academicDayNumber: number;
      durationMinutes?: number;
      proctoringMode?: string | null;
      reason: string;
    },
  ) {
    return this.request<ApiSuccessResponse<{ rescheduled: boolean }>>(
      `/api/v1/${rolePrefix}/schedule/assessments/${assessmentId}/reschedule`,
      { method: 'PATCH', body: JSON.stringify(body) },
    );
  }

  approveAndPublishBatchSchedule(
    rolePrefix: 'admin' | 'coordinator',
    batchId: number,
    body: { reason?: string; approveContestsToo?: boolean; activatePendingStudentsToo?: boolean },
  ) {
    return this.request<
      ApiSuccessResponse<{
        published: boolean;
        publishedContestsCount: number;
        activatedStudentsCount: number;
        flaggedAssessmentsCount: number;
      }>
    >(`/api/v1/${rolePrefix}/schedule/${batchId}/approve-publish`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  // Timetable & Calendar
  listHolidays(rolePrefix: 'admin' | 'coordinator', batchId: number) {
    return this.request<ApiSuccessResponse<HolidayConfigDto[]>>(
      `/api/v1/${rolePrefix}/calendar/holidays?batchId=${batchId}`,
    );
  }

  upsertHoliday(rolePrefix: 'admin' | 'coordinator', batchId: number, body: Record<string, unknown>) {
    return this.request<ApiSuccessResponse<HolidayConfigDto>>(
      `/api/v1/${rolePrefix}/calendar/holidays?batchId=${batchId}`,
      {
        method: 'PUT',
        body: JSON.stringify(body),
      },
    );
  }

  listTimetable(rolePrefix: 'admin' | 'coordinator', batchId: number) {
    return this.request<ApiSuccessResponse<TimetableEntryDto[]>>(
      `/api/v1/${rolePrefix}/timetable?batchId=${batchId}`,
    );
  }

  createTimetableEntry(rolePrefix: 'admin' | 'coordinator', body: Record<string, unknown>) {
    return this.request<ApiSuccessResponse<TimetableEntryDto>>(`/api/v1/${rolePrefix}/timetable`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  updateTimetableEntry(
    rolePrefix: 'admin' | 'coordinator',
    entryId: number,
    body: Record<string, unknown>,
  ) {
    return this.request<ApiSuccessResponse<TimetableEntryDto>>(
      `/api/v1/${rolePrefix}/timetable/${entryId}`,
      {
        method: 'PATCH',
        body: JSON.stringify(body),
      },
    );
  }

  createActivity(rolePrefix: 'admin' | 'coordinator', body: Record<string, unknown>) {
    return this.request<ApiSuccessResponse<Record<string, unknown>>>(
      `/api/v1/${rolePrefix}/activities`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  listScheduleHistory(rolePrefix: 'admin' | 'coordinator', params?: PaginationParams) {
    return this.request<PaginatedResponse<ScheduleChangeHistoryDto>>(
      `/api/v1/${rolePrefix}/schedule-history${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  // AI Questions & Contests (Admin)
  generateAiQuestions(body: { topicId: number; difficulty: QuestionDifficulty; count: number }) {
    return this.request<ApiSuccessResponse<AdminQuestionDto[]>>(
      '/api/v1/admin/questions/generate',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  listAdminQuestions(params?: PaginationParams) {
    return this.request<PaginatedResponse<AdminQuestionDto>>(
      `/api/v1/admin/questions${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  reviewQuestion(id: number, decision: 'APPROVED' | 'REJECTED', reviewNotes?: string) {
    return this.request<ApiSuccessResponse<AdminQuestionDto>>(
      `/api/v1/admin/questions/${id}/review`,
      {
        method: 'PATCH',
        body: JSON.stringify({ decision, reviewNotes }),
      },
    );
  }

  generateContest(body: {
    batchId: number;
    title: string;
    description: string;
    startTime: string;
    endTime: string;
  }) {
    return this.request<ApiSuccessResponse<ContestDto>>('/api/v1/admin/contests/generate', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  listAdminContests(params?: PaginationParams) {
    return this.request<PaginatedResponse<ContestDto>>(
      `/api/v1/admin/contests${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  approveContest(id: number, decision: 'APPROVED' | 'REJECTED', version: number, reason?: string) {
    return this.request<ApiSuccessResponse<ContestDto>>(
      `/api/v1/admin/contests/${id}/review`,
      {
        method: 'PATCH',
        body: JSON.stringify({ decision, version, reason }),
      },
    );
  }

  publishContest(id: number, version: number) {
    return this.request<ApiSuccessResponse<ContestDto>>(
      `/api/v1/admin/contests/${id}/publish`,
      {
        method: 'POST',
        body: JSON.stringify({ version }),
      },
    );
  }

  listAuditLogs(params?: PaginationParams) {
    return this.request<PaginatedResponse<AuditLogDto>>(
      `/api/v1/admin/audit-logs${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  // Student Experience
  getStudentDashboard() {
    return this.request<ApiSuccessResponse<Record<string, unknown>>>('/api/v1/student/dashboard');
  }

  getStudentRoadmap() {
    return this.request<ApiSuccessResponse<TimetableEntryDto[]>>('/api/v1/student/roadmap');
  }

  listStudentStudyPlan(params?: PaginationParams) {
    return this.request<
      PaginatedResponse<PersonalizedStudyTaskDto> & { meta?: StudentRoadmapMetaDto }
    >(
      `/api/v1/student/study-plan${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  updateStudyTaskStatus(taskId: number, status: StudyTaskStatus, version: number) {
    return this.request<
      ApiSuccessResponse<{ task: PersonalizedStudyTaskDto; streak?: StudentStreakDto }>
    >(`/api/v1/student/study-plan/${taskId}/status`, {
      method: 'PATCH',
      body: JSON.stringify({ status, version }),
    });
  }

  completeActivity(activityId: number) {
    return this.request<ApiSuccessResponse<{ completed: boolean; streak: StudentStreakDto }>>(
      `/api/v1/student/activities/${activityId}/complete`,
      { method: 'POST' },
    );
  }

  listStudentContests(params?: PaginationParams) {
    return this.request<PaginatedResponse<ContestDto>>(
      `/api/v1/student/contests${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  getStudentContestDetail(contestId: number) {
    return this.request<ApiSuccessResponse<ContestDetailForStudentDto>>(
      `/api/v1/student/contests/${contestId}`,
    );
  }

  submitCode(body: {
    contestId: number;
    questionId: number;
    language: ProgrammingLanguage;
    sourceCode: string;
  }) {
    return this.request<ApiSuccessResponse<SubmissionDto>>('/api/v1/student/submissions', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  listStudentSubmissions(params?: PaginationParams) {
    return this.request<PaginatedResponse<SubmissionDto>>(
      `/api/v1/student/submissions${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  getLeaderboard(contestId: number, params?: PaginationParams) {
    return this.request<
      PaginatedResponse<LeaderboardEntryDto> & {
        meta?: { leaderboardPublishAt: string | null; isPublished: boolean; message?: string };
      }
    >(
      `/api/v1/student/contests/${contestId}/leaderboard${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  submitContestMcqs(contestId: number, answers: Record<string, number>) {
    return this.request<
      ApiSuccessResponse<{ correctCount: number; totalQuestions: number; mcqScore: number; submittedAt: string }>
    >(`/api/v1/student/contests/${contestId}/mcqs/submit`, {
      method: 'POST',
      body: JSON.stringify({ answers }),
    });
  }

  getStudentCollegeSchedule(params?: { academicDay?: number; status?: string }) {
    return this.request<
      ApiSuccessResponse<{
        items: CollegeScheduleItemDto[];
        meta: { currentAcademicDay: number; allowFutureTasks: boolean; hiddenFutureDaysCount: number };
      }>
    >(`/api/v1/student/college-schedule${toQueryString(params as Record<string, unknown>)}`);
  }

  toggleCollegeScheduleStatus(itemId: number, status: 'PENDING' | 'COMPLETED') {
    return this.request<ApiSuccessResponse<{ scheduleItemId: number; status: 'PENDING' | 'COMPLETED' }>>(
      `/api/v1/student/college-schedule/${itemId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
    );
  }

  getStudentHomeStudyPlan(params?: { academicDay?: number }) {
    return this.request<
      ApiSuccessResponse<{
        plans: HomeStudyPlanDto[];
        meta: { currentAcademicDay: number; allowFutureTasks: boolean };
      }>
    >(`/api/v1/student/home-study-plan${toQueryString(params as Record<string, unknown>)}`);
  }

  toggleHomeStudyTaskStatus(taskId: number, status: 'PENDING' | 'COMPLETED') {
    return this.request<ApiSuccessResponse<{ homeTaskId: number; status: 'PENDING' | 'COMPLETED' }>>(
      `/api/v1/student/home-study-plan/tasks/${taskId}/status`,
      {
        method: 'PATCH',
        body: JSON.stringify({ status }),
      },
    );
  }

  listStudentAssessments(params?: { kind?: string }) {
    return this.request<ApiSuccessResponse<AssessmentSummaryDto[]>>(
      `/api/v1/student/assessments${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  getStudentAssessmentDetail(assessmentId: number) {
    return this.request<ApiSuccessResponse<AssessmentDetailDto>>(
      `/api/v1/student/assessments/${assessmentId}`,
    );
  }

  submitStudentAssessment(
    assessmentId: number,
    body: {
      mcqAnswers?: Record<string, number>;
      codingAnswers?: Array<{ questionId: number; language: ProgrammingLanguage; sourceCode: string }>;
    },
  ) {
    return this.request<ApiSuccessResponse<AssessmentDetailDto>>(
      `/api/v1/student/assessments/${assessmentId}/submit`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  // Coordinator Weekly Contest Review & Publish
  listCoordinatorContests(params?: PaginationParams) {
    return this.request<PaginatedResponse<ContestDto>>(
      `/api/v1/coordinator/contests${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  reviewCoordinatorContest(
    id: number,
    decision: 'APPROVED' | 'REJECTED',
    version: number,
    reason?: string,
  ) {
    return this.request<ApiSuccessResponse<ContestDto>>(
      `/api/v1/coordinator/contests/${id}/review`,
      {
        method: 'PATCH',
        body: JSON.stringify({ decision, version, reason }),
      },
    );
  }

  publishCoordinatorContest(id: number, version: number) {
    return this.request<ApiSuccessResponse<ContestDto>>(
      `/api/v1/coordinator/contests/${id}/publish`,
      {
        method: 'POST',
        body: JSON.stringify({ version }),
      },
    );
  }

  // Admin Contest Analysis & Targeted Feedback
  getAdminContestAnalysis(contestId: number) {
    return this.request<
      ApiSuccessResponse<{
        contest: ContestDto;
        summary: {
          participants: number;
          avgTotalScore: number;
          avgCodingScore: number;
          avgMcqScore: number;
          needsSupportCount: number;
        };
        departmentStats: Array<{
          departmentId: number;
          departmentCode: string;
          participants: number;
          avgTotalScore: number;
        }>;
        students: Array<{
          studentId: number;
          rollNumber: string;
          fullName: string;
          departmentCode: string;
          codingScore: number;
          mcqScore: number;
          totalScore: number;
          needsSupport: boolean;
        }>;
      }>
    >(`/api/v1/admin/contests/${contestId}/analysis`);
  }

  sendAdminFeedback(body: {
    targetScope: 'INDIVIDUAL' | 'BATCH' | 'DEPARTMENT';
    batchId?: number | null;
    departmentId?: number | null;
    studentId?: number | null;
    contestId?: number | null;
    title: string;
    message: string;
  }) {
    return this.request<ApiSuccessResponse<AdminFeedbackDto>>('/api/v1/admin/feedback', {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  listAdminFeedbackHistory(params?: PaginationParams) {
    return this.request<PaginatedResponse<AdminFeedbackDto>>(
      `/api/v1/admin/feedback${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  getAdminContestLeaderboard(params?: {
    contestId?: number;
    batchId?: number;
    departmentId?: number;
    weekNumber?: number;
  }) {
    return this.request<
      ApiSuccessResponse<{
        entries: AdminContestLeaderboardEntryDto[];
        contests: ContestDto[];
      }>
    >(`/api/v1/admin/contests/leaderboard${toQueryString(params as Record<string, unknown>)}`);
  }

  resetStudentAssessmentAttempt(assessmentId: number, studentId: number, reason: string) {
    return this.request<ApiSuccessResponse<{ reset: boolean }>>(
      `/api/v1/admin/assessments/${assessmentId}/students/${studentId}/reset-attempt`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
    );
  }

  resetStudentContestLock(contestId: number, studentId: number, reason: string) {
    return this.request<ApiSuccessResponse<{ reset: boolean }>>(
      `/api/v1/admin/contests/${contestId}/students/${studentId}/reset-lock`,
      {
        method: 'POST',
        body: JSON.stringify({ reason }),
      },
    );
  }

  listAdminNotificationHistory(params?: PaginationParams) {
    return this.request<PaginatedResponse<AdminNotificationLogDto>>(
      `/api/v1/admin/notifications/history${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  getStudentAnalytics() {
    return this.request<
      ApiSuccessResponse<{
        topics: TopicMetricDto[];
        weakTopics: TopicMetricDto[];
        strongTopics: TopicMetricDto[];
        badges: BadgeDto[];
        streak: StudentStreakDto;
        overview: {
          averageAssessmentPercent: number | null;
          totalAssessmentsCompleted: number;
          totalCodingSubmissions: number;
          acceptedCodingSubmissions: number;
          completedRoadmapTasks: number;
          studyMinutes48hOrTotal: number;
        };
      }>
    >('/api/v1/student/analytics/topics');
  }

  getAiPracticeRecommendations() {
    return this.request<ApiSuccessResponse<AiPracticeRecommendationsDto>>('/api/v1/student/practice/ai');
  }

  // Notifications
  listNotifications(params?: PaginationParams) {
    return this.request<PaginatedResponse<NotificationDto>>(
      `/api/v1/notifications${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  markNotificationRead(id: number) {
    return this.request<ApiSuccessResponse<{ id: number; isRead: boolean }>>(
      `/api/v1/notifications/${id}/read`,
      { method: 'PATCH' },
    );
  }

  sendBatchNotification(
    rolePrefix: 'admin' | 'coordinator',
    body: { batchId: number; title: string; message: string; category?: string },
  ) {
    return this.request<ApiSuccessResponse<{ recipientCount: number }>>(
      `/api/v1/${rolePrefix}/notifications`,
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  // Student Session Activity (48h retention + Excel Export)
  recordStudentHeartbeat(body: {
    pagePath: string;
    eventType?: string;
    details?: string | null;
    isClosing?: boolean;
  }) {
    return this.request<ApiSuccessResponse<{ sessionId: number; activeSeconds: number }>>(
      '/api/v1/student/activity/heartbeat',
      {
        method: 'POST',
        body: JSON.stringify(body),
      },
    );
  }

  listAdminLoginActivity(params?: {
    batchId?: number;
    departmentId?: number;
    search?: string;
    date?: string;
  }) {
    return this.request<
      ApiSuccessResponse<{
        sessions: StudentLoginActivitySessionDto[];
        retentionHours: number;
      }>
    >(`/api/v1/admin/login-activity${toQueryString(params as Record<string, unknown>)}`);
  }

  async downloadLoginActivityExcel(params?: {
    batchId?: number;
    departmentId?: number;
    search?: string;
    date?: string;
  }): Promise<Blob> {
    const token = await this.tokenStore.getAccessToken();
    const res = await fetch(
      `${this.baseUrl}/api/v1/admin/login-activity/export${toQueryString(params as Record<string, unknown>)}`,
      {
        headers: token ? { Authorization: `Bearer ${token}` } : {},
        credentials: 'include',
      },
    );
    if (!res.ok) {
      throw new Error(`Export failed with HTTP ${res.status}`);
    }
    return res.blob();
  }

  // Exam & Contest Proctoring / Invigilation
  startProctoringSession(body: {
    assessmentId?: number | null;
    contestId?: number | null;
    consentAccepted: boolean;
    cameraStatus: 'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'DISCONNECTED' | 'FAILED';
  }) {
    return this.request<ApiSuccessResponse<{ sessionId: number; flaggedForReview: boolean }>>(
      '/api/v1/student/proctoring/session/start',
      { method: 'POST', body: JSON.stringify(body) },
    );
  }

  recordProctoringEvent(
    sessionId: number,
    body: {
      eventType: ProctoringEventDto['eventType'];
      cameraStatus?: 'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'DISCONNECTED' | 'FAILED';
      details?: string | null;
    },
  ) {
    return this.request<
      ApiSuccessResponse<{
        violationCount: number;
        tabSwitchCount: number;
        copyPasteCount: number;
        fullscreenExitCount: number;
        flaggedForReview: boolean;
        isTerminated: boolean;
        terminatedReason: string | null;
        warningMessage: string | null;
      }>
    >(`/api/v1/student/proctoring/session/${sessionId}/event`, {
      method: 'POST',
      body: JSON.stringify(body),
    });
  }

  uploadProctoringSnapshot(
    sessionId: number,
    body: {
      cameraStatus: 'NOT_STARTED' | 'ACTIVE' | 'DENIED' | 'DISCONNECTED' | 'FAILED';
      snapshotBase64?: string | null;
    },
  ) {
    return this.request<ApiSuccessResponse<{ updated: boolean }>>(
      `/api/v1/student/proctoring/session/${sessionId}/snapshot`,
      { method: 'POST', body: JSON.stringify(body) },
    );
  }

  endProctoringSession(sessionId: number) {
    return this.request<ApiSuccessResponse<{ ended: boolean }>>(
      `/api/v1/student/proctoring/session/${sessionId}/end`,
      { method: 'POST' },
    );
  }

  listInvigilationSessions(
    rolePrefix: 'admin' | 'coordinator',
    params?: { batchId?: number; activeOnly?: boolean },
  ) {
    return this.request<ApiSuccessResponse<ProctoringSessionDto[]>>(
      `/api/v1/${rolePrefix}/invigilation/sessions${toQueryString(params as Record<string, unknown>)}`,
    );
  }

  getInvigilationSessionEvents(
    rolePrefix: 'admin' | 'coordinator',
    sessionId: number,
  ) {
    return this.request<ApiSuccessResponse<ProctoringEventDto[]>>(
      `/api/v1/${rolePrefix}/invigilation/sessions/${sessionId}/events`,
    );
  }

  runDailyNotificationsJob(targetDate?: string) {
    return this.request<ApiSuccessResponse<{ sentNotifications: number; recipientsCount: number }>>(
      '/api/v1/admin/notifications/run-daily-job',
      {
        method: 'POST',
        body: JSON.stringify(targetDate ? { targetDate } : {}),
      },
    );
  }

  getMyElectives() {
    return this.request<ApiSuccessResponse<{ availableCodes: Array<{ code: string; name: string; daysLabel: string }>; registrations: StudentElectiveRegistrationDto[] }>>(
      '/api/v1/student/electives',
    );
  }

  updateMyElectives(courseCodes: string[]) {
    return this.request<ApiSuccessResponse<StudentElectiveRegistrationDto[]>>(
      '/api/v1/student/electives',
      {
        method: 'PUT',
        body: JSON.stringify({ courseCodes }),
      },
    );
  }

  recordAssessmentQuestionOpen(
    assessmentId: number,
    questionKind: 'MCQ' | 'CODING',
    questionId: number,
  ) {
    return this.request<ApiSuccessResponse<{ recorded: boolean }>>(
      `/api/v1/student/assessments/${assessmentId}/open-question`,
      {
        method: 'POST',
        body: JSON.stringify({ questionKind, questionId }),
      },
    );
  }

  getDailyAptitudeQuiz(academicDay: number) {
    return this.request<ApiSuccessResponse<DailyAptitudeQuizDto>>(
      `/api/v1/student/aptitude/day/${academicDay}`,
    );
  }

  submitDailyAptitudeQuiz(academicDay: number, answers: Record<string, number>) {
    return this.request<ApiSuccessResponse<DailyAptitudeQuizDto>>(
      `/api/v1/student/aptitude/day/${academicDay}/submit`,
      {
        method: 'POST',
        body: JSON.stringify({ answers }),
      },
    );
  }
}
