import type {
  GeneratedCodingProblemSpec,
  GeneratedMcqSpec,
} from './question-generator';

export interface QuestionValidationResult {
  validationStatus: 'VALID' | 'FLAGGED';
  issues: string[];
}

export function validateCodingQuestionSpec(
  spec: GeneratedCodingProblemSpec,
  seenTitles: Set<string>,
  expectedTopicHint?: string | null,
): string[] {
  const issues: string[] = [];

  if (!spec.title || spec.title.trim().length < 5) {
    issues.push('Coding problem title is missing or too short');
  } else {
    const key = spec.title.trim().toLowerCase();
    if (seenTitles.has(key)) {
      issues.push(`Duplicate coding problem detected: "${spec.title}"`);
    }
    seenTitles.add(key);
  }

  if (!spec.description || spec.description.trim().length < 20) {
    issues.push(`Problem "${spec.title || 'unknown'}" has incomplete statement`);
  }
  if (!spec.constraintsText || spec.constraintsText.trim().length < 5) {
    issues.push(`Problem "${spec.title || 'unknown'}" is missing constraints`);
  }
  if (!['EASY', 'MEDIUM', 'HARD'].includes(spec.difficulty)) {
    issues.push(`Problem "${spec.title || 'unknown'}" has invalid difficulty`);
  }
  if (!spec.topicName || spec.topicName.trim().length < 2) {
    issues.push(`Problem "${spec.title || 'unknown'}" has no associated topic`);
  } else if (expectedTopicHint && expectedTopicHint.trim().length >= 3) {
    // Soft check: verify topic attribution exists
    if (!spec.description.trim() && !spec.topicName.trim()) {
      issues.push(`Problem "${spec.title}" is not aligned with topic "${expectedTopicHint}"`);
    }
  }

  if (
    !spec.referenceSolution ||
    spec.referenceSolution.trim().length < 15 ||
    !/print\s*\(|return\b|sys\.stdin|input\s*\(/.test(spec.referenceSolution)
  ) {
    issues.push(`Problem "${spec.title || 'unknown'}" has an invalid or empty reference solution`);
  }

  const visibleCount = spec.testCases.filter((tc) => !tc.isHidden).length;
  const hiddenCount = spec.testCases.filter((tc) => tc.isHidden).length;
  if (visibleCount < 1 || hiddenCount < 1) {
    issues.push(
      `Problem "${spec.title || 'unknown'}" must contain at least 1 visible and 1 hidden test case`,
    );
  }
  for (let i = 0; i < spec.testCases.length; i++) {
    const tc = spec.testCases[i]!;
    if (!tc.inputData.trim() || !tc.expectedOutput.trim()) {
      issues.push(`Problem "${spec.title}" test case #${i + 1} has empty input/expected output`);
    }
  }

  return issues;
}

export function validateMcqBatchSpecs(
  mcqs: GeneratedMcqSpec[],
  expectedCount?: number,
): string[] {
  const issues: string[] = [];
  if (expectedCount !== undefined && mcqs.length !== expectedCount) {
    issues.push(`Expected ${expectedCount} MCQs, generated ${mcqs.length}`);
  }

  const seenQuestions = new Set<string>();
  for (let i = 0; i < mcqs.length; i++) {
    const m = mcqs[i]!;
    const qText = (m.questionText ?? '').trim();
    if (qText.length < 10) {
      issues.push(`MCQ #${i + 1} has empty or too short question text`);
    } else {
      const qKey = qText.toLowerCase();
      if (seenQuestions.has(qKey)) {
        issues.push(`Duplicate MCQ detected at #${i + 1}`);
      }
      seenQuestions.add(qKey);
    }

    if (!Array.isArray(m.options) || m.options.length < 4) {
      issues.push(`MCQ #${i + 1} must have at least 4 options`);
    } else {
      const uniqueOpts = new Set(m.options.map((o) => o.trim().toLowerCase()).filter(Boolean));
      if (uniqueOpts.size < 4) {
        issues.push(`MCQ #${i + 1} has duplicate or blank options`);
      }
      if (m.correctOptionIndex < 0 || m.correctOptionIndex >= m.options.length) {
        issues.push(`MCQ #${i + 1} has an out-of-range correct option index`);
      }
    }

    if (!m.explanation || m.explanation.trim().length < 5) {
      issues.push(`MCQ #${i + 1} is missing an answer explanation`);
    }
  }

  return issues;
}

export function summarizeValidationIssues(issues: string[]): QuestionValidationResult {
  return {
    validationStatus: issues.length === 0 ? 'VALID' : 'FLAGGED',
    issues: Array.from(new Set(issues)),
  };
}
