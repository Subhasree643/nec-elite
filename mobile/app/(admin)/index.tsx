import { useQuery } from '@tanstack/react-query';
import { useMobileAuth } from '../../src/context/AuthContext';
import { MobileBarChart, MobileKpiGrid } from '../../src/components/MobileCharts';
import { MobileCard, MobileStateView, PrimaryButton, ScreenScroll } from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function AdminDashboardScreen() {
  const { user, logout } = useMobileAuth();
  const dashQuery = useQuery({
    queryKey: ['mobile-admin-dash'],
    queryFn: () => mobileApiClient.getAdminDashboard(),
  });

  const batchesQuery = useQuery({
    queryKey: ['mobile-admin-batches-chart'],
    queryFn: () => mobileApiClient.listBatches('admin', { page: 1, limit: 10 }),
  });

  const reportsQuery = useQuery({
    queryKey: ['mobile-admin-reports'],
    queryFn: () => mobileApiClient.getBatchReports('admin'),
  });

  const stats = (dashQuery.data?.data ?? {}) as Record<string, number>;

  return (
    <ScreenScroll
      refreshing={dashQuery.isRefetching || batchesQuery.isRefetching}
      onRefresh={() => {
        void dashQuery.refetch();
        void batchesQuery.refetch();
        void reportsQuery.refetch();
      }}
    >
      <MobileCard title={`Welcome, ${user?.fullName}`} subtitle="Platform Admin">
        <PrimaryButton label="Sign Out" variant="secondary" onPress={() => void logout()} />
      </MobileCard>

      <MobileStateView loading={dashQuery.isLoading} error={dashQuery.error}>
        <MobileKpiGrid
          items={[
            { label: 'Total Students', value: stats.totalStudents ?? 0 },
            { label: 'Coordinators', value: stats.totalCoordinators ?? 0 },
            { label: 'Active Batches', value: stats.totalBatches ?? 0 },
            { label: 'Pending AI Qs', value: stats.pendingQuestions ?? 0 },
            { label: 'Submissions', value: stats.totalSubmissions ?? 0 },
          ]}
        />
      </MobileStateView>

      <MobileCard title="Students per Batch">
        <MobileBarChart
          barColor="#1d4ed8"
          data={(batchesQuery.data?.data ?? []).map((b) => ({
            label: b.name,
            value: b.studentCount,
          }))}
        />
      </MobileCard>

      <MobileCard title="Batch Average Score">
        <MobileBarChart
          barColor="#047857"
          maxDomain={100}
          data={(reportsQuery.data?.data ?? []).map((r) => ({
            label: r.batchName,
            value: Number(r.averageScore ?? 0),
          }))}
        />
      </MobileCard>
    </ScreenScroll>
  );
}
