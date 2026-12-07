import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LANGUAGE_STARTER_CODE,
  PROGRAMMING_LANGUAGES,
  type ProgrammingLanguage,
} from '@nec-elite/constants';
import { MobileCodeEditor } from '../../src/components/MobileCodeEditor';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function StudentContestsScreen() {
  const router = useRouter();
  const qc = useQueryClient();
  const [tab, setTab] = useState<'contests' | 'assessments'>('contests');
  const [page, setPage] = useState(1);
  const [activeAssessmentId, setActiveAssessmentId] = useState<number | null>(null);
  const [mcqAnswers, setMcqAnswers] = useState<Record<string, number>>({});
  const [codingAnswers, setCodingAnswers] = useState<
    Record<number, { language: ProgrammingLanguage; sourceCode: string }>
  >({});

  const contestsQuery = useQuery({
    queryKey: ['mobile-student-contests', page],
    queryFn: () => mobileApiClient.listStudentContests({ page, limit: 20 }),
  });

  const assessmentsQuery = useQuery({
    queryKey: ['mobile-student-assessments'],
    queryFn: () => mobileApiClient.listStudentAssessments({}),
  });

  const assessDetailQuery = useQuery({
    queryKey: ['mobile-student-assess-detail', activeAssessmentId],
    enabled: activeAssessmentId !== null,
    queryFn: () => mobileApiClient.getStudentAssessmentDetail(activeAssessmentId!),
  });

  const submitAssessMutation = useMutation({
    mutationFn: () => {
      const detail = assessDetailQuery.data?.data;
      const codingList = (detail?.codingQuestions ?? []).map((q) => {
        const cur = codingAnswers[q.id];
        return {
          questionId: q.id,
          language: cur?.language ?? PROGRAMMING_LANGUAGES.PYTHON,
          sourceCode: cur?.sourceCode ?? LANGUAGE_STARTER_CODE.PYTHON,
        };
      });
      return mobileApiClient.submitStudentAssessment(activeAssessmentId!, {
        mcqAnswers,
        codingAnswers: codingList,
      });
    },
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mobile-student-assessments'] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-assess-detail', activeAssessmentId] });
    },
  });

  return (
    <ScreenScroll
      refreshing={contestsQuery.isRefetching || assessmentsQuery.isRefetching}
      onRefresh={() => {
        void contestsQuery.refetch();
        void assessmentsQuery.refetch();
      }}
    >
      <MobileCard title="Contests & Assessments">
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <PrimaryButton
            label="Sunday Contests"
            variant={tab === 'contests' ? 'primary' : 'secondary'}
            onPress={() => setTab('contests')}
          />
          <PrimaryButton
            label="Course & Aptitude Tests"
            variant={tab === 'assessments' ? 'primary' : 'secondary'}
            onPress={() => setTab('assessments')}
          />
        </View>
      </MobileCard>

      {tab === 'contests' ? (
        <MobileStateView
          loading={contestsQuery.isLoading}
          error={contestsQuery.error}
          empty={contestsQuery.data?.data.length === 0}
          emptyMessage="No published contests available for your batch right now."
        >
          {contestsQuery.data?.data.map((c) => (
            <MobileCard
              key={c.id}
              title={c.title}
              subtitle={
                (c.easyCount ?? 0) > 0
                  ? `${c.easyCount}E + ${c.mediumCount}M + ${c.hardCount}H • ${c.mcqCount ?? 0} MCQs`
                  : `${c.mediumCount} Medium + ${c.hardCount} Hard`
              }
            >
              <MobileBadge value={c.status} />
              <Text style={{ fontSize: 12, color: '#64748b' }}>
                Ends: {new Date(c.endTime).toLocaleString()}
              </Text>
              <PrimaryButton
                label="Open Coding & MCQ Contest"
                onPress={() =>
                  router.push({
                    pathname: '/(student)/contest-ide',
                    params: { contestId: String(c.id) },
                  })
                }
              />
            </MobileCard>
          ))}
          <MobilePagination pagination={contestsQuery.data?.pagination} onPageChange={setPage} />
        </MobileStateView>
      ) : (
        <MobileStateView
          loading={assessmentsQuery.isLoading}
          error={assessmentsQuery.error}
          empty={(assessmentsQuery.data?.data ?? []).length === 0}
          emptyMessage="No assessments scheduled right now. Saturday Aptitude (APS) tests appear only on their scheduled Saturday."
        >
          {(assessmentsQuery.data?.data ?? []).map((a) => (
            <MobileCard
              key={a.id}
              title={a.title}
              subtitle={`Day ${a.academicDayNumber} (${a.scheduledDate}) • ${a.durationMinutes}m • Pass ${a.passingCriteria ?? `${a.passingPercent}%`}`}
            >
              <MobileBadge
                value={
                  a.attempt
                    ? a.attempt.isBlocked || a.attempt.attemptStatus === 'TERMINATED_BLOCKED'
                      ? 'REJECTED'
                      : a.attempt.passed
                        ? 'PASSED'
                        : 'FAILED'
                    : a.assessmentKind
                }
              />
              {a.attempt && (
                <Text style={{ fontSize: 12, color: a.attempt.isBlocked ? '#b91c1c' : '#334155' }}>
                  {a.attempt.isBlocked || a.attempt.attemptStatus === 'TERMINATED_BLOCKED'
                    ? a.attempt.blockedReason ?? 'Attempt Terminated & Blocked (Admin reset required)'
                    : `Score: ${a.attempt.percentScore}% (${a.attempt.totalScore}/${a.attempt.maxScore})`}
                </Text>
              )}
              <PrimaryButton
                label={
                  a.attempt?.isBlocked || a.attempt?.attemptStatus === 'TERMINATED_BLOCKED'
                    ? 'Attempt Blocked'
                    : a.attempt
                      ? 'View Result'
                      : 'Start Assessment'
                }
                disabled={Boolean(a.attempt?.isBlocked || a.attempt?.attemptStatus === 'TERMINATED_BLOCKED')}
                onPress={() => {
                  setMcqAnswers({});
                  setCodingAnswers({});
                  setActiveAssessmentId(a.id);
                }}
              />
            </MobileCard>
          ))}

          {activeAssessmentId !== null && assessDetailQuery.data?.data && (
            <MobileCard
              title={assessDetailQuery.data.data.title}
              subtitle={`Proctored: ${assessDetailQuery.data.data.proctoringMode ?? 'Standard'}`}
            >
              {assessDetailQuery.data.data.attempt ? (
                <View style={{ gap: 6 }}>
                  <Text
                    style={{
                      fontWeight: '700',
                      color: assessDetailQuery.data.data.attempt.isBlocked ? '#b91c1c' : '#047857',
                    }}
                  >
                    {assessDetailQuery.data.data.attempt.isBlocked
                      ? assessDetailQuery.data.data.attempt.blockedReason ??
                        'Attempt Terminated & Blocked due to fullscreen violations.'
                      : `Submitted! Score: ${assessDetailQuery.data.data.attempt.percentScore}% (MCQ: ${assessDetailQuery.data.data.attempt.mcqScore}, Coding: ${assessDetailQuery.data.data.attempt.codingScore})`}
                  </Text>
                </View>
              ) : (
                <>
                  <Text style={{ fontSize: 11, color: '#92400e', backgroundColor: '#fef3c7', padding: 8, borderRadius: 6 }}>
                    Proctoring Active: Do not switch tabs, exit exam mode, or copy/paste. Blocked assessments require Administrator reset.
                  </Text>
                  {assessDetailQuery.data.data.codingQuestions.map((cq, qIdx) => {
                    const cur = codingAnswers[cq.id] ?? {
                      language: PROGRAMMING_LANGUAGES.PYTHON,
                      sourceCode: LANGUAGE_STARTER_CODE.PYTHON,
                    };
                    return (
                      <View
                        key={cq.id}
                        style={{ gap: 6, borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8 }}
                      >
                        <Text style={{ fontWeight: '700', fontSize: 13 }}>
                          Coding Q{qIdx + 1}: {cq.title} ({cq.difficulty})
                        </Text>
                        <Text style={{ fontSize: 12, color: '#334155' }}>{cq.description}</Text>
                        <View style={{ flexDirection: 'row', gap: 6 }}>
                          {(['PYTHON', 'JAVA', 'CPP'] as ProgrammingLanguage[]).map((lang) => (
                            <PrimaryButton
                              key={lang}
                              label={lang}
                              variant={cur.language === lang ? 'primary' : 'secondary'}
                              onPress={() =>
                                setCodingAnswers((prev) => ({
                                  ...prev,
                                  [cq.id]: { language: lang, sourceCode: LANGUAGE_STARTER_CODE[lang] },
                                }))
                              }
                            />
                          ))}
                        </View>
                        <MobileCodeEditor
                          language={cur.language}
                          onChangeLanguage={(lang) =>
                            setCodingAnswers((prev) => ({
                              ...prev,
                              [cq.id]: { language: lang, sourceCode: LANGUAGE_STARTER_CODE[lang] },
                            }))
                          }
                          value={cur.sourceCode}
                          onChangeValue={(val) =>
                            setCodingAnswers((prev) => ({
                              ...prev,
                              [cq.id]: { language: cur.language, sourceCode: val },
                            }))
                          }
                        />
                      </View>
                    );
                  })}

                  {assessDetailQuery.data.data.mcqs.map((m, i) => (
                    <View key={m.id} style={{ gap: 4, borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 6 }}>
                      <Text style={{ fontWeight: '600', fontSize: 12 }}>
                        Q{i + 1}: {m.questionText}
                      </Text>
                      {m.options.map((opt, oi) => (
                        <PrimaryButton
                          key={oi}
                          label={opt}
                          variant={mcqAnswers[String(m.id)] === oi ? 'primary' : 'secondary'}
                          onPress={() => setMcqAnswers((p) => ({ ...p, [String(m.id)]: oi }))}
                        />
                      ))}
                    </View>
                  ))}
                  <PrimaryButton
                    label={submitAssessMutation.isPending ? 'Grading...' : 'Submit Assessment'}
                    onPress={() => submitAssessMutation.mutate()}
                    disabled={submitAssessMutation.isPending}
                  />
                </>
              )}
            </MobileCard>
          )}
        </MobileStateView>
      )}
    </ScreenScroll>
  );
}
