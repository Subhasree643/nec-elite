import { Text } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useMobileAuth } from '../../src/context/AuthContext';
import { MobileBarChart, MobileKpiGrid } from '../../src/components/MobileCharts';
import { MobileCard, MobileStateView, PrimaryButton, ScreenScroll } from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function CoordinatorDashboardScreen() {
  const { user, logout } = useMobileAuth();
  const dashQuery = useQuery({
    queryKey: ['mobile-coord-dash'],
    queryFn: () => mobileApiClient.getCoordinatorDashboard(),
  });
  const batchesQuery = useQuery({
    queryKey: ['mobile-coord-batches'],
    queryFn: () => mobileApiClient.listBatches('coordinator', { page: 1, limit: 50 }),
  });
  const reportsQuery = useQuery({
    queryKey: ['mobile-coord-reports'],
    queryFn: () => mobileApiClient.getBatchReports('coordinator'),
  });

  const stats = dashQuery.data?.data ?? {};

  return (
    <ScreenScroll
      refreshing={batchesQuery.isRefetching}
      onRefresh={() => {
        void dashQuery.refetch();
        void batchesQuery.refetch();
        void reportsQuery.refetch();
      }}
    >
      <MobileCard title={`Coordinator: ${user?.fullName}`} subtitle={user?.email}>
        <PrimaryButton label="Sign Out" variant="secondary" onPress={() => void logout()} />
      </MobileCard>

      <MobileKpiGrid
        items={[
          { label: 'Assigned Batches', value: stats.assignedBatches ?? 0 },
          { label: 'Total Students', value: stats.totalStudents ?? 0 },
          { label: 'Submissions', value: stats.totalSubmissions ?? 0 },
        ]}
      />

      <MobileCard title="Students per Assigned Batch">
        <MobileBarChart
          barColor="#1d4ed8"
          data={(reportsQuery.data?.data ?? []).map((r) => ({
            label: r.batchName,
            value: r.studentCount,
          }))}
        />
      </MobileCard>

      <MobileStateView
        loading={batchesQuery.isLoading}
        error={batchesQuery.error}
        empty={batchesQuery.data?.data.length === 0}
        emptyMessage="No batches assigned yet."
      >
        {batchesQuery.data?.data.map((b) => (
          <MobileCard key={b.id} title={b.name} subtitle={`${b.departmentCode} • ${b.academicYear}`}>
            <Text>Assigned Students: {b.studentCount}</Text>
          </MobileCard>
        ))}
      </MobileStateView>
    </ScreenScroll>
  );
}
