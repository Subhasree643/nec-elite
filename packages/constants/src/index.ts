export const ROLES = {
  ADMIN: 'ADMIN',
  COORDINATOR: 'COORDINATOR',
  STUDENT: 'STUDENT',
} as const;

export type UserRole = (typeof ROLES)[keyof typeof ROLES];

export const USER_STATUS = {
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  ACTIVE: 'ACTIVE',
  INACTIVE: 'INACTIVE',
  LOCKED: 'LOCKED',
} as const;

export type UserStatus = (typeof USER_STATUS)[keyof typeof USER_STATUS];

export const BATCH_STATUS = {
  PLANNED: 'PLANNED',
  ACTIVE: 'ACTIVE',
  COMPLETED: 'COMPLETED',
  ARCHIVED: 'ARCHIVED',
} as const;

export type BatchStatus = (typeof BATCH_STATUS)[keyof typeof BATCH_STATUS];

export const QUESTION_DIFFICULTY = {
  MEDIUM: 'MEDIUM',
  HARD: 'HARD',
} as const;

export type QuestionDifficulty =
  (typeof QUESTION_DIFFICULTY)[keyof typeof QUESTION_DIFFICULTY];

export const QUESTION_REVIEW_STATUS = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;

export type QuestionReviewStatus =
  (typeof QUESTION_REVIEW_STATUS)[keyof typeof QUESTION_REVIEW_STATUS];

export const CONTEST_STATUS = {
  DRAFT: 'DRAFT',
  PENDING_APPROVAL: 'PENDING_APPROVAL',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
  PUBLISHED: 'PUBLISHED',
  COMPLETED: 'COMPLETED',
} as const;

export type ContestStatus = (typeof CONTEST_STATUS)[keyof typeof CONTEST_STATUS];

export const CONTEST_COMPOSITION = {
  REQUIRED_MEDIUM_COUNT: 2,
  REQUIRED_HARD_COUNT: 2,
  TOTAL_QUESTIONS: 4,
} as const;

export const WEEKLY_AUTO_CONTEST_COMPOSITION = {
  REQUIRED_EASY_COUNT: 2,
  REQUIRED_MEDIUM_COUNT: 2,
  REQUIRED_HARD_COUNT: 2,
  TOTAL_CODING_QUESTIONS: 6,
  TOTAL_MCQ_QUESTIONS: 15,
} as const;

export const COLLEGE_TIMING = {
  START_TIME: '09:15',
  END_TIME: '17:15',
  LUNCH_START: '12:50',
  LUNCH_END: '13:50',
} as const;

export const HOME_STUDY_TARGET = {
  MIN_MINUTES: 300,
  MAX_MINUTES: 360,
} as const;

export const PROGRAMMING_LANGUAGES = {
  JAVA: 'JAVA',
  PYTHON: 'PYTHON',
  CPP: 'CPP',
} as const;

export type ProgrammingLanguage =
  (typeof PROGRAMMING_LANGUAGES)[keyof typeof PROGRAMMING_LANGUAGES];

/** Standard Judge0 CE v1.13 language IDs */
export const JUDGE0_LANGUAGE_IDS: Record<ProgrammingLanguage, number> = {
  JAVA: 62, // OpenJDK 13.0.1
  PYTHON: 71, // Python 3.8.1
  CPP: 54, // C++ (GCC 9.2.0)
};

export const LANGUAGE_STARTER_CODE: Record<ProgrammingLanguage, string> = {
  JAVA: `import java.util.*;

public class Main {
    public static void main(String[] args) {
        Scanner sc = new Scanner(System.in);
        // Write your solution here
    }
}
`,
  PYTHON: `import sys

def solve():
    data = sys.stdin.read().strip().split()
    # Write your solution here

if __name__ == "__main__":
    solve()
`,
  CPP: `#include <bits/stdc++.h>
using namespace std;

int main() {
    ios::sync_with_stdio(false);
    cin.tie(nullptr);
    // Write your solution here
    return 0;
}
`,
};

export const SUBMISSION_VERDICT = {
  PENDING: 'PENDING',
  ACCEPTED: 'ACCEPTED',
  WRONG_ANSWER: 'WRONG_ANSWER',
  COMPILATION_ERROR: 'COMPILATION_ERROR',
  RUNTIME_ERROR: 'RUNTIME_ERROR',
  TIME_LIMIT_EXCEEDED: 'TIME_LIMIT_EXCEEDED',
  MEMORY_LIMIT_EXCEEDED: 'MEMORY_LIMIT_EXCEEDED',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;

export type SubmissionVerdict =
  (typeof SUBMISSION_VERDICT)[keyof typeof SUBMISSION_VERDICT];

export const ACTIVITY_TYPES = {
  CONCEPT: 'CONCEPT',
  CODING_PRACTICE: 'CODING_PRACTICE',
  ASSESSMENT: 'ASSESSMENT',
  WORKSHOP: 'WORKSHOP',
} as const;

export type ActivityType = (typeof ACTIVITY_TYPES)[keyof typeof ACTIVITY_TYPES];

export const EXCEL_IMPORT_STATUS = {
  STAGED: 'STAGED',
  VALIDATED: 'VALIDATED',
  COMMITTED: 'COMMITTED',
  FAILED: 'FAILED',
} as const;

export type ExcelImportStatus =
  (typeof EXCEL_IMPORT_STATUS)[keyof typeof EXCEL_IMPORT_STATUS];

export const EXCEL_ROW_STATUS = {
  VALID: 'VALID',
  DUPLICATE_IN_FILE: 'DUPLICATE_IN_FILE',
  ALREADY_EXISTS: 'ALREADY_EXISTS',
  INVALID: 'INVALID',
} as const;

export type ExcelRowStatus =
  (typeof EXCEL_ROW_STATUS)[keyof typeof EXCEL_ROW_STATUS];

export const STUDY_TASK_STATUS = {
  PENDING: 'PENDING',
  COMPLETED: 'COMPLETED',
} as const;

export type StudyTaskStatus =
  (typeof STUDY_TASK_STATUS)[keyof typeof STUDY_TASK_STATUS];

export const STUDY_PLAN_MATCH_SCOPE = {
  STUDENT_ROLL: 'STUDENT_ROLL',
  STUDENT_EMAIL: 'STUDENT_EMAIL',
  BATCH: 'BATCH',
  DEPARTMENT: 'DEPARTMENT',
  UNMATCHED: 'UNMATCHED',
  INVALID: 'INVALID',
} as const;

export type StudyPlanMatchScope =
  (typeof STUDY_PLAN_MATCH_SCOPE)[keyof typeof STUDY_PLAN_MATCH_SCOPE];

export const PAGINATION = {
  DEFAULT_PAGE: 1,
  DEFAULT_LIMIT: 20,
  MAX_LIMIT: 100,
} as const;

export const DEFAULT_STUDENT_PASSWORD = 'nec@123';

export const ERROR_CODES = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  CONFLICT_VERSION: 'CONFLICT_VERSION',
  DUPLICATE_RECORD: 'DUPLICATE_RECORD',
  RATE_LIMITED: 'RATE_LIMITED',
  EXECUTION_SERVICE_ERROR: 'EXECUTION_SERVICE_ERROR',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
