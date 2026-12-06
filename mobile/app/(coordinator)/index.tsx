import { Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMobileAuth } from '../../src/context/AuthContext';
import { MobileBarChart, MobileKpiGrid } from '../../src/components/MobileCharts';
import { MobileBadge, MobileCard, MobileStateView, PrimaryButton, ScreenScroll } from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function CoordinatorDashboardScreen() {
  const { user, logout } = useMobileAuth();
  const qc = useQueryClient();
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
  const contestsQuery = useQuery({
    queryKey: ['mobile-coord-contests'],
    queryFn: () => mobileApiClient.listCoordinatorContests({ page: 1, limit: 20 }),
  });
  const invigilationQuery = useQuery({
    queryKey: ['mobile-coord-invigilation'],
    queryFn: () => mobileApiClient.listInvigilationSessions('coordinator', {}),
  });

  const reviewContestMutation = useMutation({
    mutationFn: (vars: { id: number; decision: 'APPROVED' | 'REJECTED'; version: number }) =>
      mobileApiClient.reviewCoordinatorContest(vars.id, vars.decision, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-coord-contests'] }),
  });

  const publishContestMutation = useMutation({
    mutationFn: (vars: { id: number; version: number }) =>
      mobileApiClient.publishCoordinatorContest(vars.id, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-coord-contests'] }),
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

      {(contestsQuery.data?.data ?? []).length > 0 && (
        <MobileCard title="Sunday Contests Review &amp; Publish">
          {contestsQuery.data?.data.map((c) => (
            <View key={c.id} style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, gap: 6 }}>
              <Text style={{ fontWeight: '600' }}>{c.title}</Text>
              <Text style={{ fontSize: 12, color: '#64748b' }}>
                {c.batchName} • {(c.easyCount ?? 0)}E+{c.mediumCount}M+{c.hardCount}H • {c.mcqCount ?? 0} MCQs
              </Text>
              <MobileBadge value={c.status} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                {c.status === 'PENDING_APPROVAL' && (
                  <>
                    <PrimaryButton
                      label="Approve"
                      onPress={() =>
                        reviewContestMutation.mutate({
                          id: c.id,
                          decision: 'APPROVED',
                          version: c.version,
                        })
                      }
                    />
                    <PrimaryButton
                      label="Reject"
                      variant="danger"
                      onPress={() =>
                        reviewContestMutation.mutate({
                          id: c.id,
                          decision: 'REJECTED',
                          version: c.version,
                        })
                      }
                    />
                  </>
                )}
                {c.status === 'APPROVED' && (
                  <PrimaryButton
                    label="Publish"
                    onPress={() => publishContestMutation.mutate({ id: c.id, version: c.version })}
                  />
                )}
              </View>
            </View>
          ))}
        </MobileCard>
      )}

      <MobileCard title="Invigilator Monitor (Assessments &amp; Contests)">
        {(invigilationQuery.data?.data ?? []).length > 0 ? (
          (invigilationQuery.data?.data ?? []).slice(0, 10).map((s) => (
            <View key={s.id} style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 6, gap: 4 }}>
              <Text style={{ fontWeight: '600', fontSize: 13 }}>
                {s.rollNumber} • {s.examTitle}
              </Text>
              <Text style={{ fontSize: 12, color: '#475569' }}>
                Camera: {s.cameraStatus} • Tab Switches: {s.tabSwitchCount} • Copy/Paste: {s.copyPasteCount}
              </Text>
              <MobileBadge value={s.flaggedForReview ? 'FLAGGED' : 'CLEAR'} />
            </View>
          ))
        ) : (
          <Text style={{ fontSize: 12, color: '#64748b' }}>No proctoring sessions logged yet.</Text>
        )}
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
