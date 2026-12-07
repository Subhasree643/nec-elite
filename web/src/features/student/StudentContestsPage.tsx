import { useEffect, useState } from 'react';
import { Link, useParams } from 'react-router-dom';
import Editor from '@monaco-editor/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LANGUAGE_STARTER_CODE,
  PROGRAMMING_LANGUAGES,
  type ProgrammingLanguage,
} from '@nec-elite/constants';
import type { SubmissionDto } from '@nec-elite/shared-types';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { ProctoringMonitor } from '../../components/ProctoringMonitor';
import { disableMonacoClipboardOnMount } from '../../components/monacoSecurity';
import { apiClient } from '../../services/api';

const MONACO_LANG_MAP: Record<ProgrammingLanguage, string> = {
  JAVA: 'java',
  PYTHON: 'python',
  CPP: 'cpp',
};

export function StudentContestsPage() {
  const [page, setPage] = useState(1);
  const contestsQuery = useQuery({
    queryKey: ['student-contests', page],
    queryFn: () => apiClient.listStudentContests({ page, limit: 20 }),
  });

  return (
    <Card title="Weekly Coding Contests">
      <StateView
        loading={contestsQuery.isLoading}
        error={contestsQuery.error}
        empty={contestsQuery.data?.data.length === 0}
        emptyMessage="No published contests available for your batch right now."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Questions</th>
                <th>Starts</th>
                <th>Ends</th>
                <th>Status</th>
                <th>Action</th>
              </tr>
            </thead>
            <tbody>
              {contestsQuery.data?.data.map((c) => (
                <tr key={c.id}>
                  <td>{c.title}</td>
                  <td>
                    {(c.easyCount ?? 0) > 0
                      ? `${c.easyCount} Easy + ${c.mediumCount} Medium + ${c.hardCount} Hard • ${c.mcqCount ?? 0} MCQs`
                      : `${c.mediumCount} Medium + ${c.hardCount} Hard`}
                  </td>
                  <td>{new Date(c.startTime).toLocaleString()}</td>
                  <td>{new Date(c.endTime).toLocaleString()}</td>
                  <td>
                    <StatusBadge value={c.status} />
                  </td>
                  <td>
                    <Link
                      className="btn-primary btn-sm"
                      to={`/student/contests/${c.id}`}
                      style={{ textDecoration: 'none' }}
                    >
                      Solve Contest
                    </Link>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={contestsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>
    </Card>
  );
}

export function ContestIdePage() {
  const { contestId } = useParams();
  const id = Number(contestId);
  const qc = useQueryClient();

  const [selectedQuestionIdx, setSelectedQuestionIdx] = useState(0);
  const [sectionTab, setSectionTab] = useState<'coding' | 'mcqs'>('coding');
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [language, setLanguage] = useState<ProgrammingLanguage>(PROGRAMMING_LANGUAGES.PYTHON);
  const [code, setCode] = useState(LANGUAGE_STARTER_CODE.PYTHON);
  const [lastResult, setLastResult] = useState<SubmissionDto | null>(null);

  const contestQuery = useQuery({
    queryKey: ['student-contest-detail', id],
    queryFn: () => apiClient.getStudentContestDetail(id),
  });

  const leaderboardQuery = useQuery({
    queryKey: ['contest-leaderboard', id],
    queryFn: () => apiClient.getLeaderboard(id, { page: 1, limit: 20 }),
  });

  const submitMcqsMutation = useMutation({
    mutationFn: () => apiClient.submitContestMcqs(id, mcqAnswers),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['student-contest-detail', id] });
      void qc.invalidateQueries({ queryKey: ['contest-leaderboard', id] });
    },
  });

  const activeQuestion = contestQuery.data?.data.questions[selectedQuestionIdx];

  useEffect(() => {
    setCode(LANGUAGE_STARTER_CODE[language]);
  }, [language, activeQuestion?.id]);

  const submitMutation = useMutation({
    mutationFn: () =>
      apiClient.submitCode({
        contestId: id,
        questionId: activeQuestion!.id,
        language,
        sourceCode: code,
      }),
    onSuccess: (res) => {
      setLastResult(res.data);
      void qc.invalidateQueries({ queryKey: ['contest-leaderboard', id] });
      void qc.invalidateQueries({ queryKey: ['student-submissions'] });
    },
  });

  return (
    <StateView loading={contestQuery.isLoading} error={contestQuery.error}>
      {contestQuery.data && (
        <div className="form-grid">
          <ProctoringMonitor
            contestId={id}
            examTitle={contestQuery.data.data.title}
            isSubmitted={contestQuery.data.data.status === 'COMPLETED'}
            onTerminated={() => {
              void qc.invalidateQueries({ queryKey: ['student-contest-detail', id] });
            }}
          >
          <Card title={contestQuery.data.data.title}>
            <div className="filter-group" style={{ marginBottom: 14 }}>
              <button
                type="button"
                className={sectionTab === 'coding' ? 'btn-primary' : 'btn-secondary'}
                onClick={() => setSectionTab('coding')}
              >
                Part A: Coding Problems ({contestQuery.data.data.questions.length})
              </button>
              {(contestQuery.data.data.mcqs?.length ?? 0) > 0 && (
                <button
                  type="button"
                  className={sectionTab === 'mcqs' ? 'btn-primary' : 'btn-secondary'}
                  onClick={() => setSectionTab('mcqs')}
                >
                  Part B: Conceptual MCQs ({contestQuery.data.data.mcqs?.length ?? 0})
                </button>
              )}
            </div>

            {sectionTab === 'coding' && (
              <div className="filter-group" style={{ marginBottom: 14 }}>
                {contestQuery.data.data.questions.map((q, idx) => (
                  <button
                    key={q.id}
                    type="button"
                    className={idx === selectedQuestionIdx ? 'btn-primary' : 'btn-secondary'}
                    onClick={() => {
                      setSelectedQuestionIdx(idx);
                      setLastResult(null);
                    }}
                  >
                    Q{q.slotOrder}: {q.difficulty}
                  </button>
                ))}
              </div>
            )}

            {sectionTab === 'mcqs' && (
              <div className="form-grid">
                {contestQuery.data.data.mcqSubmission && (
                  <div className="card" style={{ background: '#ecfdf5', borderColor: '#a7f3d0', marginBottom: 0 }}>
                    <div>
                      <strong>Submitted MCQs:</strong>{' '}
                      {contestQuery.data.data.mcqSubmission.correctCount} /{' '}
                      {contestQuery.data.data.mcqSubmission.totalQuestions} correct (MCQ Score:{' '}
                      {contestQuery.data.data.mcqSubmission.mcqScore})
                    </div>
                    {!contestQuery.data.data.answersRevealed && (
                      <div style={{ fontSize: 12, color: '#92400e', marginTop: 4 }}>
                        Correct answers and explanations remain hidden on the contest day and unlock after the contest day ends.
                      </div>
                    )}
                    {contestQuery.data.data.answersRevealed &&
                      contestQuery.data.data.mcqSubmission.review && (
                        <div className="form-grid" style={{ gap: 8, marginTop: 10 }}>
                          {contestQuery.data.data.mcqSubmission.review.map((r, rIdx) => (
                            <div
                              key={r.mcqId}
                              style={{ padding: 8, background: '#ffffff', borderRadius: 6, border: '1px solid #cbd5e1', fontSize: 12 }}
                            >
                              <div>
                                <strong>Q{rIdx + 1}:</strong> {r.questionText}{' '}
                                <StatusBadge value={r.isCorrect ? 'ACCEPTED' : 'WRONG_ANSWER'} />
                              </div>
                              {r.explanation && (
                                <div style={{ color: 'var(--text-muted)', marginTop: 3 }}>
                                  Explanation: {r.explanation}
                                </div>
                              )}
                            </div>
                          ))}
                        </div>
                      )}
                  </div>
                )}
                {(contestQuery.data.data.mcqs ?? []).map((m, idx) => (
                  <div key={m.id} style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8 }}>
                    <div style={{ marginBottom: 8 }}>
                      <strong>MCQ {idx + 1}:</strong> {m.questionText}
                    </div>
                    <div className="form-grid" style={{ gap: 6 }}>
                      {m.options.map((opt, optIdx) => (
                        <label key={optIdx} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                          <input
                            type="radio"
                            name={`contest-mcq-${m.id}`}
                            checked={mcqAnswers[String(m.id)] === optIdx}
                            onChange={() =>
                              setMcqAnswers((prev) => ({ ...prev, [String(m.id)]: optIdx }))
                            }
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}
                {submitMcqsMutation.error && (
                  <div className="error-text">
                    {submitMcqsMutation.error instanceof Error
                      ? submitMcqsMutation.error.message
                      : 'MCQ submission failed'}
                  </div>
                )}
                <button
                  type="button"
                  className="btn-primary"
                  disabled={submitMcqsMutation.isPending}
                  onClick={() => submitMcqsMutation.mutate()}
                >
                  {submitMcqsMutation.isPending ? 'Grading MCQs...' : 'Submit Conceptual MCQs'}
                </button>
              </div>
            )}

            {sectionTab === 'coding' && activeQuestion && (
              <div style={{ display: 'grid', gridTemplateColumns: '1fr 1.3fr', gap: 18 }}>
                <div>
                  <h3 style={{ marginTop: 0 }}>{activeQuestion.title}</h3>
                  <p style={{ whiteSpace: 'pre-wrap' }}>{activeQuestion.description}</p>
                  <p style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                    <strong>Constraints:</strong> {activeQuestion.constraintsText}
                  </p>
                  <h4>Sample Test Cases</h4>
                  {activeQuestion.sampleTestCases.map((tc, i) => (
                    <div
                      key={tc.id}
                      style={{
                        background: 'var(--surface-muted)',
                        padding: 10,
                        borderRadius: 8,
                        marginBottom: 8,
                        fontSize: 13,
                      }}
                    >
                      <div>
                        <strong>Input {i + 1}:</strong>
                        <pre style={{ margin: '4px 0' }}>{tc.inputData}</pre>
                      </div>
                      <div>
                        <strong>Expected Output:</strong>
                        <pre style={{ margin: '4px 0' }}>{tc.expectedOutput}</pre>
                      </div>
                    </div>
                  ))}
                </div>

                <div className="form-grid">
                  <div className="toolbar" style={{ marginBottom: 0 }}>
                    <select
                      value={language}
                      onChange={(e) => setLanguage(e.target.value as ProgrammingLanguage)}
                    >
                      <option value="PYTHON">Python 3</option>
                      <option value="JAVA">Java (OpenJDK)</option>
                      <option value="CPP">C++ (GCC)</option>
                    </select>
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={submitMutation.isPending}
                      onClick={() => submitMutation.mutate()}
                    >
                      {submitMutation.isPending ? 'Evaluating via Judge0...' : 'Submit Solution'}
                    </button>
                  </div>

                  <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
                    <Editor
                      height="380px"
                      language={MONACO_LANG_MAP[language]}
                      value={code}
                      onMount={disableMonacoClipboardOnMount}
                      onChange={(val) => setCode(val ?? '')}
                      options={{
                        minimap: { enabled: false },
                        fontSize: 14,
                        contextmenu: false,
                      }}
                    />
                  </div>

                  {submitMutation.error && (
                    <div className="error-text">
                      {submitMutation.error instanceof Error
                        ? submitMutation.error.message
                        : 'Submission failed'}
                    </div>
                  )}

                  {lastResult && (
                    <div className="card" style={{ marginBottom: 0 }}>
                      <div className="toolbar" style={{ marginBottom: 6 }}>
                        <strong>Verdict:</strong>
                        <StatusBadge value={lastResult.verdict} />
                      </div>
                      <div style={{ fontSize: 13 }}>
                        Score: <strong>{lastResult.score}</strong> • Passed{' '}
                        {lastResult.passedTestCases}/{lastResult.totalTestCases} test cases
                      </div>
                      {lastResult.compileOutput && (
                        <pre className="error-text">{lastResult.compileOutput}</pre>
                      )}
                      {lastResult.runtimeError && (
                        <pre className="error-text">{lastResult.runtimeError}</pre>
                      )}
                    </div>
                  )}
                </div>
              </div>
            )}
          </Card>
          </ProctoringMonitor>

          <Card title="Contest Leaderboard (Published Next Day — Monday)">
            {leaderboardQuery.data?.meta && !leaderboardQuery.data.meta.isPublished ? (
              <p style={{ margin: 0, color: 'var(--text-muted)' }}>
                {leaderboardQuery.data.meta.message ??
                  'Leaderboard publishes on Monday following the Sunday contest.'}
              </p>
            ) : (
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Rank</th>
                      <th>Roll Number</th>
                      <th>Student</th>
                      <th>Dept</th>
                      <th>Coding</th>
                      <th>MCQs</th>
                      <th>Total Score</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {leaderboardQuery.data?.data.map((row) => (
                      <tr key={row.studentId}>
                        <td>#{row.rank}</td>
                        <td>
                          <code>{row.rollNumber}</code>
                        </td>
                        <td>{row.fullName}</td>
                        <td>{row.departmentCode ?? '—'}</td>
                        <td>{row.codingScore ?? row.totalScore}</td>
                        <td>{row.mcqScore ?? 0}</td>
                        <td>
                          <strong>{row.totalScore}</strong>
                        </td>
                        <td>
                          <StatusBadge value={row.completionStatus ?? 'IN_PROGRESS'} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </Card>
        </div>
      )}
    </StateView>
  );
}
