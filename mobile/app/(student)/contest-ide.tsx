import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LANGUAGE_STARTER_CODE,
  PROGRAMMING_LANGUAGES,
  type ProgrammingLanguage,
} from '@nec-elite/constants';
import type { SubmissionDto } from '@nec-elite/shared-types';
import { MobileCodeEditor } from '../../src/components/MobileCodeEditor';
import {
  MobileBadge,
  MobileCard,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function StudentContestIdeScreen() {
  const { contestId } = useLocalSearchParams<{ contestId: string }>();
  const id = Number(contestId);
  const qc = useQueryClient();

  const [selectedIdx, setSelectedIdx] = useState(0);
  const [sectionTab, setSectionTab] = useState<'coding' | 'mcqs'>('coding');
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [language, setLanguage] = useState<ProgrammingLanguage>(PROGRAMMING_LANGUAGES.PYTHON);
  const [code, setCode] = useState(LANGUAGE_STARTER_CODE.PYTHON);
  const [result, setResult] = useState<SubmissionDto | null>(null);

  const detailQuery = useQuery({
    queryKey: ['mobile-contest-detail', id],
    enabled: Number.isInteger(id) && id > 0,
    queryFn: () => mobileApiClient.getStudentContestDetail(id),
  });

  const leaderboardQuery = useQuery({
    queryKey: ['mobile-contest-leaderboard', id],
    enabled: Number.isInteger(id) && id > 0,
    queryFn: () => mobileApiClient.getLeaderboard(id, { page: 1, limit: 20 }),
  });

  const submitMcqMutation = useMutation({
    mutationFn: () => mobileApiClient.submitContestMcqs(id, mcqAnswers),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mobile-contest-detail', id] });
      void qc.invalidateQueries({ queryKey: ['mobile-contest-leaderboard', id] });
    },
  });

  const activeQuestion = detailQuery.data?.data.questions[selectedIdx];

  useEffect(() => {
    setCode(LANGUAGE_STARTER_CODE[language]);
  }, [language, activeQuestion?.id]);

  const submitMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.submitCode({
        contestId: id,
        questionId: activeQuestion!.id,
        language,
        sourceCode: code,
      }),
    onSuccess: (res) => {
      setResult(res.data);
      void qc.invalidateQueries({ queryKey: ['mobile-contest-leaderboard', id] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-submissions'] });
    },
  });

  return (
    <ScreenScroll>
      <MobileStateView loading={detailQuery.isLoading} error={detailQuery.error}>
        {detailQuery.data && (
          <>
            <MobileCard title={detailQuery.data.data.title}>
              <Text style={{ fontSize: 11, color: '#92400e', backgroundColor: '#fef3c7', padding: 8, borderRadius: 6, marginBottom: 8 }}>
                Proctored Mode: Fullscreen / anti-cheat enforcement is tracked on your account. Terminated attempts remain blocked until Administrator reset.
              </Text>
              <View style={{ flexDirection: 'row', gap: 6, marginBottom: 8 }}>
                <PrimaryButton
                  label={`Coding (${detailQuery.data.data.questions.length})`}
                  variant={sectionTab === 'coding' ? 'primary' : 'secondary'}
                  onPress={() => setSectionTab('coding')}
                />
                {(detailQuery.data.data.mcqs?.length ?? 0) > 0 && (
                  <PrimaryButton
                    label={`MCQs (${detailQuery.data.data.mcqs?.length ?? 0})`}
                    variant={sectionTab === 'mcqs' ? 'primary' : 'secondary'}
                    onPress={() => setSectionTab('mcqs')}
                  />
                )}
              </View>
              {sectionTab === 'coding' && (
                <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                  {detailQuery.data.data.questions.map((q, idx) => (
                    <PrimaryButton
                      key={q.id}
                      label={`Q${q.slotOrder} (${q.difficulty[0]})`}
                      variant={idx === selectedIdx ? 'primary' : 'secondary'}
                      onPress={() => {
                        setSelectedIdx(idx);
                        setResult(null);
                      }}
                    />
                  ))}
                </View>
              )}
            </MobileCard>

            {sectionTab === 'mcqs' && (
              <MobileCard title="Part B: Conceptual MCQs">
                {detailQuery.data.data.mcqSubmission && (
                  <View style={{ gap: 6 }}>
                    <Text style={{ color: '#047857', fontWeight: '600' }}>
                      Submitted: {detailQuery.data.data.mcqSubmission.correctCount}/
                      {detailQuery.data.data.mcqSubmission.totalQuestions} (Score:{' '}
                      {detailQuery.data.data.mcqSubmission.mcqScore})
                    </Text>
                    {!detailQuery.data.data.answersRevealed && (
                      <Text style={{ color: '#92400e', fontSize: 12 }}>
                        Correct answers and explanations remain hidden on contest day and unlock after the contest ends.
                      </Text>
                    )}
                    {detailQuery.data.data.answersRevealed &&
                      detailQuery.data.data.mcqSubmission.review?.map((r, rIdx) => (
                        <View key={r.mcqId} style={{ backgroundColor: '#f8fafc', padding: 8, borderRadius: 6 }}>
                          <Text style={{ fontWeight: '600', fontSize: 12 }}>
                            Q{rIdx + 1}: {r.questionText} ({r.isCorrect ? 'Correct' : 'Incorrect'})
                          </Text>
                          {r.explanation && (
                            <Text style={{ fontSize: 11, color: '#475569' }}>{r.explanation}</Text>
                          )}
                        </View>
                      ))}
                  </View>
                )}
                {(detailQuery.data.data.mcqs ?? []).map((m, idx) => (
                  <View key={m.id} style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, gap: 4 }}>
                    <Text style={{ fontWeight: '600', fontSize: 12 }}>
                      MCQ {idx + 1}: {m.questionText}
                    </Text>
                    {m.options.map((opt, optIdx) => (
                      <PrimaryButton
                        key={optIdx}
                        label={opt}
                        variant={mcqAnswers[String(m.id)] === optIdx ? 'primary' : 'secondary'}
                        onPress={() => setMcqAnswers((p) => ({ ...p, [String(m.id)]: optIdx }))}
                      />
                    ))}
                  </View>
                ))}
                <PrimaryButton
                  label={submitMcqMutation.isPending ? 'Grading...' : 'Submit Conceptual MCQs'}
                  onPress={() => submitMcqMutation.mutate()}
                  disabled={submitMcqMutation.isPending}
                />
              </MobileCard>
            )}

            {sectionTab === 'coding' && activeQuestion && (
              <MobileCard title={activeQuestion.title} subtitle={activeQuestion.constraintsText}>
                <Text>{activeQuestion.description}</Text>
                {activeQuestion.sampleTestCases.map((tc, i) => (
                  <View
                    key={tc.id}
                    style={{ backgroundColor: '#f1f5f9', padding: 8, borderRadius: 8 }}
                  >
                    <Text style={{ fontWeight: '600', fontSize: 12 }}>Sample {i + 1} Input:</Text>
                    <Text style={{ fontSize: 12 }}>{tc.inputData}</Text>
                    <Text style={{ fontWeight: '600', fontSize: 12 }}>Expected:</Text>
                    <Text style={{ fontSize: 12 }}>{tc.expectedOutput}</Text>
                  </View>
                ))}
              </MobileCard>
            )}

            {sectionTab === 'coding' && (
            <MobileCard title="Mobile Code Editor">
              <MobileCodeEditor
                language={language}
                onChangeLanguage={setLanguage}
                value={code}
                onChangeValue={setCode}
              />
              <PrimaryButton
                label={submitMutation.isPending ? 'Evaluating...' : 'Submit Solution'}
                disabled={submitMutation.isPending || !activeQuestion}
                onPress={() => submitMutation.mutate()}
              />
              {submitMutation.error && (
                <Text style={{ color: '#b91c1c' }}>
                  {submitMutation.error instanceof Error
                    ? submitMutation.error.message
                    : 'Submission failed'}
                </Text>
              )}
              {result && (
                <View style={{ gap: 4, paddingTop: 6 }}>
                  <MobileBadge value={result.verdict} />
                  <Text>
                    Score: {result.score} • Passed {result.passedTestCases}/{result.totalTestCases}
                  </Text>
                </View>
              )}
            </MobileCard>
            )}

            <MobileCard title="Leaderboard (Published Next Day — Monday)">
              {leaderboardQuery.data?.meta && !leaderboardQuery.data.meta.isPublished ? (
                <Text style={{ color: '#64748b', fontSize: 12 }}>
                  {leaderboardQuery.data.meta.message ??
                    'Leaderboard publishes on Monday following the Sunday contest.'}
                </Text>
              ) : (
                leaderboardQuery.data?.data.map((row) => (
                  <Text key={row.studentId} style={{ fontSize: 12 }}>
                    #{row.rank} {row.fullName} ({row.departmentCode ?? row.rollNumber}) — Total:{' '}
                    {row.totalScore} (Code: {row.codingScore ?? row.totalScore}, MCQ:{' '}
                    {row.mcqScore ?? 0})
                  </Text>
                ))
              )}
            </MobileCard>
          </>
        )}
      </MobileStateView>
    </ScreenScroll>
  );
}
