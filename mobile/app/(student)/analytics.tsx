import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { MobileBarChart, MobileKpiGrid } from '../../src/components/MobileCharts';
import { MobileBadge, MobileCard, MobileStateView, ScreenScroll } from '../../src/components/MobileUi';
import { NotificationsScreen } from '../../src/features/NotificationsScreen';
import { mobileApiClient } from '../../src/services/api';

export default function StudentAnalyticsScreen() {
  const analyticsQuery = useQuery({
    queryKey: ['mobile-student-analytics'],
    queryFn: () => mobileApiClient.getStudentAnalytics(),
  });

  const practiceQuery = useQuery({
    queryKey: ['mobile-student-practice'],
    queryFn: () => mobileApiClient.getAiPracticeRecommendations(),
  });

  const analytics = analyticsQuery.data?.data;
  const practice = practiceQuery.data?.data;

  return (
    <ScreenScroll
      refreshing={analyticsQuery.isRefetching}
      onRefresh={() => {
        void analyticsQuery.refetch();
        void practiceQuery.refetch();
      }}
    >
      <MobileStateView loading={analyticsQuery.isLoading} error={analyticsQuery.error}>
        <MobileKpiGrid
          items={[
            {
              label: 'Assess Avg',
              value:
                analytics?.overview?.averageAssessmentPercent !== null &&
                analytics?.overview?.averageAssessmentPercent !== undefined
                  ? `${analytics.overview.averageAssessmentPercent}%`
                  : '—',
            },
            { label: 'Solved Code', value: analytics?.overview?.acceptedCodingSubmissions ?? 0 },
            { label: 'Tasks Done', value: analytics?.overview?.completedRoadmapTasks ?? 0 },
            { label: 'Study Mins', value: analytics?.overview?.studyMinutes48hOrTotal ?? 0 },
          ]}
        />

        <MobileCard title="Topic-Wise Performance (%)">
          <MobileBarChart
            barColor="#047857"
            maxDomain={100}
            valueSuffix="%"
            data={(analytics?.topics ?? []).map((t) => ({
              label: t.topicName,
              value: t.accuracyPercent,
            }))}
          />
          {analytics?.topics.map((t) => (
            <View
              key={t.topicId}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <Text style={{ flex: 1 }}>{t.topicName}</Text>
              <MobileBadge value={`${t.accuracyPercent}% (${t.solvedCount}/${t.attemptedCount})`} />
            </View>
          ))}
        </MobileCard>

        <MobileCard title="Strong / Weak Topics & AI Practice">
          {practice?.summary ? (
            <Text style={{ fontSize: 12, color: '#1e3a8a' }}>{practice.summary}</Text>
          ) : null}
          {(analytics?.strongTopics?.length ?? 0) > 0 && (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {analytics!.strongTopics.map((st) => (
                <MobileBadge key={st.topicId} value={`Strong: ${st.topicName}`} />
              ))}
            </View>
          )}
          {analytics?.weakTopics.length ? (
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {analytics.weakTopics.map((wt) => (
                <MobileBadge key={wt.topicId} value={`Weak: ${wt.topicName} (${wt.accuracyPercent}%)`} />
              ))}
            </View>
          ) : (
            <Text style={{ color: '#64748b' }}>No weak topics flagged right now.</Text>
          )}
          {(practice?.recommendedPracticeItems?.length ?? 0) > 0 &&
            practice!.recommendedPracticeItems.map((item) => (
              <Text key={item.id} style={{ fontSize: 12 }}>
                • {item.title} — {item.reason}
              </Text>
            ))}
          {practice?.recommendedQuestions?.map((q) => (
            <Text key={q.id} style={{ fontSize: 12 }}>
              • {q.title} ({q.difficulty} • {q.topicName})
            </Text>
          ))}
        </MobileCard>

        <MobileCard title="Badges & Learning Streak">
          <Text>
            Current Streak: {analytics?.streak.currentStreak ?? 0} days • Longest:{' '}
            {analytics?.streak.longestStreak ?? 0} days
          </Text>
          {analytics?.badges.map((b) => (
            <Text key={b.id}>
              {b.earnedAt ? '🏆' : '🔒'} {b.name} — {b.description}
            </Text>
          ))}
        </MobileCard>
      </MobileStateView>

      <MobileCard title="Recent Notifications">
        <NotificationsScreen />
      </MobileCard>
    </ScreenScroll>
  );
}
