import { Text, View } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  MobileBarChart,
  MobileKpiGrid,
  MobileProgressBar,
} from '../../src/components/MobileCharts';
import {
  MobileBadge,
  MobileCard,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { useMobileAuth } from '../../src/context/AuthContext';
import { mobileApiClient } from '../../src/services/api';

export default function StudentHomeScreen() {
  const router = useRouter();
  const { user } = useMobileAuth();
  const dashQuery = useQuery({
    queryKey: ['mobile-student-dashboard'],
    queryFn: () => mobileApiClient.getStudentDashboard(),
  });

  const analyticsQuery = useQuery({
    queryKey: ['mobile-student-analytics'],
    queryFn: () => mobileApiClient.getStudentAnalytics(),
  });

  const data = (dashQuery.data?.data ?? {}) as {
    streak?: { currentStreak: number; longestStreak: number };
    badgesEarnedCount?: number;
    weakTopics?: Array<{ topicName: string }>;
    todayPlan?: { academicDayNumber: number; title: string; scheduledDate: string } | null;
    activeContests?: Array<{ id: number; title: string; status: string }>;
    studyPlanStats?: {
      totalTasks: number;
      completedTasks: number;
      pendingTasks: number;
      completionPercent: number;
      nextTasks: Array<{
        id: number;
        academicDayNumber: number;
        subjectName: string;
        courseCode: string | null;
        topicName: string;
      }>;
    };
  };

  const sp = data.studyPlanStats;

  return (
    <ScreenScroll
      refreshing={dashQuery.isRefetching || analyticsQuery.isRefetching}
      onRefresh={() => {
        void dashQuery.refetch();
        void analyticsQuery.refetch();
      }}
    >
      <MobileStateView loading={dashQuery.isLoading} error={dashQuery.error}>
        {user?.mustChangePassword && (
          <MobileCard
            title="First Login: Change Default Password"
            subtitle="You signed in with the default password. Set your own password in Profile."
          >
            <PrimaryButton
              label="Change Password Now"
              onPress={() => router.push('/(student)/profile')}
            />
          </MobileCard>
        )}
        <MobileKpiGrid
          items={[
            { label: 'Current Streak', value: `${data.streak?.currentStreak ?? 0}d` },
            { label: 'Longest Streak', value: `${data.streak?.longestStreak ?? 0}d` },
            { label: 'Badges Earned', value: data.badgesEarnedCount ?? 0 },
            { label: 'Weak Topics', value: data.weakTopics?.length ?? 0 },
          ]}
        />

        <MobileCard title="Personalized Study Plan Progress">
          <MobileProgressBar
            percent={sp?.completionPercent ?? 0}
            label={`Completed ${sp?.completedTasks ?? 0} of ${sp?.totalTasks ?? 0} tasks (${sp?.pendingTasks ?? 0} pending) • ${sp?.completionPercent ?? 0}%`}
          />
          {sp?.nextTasks?.map((t) => (
            <Text key={t.id} style={{ fontSize: 12, color: '#334155' }}>
              • Day {t.academicDayNumber}: {t.subjectName}
              {t.courseCode ? ` (${t.courseCode})` : ''} — {t.topicName}
            </Text>
          ))}
          <PrimaryButton label="Open Full Study Plan" onPress={() => router.push('/(student)/roadmap')} />
        </MobileCard>

        <MobileCard title="Topic-Wise Accuracy (%)">
          <MobileBarChart
            barColor="#047857"
            maxDomain={100}
            valueSuffix="%"
            data={(analyticsQuery.data?.data.topics ?? []).map((t) => ({
              label: t.topicName,
              value: t.accuracyPercent,
            }))}
          />
        </MobileCard>

        <MobileCard title="Today's Batch Timetable">
          {data.todayPlan ? (
            <>
              <Text style={{ fontWeight: '600' }}>
                Day {data.todayPlan.academicDayNumber}: {data.todayPlan.title}
              </Text>
              <Text style={{ color: '#64748b', fontSize: 12 }}>{data.todayPlan.scheduledDate}</Text>
            </>
          ) : (
            <Text style={{ color: '#64748b' }}>No batch timetable entries published yet.</Text>
          )}
        </MobileCard>

        <MobileCard title="Active Contests">
          {data.activeContests?.length ? (
            data.activeContests.map((c) => (
              <View key={c.id} style={{ gap: 6 }}>
                <Text style={{ fontWeight: '600' }}>{c.title}</Text>
                <MobileBadge value={c.status} />
                <PrimaryButton
                  label="Solve Contest"
                  onPress={() =>
                    router.push({
                      pathname: '/(student)/contest-ide',
                      params: { contestId: String(c.id) },
                    })
                  }
                />
              </View>
            ))
          ) : (
            <Text style={{ color: '#64748b' }}>No active contests right now.</Text>
          )}
        </MobileCard>
      </MobileStateView>
    </ScreenScroll>
  );
}
