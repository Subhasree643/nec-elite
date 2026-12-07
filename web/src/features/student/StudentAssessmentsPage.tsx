import { useState } from 'react';
import Editor from '@monaco-editor/react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LANGUAGE_STARTER_CODE,
  PROGRAMMING_LANGUAGES,
  type ProgrammingLanguage,
} from '@nec-elite/constants';
import { Card, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { ProctoringMonitor } from '../../components/ProctoringMonitor';
import { disableMonacoClipboardOnMount } from '../../components/monacoSecurity';
import { apiClient } from '../../services/api';

const KIND_LABELS: Record<string, string> = {
  COURSE_ASSESSMENT: 'Course Assessment',
  SATURDAY_APTITUDE: 'Saturday Aptitude (30Q / 30m)',
  MONTHLY_APTITUDE_MOCK: 'Monthly Aptitude Mock (60Q / 60m)',
  CONCEPTUAL_MCQ: 'Conceptual MCQ',
};

export function StudentAssessmentsPage() {
  const qc = useQueryClient();
  const [kindFilter, setKindFilter] = useState<string>('');
  const [activeId, setActiveId] = useState<number | null>(null);
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [codingAnswers, setCodingAnswers] = useState<
    Record<number, { language: ProgrammingLanguage; sourceCode: string }>
  >({});

  const dashQuery = useQuery({
    queryKey: ['student-dashboard-date-check'],
    queryFn: () => apiClient.getStudentDashboard(),
  });
  const todayDateStr = (dashQuery.data?.data as { roadmapMeta?: { todayDateStr?: string } } | undefined)
    ?.roadmapMeta?.todayDateStr;

  const listQuery = useQuery({
    queryKey: ['student-assessments', kindFilter],
    queryFn: () => apiClient.listStudentAssessments({ kind: kindFilter || undefined }),
  });

  const detailQuery = useQuery({
    queryKey: ['student-assessment-detail', activeId],
    enabled: activeId !== null,
    queryFn: () => apiClient.getStudentAssessmentDetail(activeId!),
  });

  const trackQuestionOpen = (questionKind: 'MCQ' | 'CODING', questionId: number) => {
    if (!detail?.canAttempt) return;
    void apiClient.recordAssessmentQuestionOpen(detail.id, questionKind, questionId).catch(() => {});
  };

  const submitMutation = useMutation({
    mutationFn: () => {
      const detail = detailQuery.data?.data;
      const codingList = (detail?.codingQuestions ?? []).map((q) => {
        const cur = codingAnswers[q.id];
        return {
          questionId: q.id,
          language: cur?.language ?? PROGRAMMING_LANGUAGES.PYTHON,
          sourceCode: cur?.sourceCode ?? LANGUAGE_STARTER_CODE.PYTHON,
        };
      });
      return apiClient.submitStudentAssessment(activeId!, {
        mcqAnswers,
        codingAnswers: codingList,
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['student-assessments'] });
      void qc.invalidateQueries({ queryKey: ['student-assessment-detail', activeId] });
      void qc.invalidateQueries({ queryKey: ['student-dashboard'] });
    },
  });

  const detail = detailQuery.data?.data;

  return (
    <div className="form-grid">
      <Card title="Course & Aptitude Assessments (In-App Exam Portal)">
        <div className="filter-group" style={{ marginBottom: 14 }}>
          {[
            { value: '', label: 'All Assessments' },
            { value: 'COURSE_ASSESSMENT', label: 'Course Assessments' },
            { value: 'SATURDAY_APTITUDE', label: 'Saturday Aptitude' },
            { value: 'MONTHLY_APTITUDE_MOCK', label: 'Monthly Mock Tests' },
          ].map((f) => (
            <button
              key={f.value || 'ALL'}
              type="button"
              className={kindFilter === f.value ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
              onClick={() => setKindFilter(f.value)}
            >
              {f.label}
            </button>
          ))}
        </div>

        <StateView
          loading={listQuery.isLoading}
          error={listQuery.error}
          empty={(listQuery.data?.data ?? []).length === 0}
          emptyMessage="No assessments scheduled for your unlocked days yet."
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Day &amp; Date</th>
                  <th>Type</th>
                  <th>Title</th>
                  <th>Details</th>
                  <th>Proctoring</th>
                  <th>Result</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {(listQuery.data?.data ?? []).map((a) => (
                  <tr key={a.id}>
                    <td>
                      <strong>Day {a.academicDayNumber}</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.scheduledDate}</div>
                    </td>
                    <td>
                      <StatusBadge value={KIND_LABELS[a.assessmentKind] ?? a.assessmentKind} />
                    </td>
                    <td>
                      <strong>{a.title}</strong>
                      {a.topicsText && (
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{a.topicsText}</div>
                      )}
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {a.durationMinutes} min • {a.codingQuestionCount} coding, {a.mcqQuestionCount} MCQs
                      <div>
                        Pass: <strong>{a.passingCriteria ?? `${a.passingPercent}%`}</strong>
                        {a.targetPercent ? ` (Target ${a.targetPercent}%)` : ''}
                      </div>
                    </td>
                    <td style={{ fontSize: 12 }}>{a.proctoringMode ?? 'Standard'}</td>
                    <td>
                      {a.attempt ? (
                        <div>
                          <StatusBadge
                            value={
                              a.attempt.isBlocked || a.attempt.attemptStatus === 'TERMINATED_BLOCKED'
                                ? 'REJECTED'
                                : a.attempt.passed
                                  ? 'COMPLETED'
                                  : 'FAILED'
                            }
                          />
                          <div style={{ fontSize: 12, marginTop: 4 }}>
                            {a.attempt.isBlocked || a.attempt.attemptStatus === 'TERMINATED_BLOCKED'
                              ? a.attempt.blockedReason ?? 'Terminated & Blocked (Admin reset required)'
                              : `${a.attempt.percentScore}% (${a.attempt.totalScore}/${a.attempt.maxScore})`}
                          </div>
                        </div>
                      ) : (
                        <StatusBadge value="PENDING" />
                      )}
                    </td>
                    <td>
                      {(() => {
                        const isBlocked = Boolean(
                          a.attempt?.isBlocked || a.attempt?.attemptStatus === 'TERMINATED_BLOCKED',
                        );
                        const isPast = todayDateStr ? a.scheduledDate < todayDateStr : false;
                        return (
                          <button
                            type="button"
                            className={isPast || a.attempt ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}
                            disabled={isBlocked}
                            onClick={() => {
                              setMcqAnswers({});
                              setCodingAnswers({});
                              setActiveId(a.id);
                            }}
                          >
                            {isBlocked
                              ? 'Blocked'
                              : a.attempt
                                ? isPast
                                  ? 'View Past Submission'
                                  : 'Submitted Today'
                                : isPast
                                  ? 'Past (Read-Only)'
                                  : 'Take Assessment'}
                          </button>
                        );
                      })()}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </StateView>
      </Card>

      {activeId !== null && detail && (
        <Card
          title={detail.title}
          actions={
            <button
              type="button"
              className="btn-secondary btn-sm"
              onClick={() => setActiveId(null)}
            >
              Close Exam
            </button>
          }
        >
          <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: 13 }}>
            Duration: <strong>{detail.durationMinutes} min</strong> • Pass:{' '}
            <strong>{detail.passingCriteria ?? `${detail.passingPercent}%`}</strong> • Proctoring:{' '}
            <strong>{detail.proctoringMode ?? 'Standard'}</strong>
            {detail.mockSource ? ` • Mock Source: ${detail.mockSource}` : ''}
          </p>

          {detail.isReadOnly ? (
            <div className="form-grid">
              {detail.attempt ? (
                <div
                  className="card"
                  style={{
                    background: detail.attempt.passed ? '#ecfdf5' : '#fef2f2',
                    borderColor: detail.attempt.passed ? '#a7f3d0' : '#fecaca',
                  }}
                >
                  <strong>
                    {detail.attempt.passed ? 'PASSED' : 'NEEDS IMPROVEMENT'}: {detail.attempt.percentScore}%
                  </strong>{' '}
                  (Score: {detail.attempt.totalScore} / {detail.attempt.maxScore} — MCQ:{' '}
                  {detail.attempt.mcqScore}, Coding: {detail.attempt.codingScore})
                </div>
              ) : (
                <div className="card" style={{ background: '#f8fafc', borderColor: 'var(--border)' }}>
                  <strong>Past Assessment (Read-Only)</strong>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                    Assessments can only be attended or submitted on their assigned academic day ({detail.scheduledDate}). Resuming or submitting past assessments is disabled.
                  </div>
                </div>
              )}

              {!detail.answersRevealed && (
                <div className="card" style={{ background: '#fffbeb', borderColor: '#fde68a', fontSize: 13 }}>
                  <strong>Answer Key Locked for Assessment Day:</strong> Correct MCQ answers and explanations are hidden during the assessment day and become visible starting{' '}
                  <strong>{detail.answersRevealDate}</strong>.
                </div>
              )}

              {detail.codingQuestions.length > 0 && (
                <div className="form-grid">
                  <h4 style={{ margin: '4px 0' }}>
                    {detail.accessState === 'PAST_READ_ONLY'
                      ? 'Opened / Attempted Coding Problems (Read-Only)'
                      : 'Submitted Coding Solutions (Read-Only)'}
                  </h4>
                  {detail.codingQuestions.map((cq, qIdx) => {
                    const submitted = (detail.submittedCodingAnswers ?? []).find(
                      (s) => s.questionId === cq.id,
                    );
                    return (
                      <div key={cq.id} style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8 }}>
                        <h4 style={{ margin: '0 0 6px' }}>
                          Coding Q{qIdx + 1}: {cq.title} <StatusBadge value={cq.difficulty} />
                        </h4>
                        <p style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{cq.description}</p>
                        {submitted ? (
                          <div style={{ marginTop: 8 }}>
                            <div style={{ fontSize: 12, fontWeight: 600, marginBottom: 4 }}>
                              Your Submitted Solution ({submitted.language}):
                            </div>
                            <pre
                              style={{
                                margin: 0,
                                padding: 10,
                                background: '#0f172a',
                                color: '#e2e8f0',
                                borderRadius: 6,
                                overflowX: 'auto',
                                fontSize: 12,
                              }}
                            >
                              {submitted.sourceCode || '(No source code captured)'}
                            </pre>
                          </div>
                        ) : (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            Question opened without final code submission.
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}

              {(detail.mcqReview ?? []).length > 0 ? (
                <div className="form-grid">
                  <h4 style={{ margin: '4px 0' }}>
                    {detail.accessState === 'PAST_READ_ONLY'
                      ? 'Opened / Attempted MCQs (Read-Only)'
                      : 'Submitted MCQ Responses'}
                  </h4>
                  {detail.mcqReview?.map((r, idx) => {
                    const mcqObj = detail.mcqs.find((m) => m.id === r.mcqId);
                    const selLabel =
                      r.selectedOption !== null && mcqObj?.options[r.selectedOption]
                        ? mcqObj.options[r.selectedOption]
                        : r.selectedOption !== null
                          ? `Option ${r.selectedOption + 1}`
                          : 'Not answered';
                    const correctLabel =
                      r.correctOptionIndex !== undefined && mcqObj?.options[r.correctOptionIndex]
                        ? mcqObj.options[r.correctOptionIndex]
                        : r.correctOptionIndex !== undefined
                          ? `Option ${r.correctOptionIndex + 1}`
                          : null;

                    return (
                      <div key={r.mcqId} style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
                        <div>
                          <strong>Q{idx + 1}:</strong> {r.questionText}{' '}
                          {detail.answersRevealed && r.isCorrect !== undefined && (
                            <StatusBadge value={r.isCorrect ? 'ACCEPTED' : 'WRONG_ANSWER'} />
                          )}
                        </div>
                        <div style={{ fontSize: 12, marginTop: 4 }}>
                          <strong>Your Answer:</strong> {selLabel}
                        </div>
                        {detail.answersRevealed && correctLabel && (
                          <div style={{ fontSize: 12, color: '#047857', marginTop: 4 }}>
                            <strong>Correct Answer:</strong> {correctLabel}
                          </div>
                        )}
                        {detail.answersRevealed && r.explanation && (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
                            Explanation: {r.explanation}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                detail.accessState === 'PAST_READ_ONLY' &&
                detail.codingQuestions.length === 0 && (
                  <p style={{ margin: 0, fontSize: 13, color: 'var(--text-muted)' }}>
                    No questions were opened or attempted on the scheduled assessment day ({detail.scheduledDate}).
                  </p>
                )
              )}
            </div>
          ) : (
            <ProctoringMonitor
              assessmentId={detail.id}
              examTitle={detail.title}
              isSubmitted={Boolean(detail.attempt)}
              onTerminated={() => {
                void qc.invalidateQueries({ queryKey: ['student-assessments'] });
                void qc.invalidateQueries({ queryKey: ['student-assessment-detail', detail.id] });
              }}
            >
              <div className="form-grid">
                {detail.codingQuestions.map((cq, qIdx) => {
                  const cur = codingAnswers[cq.id] ?? {
                    language: PROGRAMMING_LANGUAGES.PYTHON,
                    sourceCode: LANGUAGE_STARTER_CODE.PYTHON,
                  };
                  return (
                    <div key={cq.id} style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8 }}>
                      <h4 style={{ margin: '0 0 6px' }}>
                        Coding Q{qIdx + 1}: {cq.title} <StatusBadge value={cq.difficulty} />
                      </h4>
                      <p style={{ fontSize: 13, whiteSpace: 'pre-wrap' }}>{cq.description}</p>
                      <select
                        value={cur.language}
                        onChange={(e) => {
                          const lang = e.target.value as ProgrammingLanguage;
                          setCodingAnswers((prev) => ({
                            ...prev,
                            [cq.id]: { language: lang, sourceCode: LANGUAGE_STARTER_CODE[lang] },
                          }));
                        }}
                        style={{ marginBottom: 8 }}
                      >
                        <option value="PYTHON">Python 3</option>
                        <option value="JAVA">Java</option>
                        <option value="CPP">C++</option>
                      </select>
                      <div style={{ border: '1px solid var(--border)', borderRadius: 8, overflow: 'hidden' }}>
                        <Editor
                          height="220px"
                          language={cur.language === 'CPP' ? 'cpp' : cur.language.toLowerCase()}
                          value={cur.sourceCode}
                          onMount={disableMonacoClipboardOnMount}
                          onChange={(val) => {
                            trackQuestionOpen('CODING', cq.id);
                            setCodingAnswers((prev) => ({
                              ...prev,
                              [cq.id]: { language: cur.language, sourceCode: val ?? '' },
                            }));
                          }}
                          options={{
                            minimap: { enabled: false },
                            fontSize: 13,
                            contextmenu: false,
                          }}
                        />
                      </div>
                    </div>
                  );
                })}

                {detail.mcqs.map((m, idx) => (
                  <div key={m.id} style={{ padding: 12, border: '1px solid var(--border)', borderRadius: 8 }}>
                    <div style={{ marginBottom: 8 }}>
                      <strong>MCQ {idx + 1}:</strong> {m.questionText}
                    </div>
                    <div className="form-grid" style={{ gap: 6 }}>
                      {m.options.map((opt, optIdx) => (
                        <label key={optIdx} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                          <input
                            type="radio"
                            name={`assess-mcq-${m.id}`}
                            checked={mcqAnswers[String(m.id)] === optIdx}
                            onChange={() => {
                              trackQuestionOpen('MCQ', m.id);
                              setMcqAnswers((prev) => ({ ...prev, [String(m.id)]: optIdx }));
                            }}
                          />
                          <span>{opt}</span>
                        </label>
                      ))}
                    </div>
                  </div>
                ))}

                {submitMutation.error && (
                  <div className="error-text">
                    {submitMutation.error instanceof Error
                      ? submitMutation.error.message
                      : 'Submission failed'}
                  </div>
                )}

                <button
                  type="button"
                  className="btn-primary"
                  disabled={submitMutation.isPending}
                  onClick={() => submitMutation.mutate()}
                >
                  {submitMutation.isPending ? 'Evaluating & Grading...' : 'Submit Assessment'}
                </button>
              </div>
            </ProctoringMonitor>
          )}
        </Card>
      )}
    </div>
  );
}
