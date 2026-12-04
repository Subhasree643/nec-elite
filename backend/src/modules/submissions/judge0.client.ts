import {
  ERROR_CODES,
  JUDGE0_LANGUAGE_IDS,
  SUBMISSION_VERDICT,
  type ProgrammingLanguage,
  type SubmissionVerdict,
} from '@nec-elite/constants';
import { env } from '../../config/env';
import { AppError } from '../../utils/errors';

export interface ExecutionCaseInput {
  testCaseId: number;
  stdin: string;
  expectedOutput: string;
}

export interface ExecutionCaseOutput {
  testCaseId: number;
  passed: boolean;
  verdict: SubmissionVerdict;
  statusDescription: string;
  timeMs: number | null;
  memoryKb: number | null;
  compileOutput: string | null;
  runtimeError: string | null;
}

interface Judge0Response {
  stdout?: string | null;
  stderr?: string | null;
  compile_output?: string | null;
  time?: string | null;
  memory?: number | null;
  status?: { id: number; description: string };
}

function mapJudge0Status(statusId?: number): SubmissionVerdict {
  switch (statusId) {
    case 3:
      return SUBMISSION_VERDICT.ACCEPTED;
    case 4:
      return SUBMISSION_VERDICT.WRONG_ANSWER;
    case 5:
      return SUBMISSION_VERDICT.TIME_LIMIT_EXCEEDED;
    case 6:
      return SUBMISSION_VERDICT.COMPILATION_ERROR;
    case 7:
    case 8:
    case 9:
    case 10:
    case 11:
    case 12:
      return SUBMISSION_VERDICT.RUNTIME_ERROR;
    default:
      return SUBMISSION_VERDICT.INTERNAL_ERROR;
  }
}

export async function executeAgainstJudge0(
  language: ProgrammingLanguage,
  sourceCode: string,
  timeLimitMs: number,
  memoryLimitKb: number,
  testCases: ExecutionCaseInput[],
): Promise<ExecutionCaseOutput[]> {
  if (env.JUDGE0_USE_MOCK) {
    // Deterministic sandboxed-mock mode ONLY when explicitly enabled for offline tests;
    // never executes student code on the Node.js application server.
    if (sourceCode.includes('__SYNTAX_ERROR__')) {
      return testCases.map((tc) => ({
        testCaseId: tc.testCaseId,
        passed: false,
        verdict: SUBMISSION_VERDICT.COMPILATION_ERROR,
        statusDescription: 'Compilation Error',
        timeMs: null,
        memoryKb: null,
        compileOutput: 'Simulated compilation error: syntax error',
        runtimeError: null,
      }));
    }
    if (sourceCode.includes('__RUNTIME_ERROR__')) {
      return testCases.map((tc) => ({
        testCaseId: tc.testCaseId,
        passed: false,
        verdict: SUBMISSION_VERDICT.RUNTIME_ERROR,
        statusDescription: 'Runtime Error (NZEC)',
        timeMs: 12,
        memoryKb: 4096,
        compileOutput: null,
        runtimeError: 'Simulated runtime exception',
      }));
    }
    const passAll = sourceCode.includes('__PASS_ALL__') || sourceCode.includes('sum(');
    return testCases.map((tc) => ({
      testCaseId: tc.testCaseId,
      passed: passAll,
      verdict: passAll ? SUBMISSION_VERDICT.ACCEPTED : SUBMISSION_VERDICT.WRONG_ANSWER,
      statusDescription: passAll ? 'Accepted' : 'Wrong Answer',
      timeMs: 25,
      memoryKb: 8192,
      compileOutput: null,
      runtimeError: null,
    }));
  }

  const languageId = JUDGE0_LANGUAGE_IDS[language];
  const cpuTimeLimit = Math.max(1, Math.ceil(timeLimitMs / 1000));
  const results: ExecutionCaseOutput[] = [];

  for (const tc of testCases) {
    const headers: Record<string, string> = { 'Content-Type': 'application/json' };
    if (env.JUDGE0_API_KEY) {
      headers['X-Auth-Token'] = env.JUDGE0_API_KEY;
    }

    let response: Response;
    try {
      response = await fetch(`${env.JUDGE0_BASE_URL}/submissions?base64_encoded=false&wait=true`, {
        method: 'POST',
        headers,
        body: JSON.stringify({
          language_id: languageId,
          source_code: sourceCode,
          stdin: tc.stdin,
          expected_output: tc.expectedOutput,
          cpu_time_limit: cpuTimeLimit,
          memory_limit: memoryLimitKb,
        }),
      });
    } catch {
      throw new AppError(
        503,
        ERROR_CODES.EXECUTION_SERVICE_ERROR,
        'Isolated code execution service (Judge0) is unavailable',
      );
    }

    if (!response.ok) {
      throw new AppError(
        502,
        ERROR_CODES.EXECUTION_SERVICE_ERROR,
        `Judge0 returned HTTP ${response.status}`,
      );
    }

    const payload = (await response.json()) as Judge0Response;
    const verdict = mapJudge0Status(payload.status?.id);
    const passed = verdict === SUBMISSION_VERDICT.ACCEPTED;

    results.push({
      testCaseId: tc.testCaseId,
      passed,
      verdict,
      statusDescription: payload.status?.description ?? verdict,
      timeMs: payload.time ? Math.round(Number(payload.time) * 1000) : null,
      memoryKb: payload.memory ?? null,
      compileOutput: payload.compile_output ?? null,
      runtimeError: payload.stderr ?? null,
    });

    if (verdict === SUBMISSION_VERDICT.COMPILATION_ERROR) {
      // Short-circuit remaining test cases on compile error
      break;
    }
  }

  return results;
}
