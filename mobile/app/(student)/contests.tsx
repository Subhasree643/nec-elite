import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
    mutationFn: () =>
      mobileApiClient.submitStudentAssessment(activeAssessmentId!, {
        mcqAnswers,
        codingAnswers: [],
      }),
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
          emptyMessage="No published contests available for your batch."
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
          emptyMessage="No assessments scheduled yet."
        >
          {(assessmentsQuery.data?.data ?? []).map((a) => (
            <MobileCard
              key={a.id}
              title={a.title}
              subtitle={`Day ${a.academicDayNumber} (${a.scheduledDate}) • ${a.durationMinutes}m • Pass ${a.passingCriteria ?? `${a.passingPercent}%`}`}
            >
              <MobileBadge value={a.attempt ? (a.attempt.passed ? 'PASSED' : 'FAILED') : a.assessmentKind} />
              {a.attempt && (
                <Text style={{ fontSize: 12 }}>
                  Score: {a.attempt.percentScore}% ({a.attempt.totalScore}/{a.attempt.maxScore})
                </Text>
              )}
              <PrimaryButton
                label={a.attempt ? 'View Result' : 'Start Assessment'}
                onPress={() => {
                  setMcqAnswers({});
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
                <Text>
                  Submitted! Score: {assessDetailQuery.data.data.attempt.percentScore}%
                </Text>
              ) : (
                <>
                  {assessDetailQuery.data.data.mcqs.slice(0, 15).map((m, i) => (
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
