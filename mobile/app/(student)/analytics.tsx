import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { MobileBarChart } from '../../src/components/MobileCharts';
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

  const practice = (practiceQuery.data?.data ?? {}) as {
    recommendedQuestions?: Array<{ id: number; title: string; difficulty: string; topicName: string }>;
  };

  return (
    <ScreenScroll
      refreshing={analyticsQuery.isRefetching}
      onRefresh={() => {
        void analyticsQuery.refetch();
        void practiceQuery.refetch();
      }}
    >
      <MobileStateView loading={analyticsQuery.isLoading} error={analyticsQuery.error}>
        <MobileCard title="Topic-Wise Performance (%)">
          <MobileBarChart
            barColor="#047857"
            maxDomain={100}
            valueSuffix="%"
            data={(analyticsQuery.data?.data.topics ?? []).map((t) => ({
              label: t.topicName,
              value: t.accuracyPercent,
            }))}
          />
          {analyticsQuery.data?.data.topics.map((t) => (
            <View
              key={t.topicId}
              style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}
            >
              <Text style={{ flex: 1 }}>{t.topicName}</Text>
              <MobileBadge value={`${t.accuracyPercent}% (${t.solvedCount}/${t.attemptedCount})`} />
            </View>
          ))}
        </MobileCard>

        <MobileCard title="Weak Topics & AI Practice">
          {analyticsQuery.data?.data.weakTopics.length ? (
            analyticsQuery.data.data.weakTopics.map((wt) => (
              <MobileBadge key={wt.topicId} value={`Weak: ${wt.topicName}`} />
            ))
          ) : (
            <Text style={{ color: '#64748b' }}>No weak topics flagged.</Text>
          )}
          {practice.recommendedQuestions?.map((q) => (
            <Text key={q.id}>
              • {q.title} ({q.difficulty})
            </Text>
          ))}
        </MobileCard>

        <MobileCard title="Badges & Learning Streak">
          <Text>
            Current Streak: {analyticsQuery.data?.data.streak.currentStreak ?? 0} days • Longest:{' '}
            {analyticsQuery.data?.data.streak.longestStreak ?? 0} days
          </Text>
          {analyticsQuery.data?.data.badges.map((b) => (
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
