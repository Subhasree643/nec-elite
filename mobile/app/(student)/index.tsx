import { Linking, Text, View } from 'react-native';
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

  const collegeQuery = useQuery({
    queryKey: ['mobile-student-college-dash'],
    queryFn: () => mobileApiClient.getStudentCollegeSchedule({}),
  });

  const homeQuery = useQuery({
    queryKey: ['mobile-student-home-dash'],
    queryFn: () => mobileApiClient.getStudentHomeStudyPlan({}),
  });

  const assessmentsQuery = useQuery({
    queryKey: ['mobile-student-assessments-dash'],
    queryFn: () => mobileApiClient.listStudentAssessments({}),
  });

  const currentDay = collegeQuery.data?.data.meta.currentAcademicDay ?? 1;
  const allTodayItems = (collegeQuery.data?.data.items ?? []).filter(
    (i) => i.academicDayNumber === currentDay,
  );
  const todayCollege = allTodayItems.filter((i) => i.itemType !== 'APTITUDE');
  const todayAptitude = allTodayItems.find((i) => i.itemType === 'APTITUDE');
  const todayHome = (homeQuery.data?.data.plans ?? []).find(
    (p) => p.academicDayNumber === currentDay,
  );
  const upcomingAssessments = (assessmentsQuery.data?.data ?? []).slice(0, 4);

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

        <MobileCard
          title={`Today's Learning Schedule (Day ${currentDay})`}
          subtitle="Automatically updates at 12:00 AM IST • Flexible durations"
        >
          {todayCollege.length > 0 ? (
            todayCollege.map((i) => (
              <Text key={i.id} style={{ fontSize: 12, color: '#334155' }}>
                • {i.startTime && i.endTime ? `${i.startTime}–${i.endTime}` : `${i.durationMinutes}m`}: {i.title} ({i.status})
              </Text>
            ))
          ) : (
            <Text style={{ color: '#64748b' }}>No learning modules generated for Day {currentDay}.</Text>
          )}
        </MobileCard>

        {todayAptitude && (
          <MobileCard
            title={todayAptitude.title}
            subtitle="Daily 20-Question Focused Practice"
          >
            {todayAptitude.description && (
              <Text style={{ fontSize: 12, color: '#334155' }}>{todayAptitude.description}</Text>
            )}
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
              {todayAptitude.resources.map((r, rIdx) =>
                r.url && r.linkAvailable ? (
                  <PrimaryButton
                    key={rIdx}
                    label={`${r.title.slice(0, 28)} ↗`}
                    variant="secondary"
                    onPress={() => void Linking.openURL(r.url!)}
                  />
                ) : null,
              )}
            </View>
          </MobileCard>
        )}

        <MobileCard
          title="Today's Home Study Plan (5–6 Hours)"
          subtitle={todayHome ? `${todayHome.totalMinutes} min reinforcing today's topics` : undefined}
        >
          {todayHome ? (
            todayHome.tasks.map((t) => (
              <Text key={t.id} style={{ fontSize: 12, color: '#334155' }}>
                • [{t.taskType}] {t.title} ({t.durationMinutes}m • {t.status})
              </Text>
            ))
          ) : (
            <Text style={{ color: '#64748b' }}>No Home Study Plan generated yet.</Text>
          )}
        </MobileCard>

        <MobileCard title="Course, Saturday & Monthly Assessments">
          {upcomingAssessments.length > 0 ? (
            upcomingAssessments.map((a) => (
              <Text key={a.id} style={{ fontSize: 12, color: '#334155' }}>
                • Day {a.academicDayNumber} ({a.scheduledDate}): {a.title} ({a.durationMinutes}m)
              </Text>
            ))
          ) : (
            <Text style={{ color: '#64748b' }}>No assessments scheduled yet.</Text>
          )}
          <PrimaryButton label="Open Assessments & Contests" onPress={() => router.push('/(student)/contests')} />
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
