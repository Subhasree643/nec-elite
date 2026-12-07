import React, { useEffect, useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMobileAuth } from '../../src/context/AuthContext';
import { MobileBarChart, MobileKpiGrid } from '../../src/components/MobileCharts';
import { MobileCard, MobileStateView, PrimaryButton, ScreenScroll } from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function AdminDashboardScreen() {
  const { user, logout } = useMobileAuth();
  const qc = useQueryClient();
  const [notifTime, setNotifTime] = useState('00:00');
  const [notifTz, setNotifTz] = useState('Asia/Kolkata');
  const [notice, setNotice] = useState<string | null>(null);
  const [selectedBatchId, setSelectedBatchId] = useState<number | undefined>();

  const dashQuery = useQuery({
    queryKey: ['mobile-admin-dash', selectedBatchId ?? 'ALL'],
    queryFn: () => mobileApiClient.getAdminDashboard(selectedBatchId),
  });

  const batchesQuery = useQuery({
    queryKey: ['mobile-admin-batches-chart'],
    queryFn: () => mobileApiClient.listBatches('admin', { page: 1, limit: 20 }),
  });

  const reportsQuery = useQuery({
    queryKey: ['mobile-admin-reports', selectedBatchId ?? 'ALL'],
    queryFn: () => mobileApiClient.getBatchReports('admin', selectedBatchId),
  });

  const settingsQuery = useQuery({
    queryKey: ['mobile-admin-notif-settings'],
    queryFn: () => mobileApiClient.getNotificationSettings(),
  });

  useEffect(() => {
    if (settingsQuery.data?.data) {
      setNotifTime(settingsQuery.data.data.dailyNotificationTime);
      setNotifTz(settingsQuery.data.data.defaultTimezone);
    }
  }, [settingsQuery.data]);

  const saveNotifMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.updateNotificationSettings({
        dailyNotificationTime: notifTime.trim(),
        timezone: notifTz.trim() || 'Asia/Kolkata',
      }),
    onSuccess: (res) => {
      setNotice(`Daily notification time saved: ${res.data.dailyNotificationTime} (${res.data.defaultTimezone})`);
      void qc.invalidateQueries({ queryKey: ['mobile-admin-notif-settings'] });
      void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] });
    },
  });

  const sweepMutation = useMutation({
    mutationFn: () => mobileApiClient.runDailyNotificationsJob(),
    onSuccess: (res) =>
      setNotice(`Dispatched ${res.data.sentNotifications} notification(s) to ${res.data.recipientsCount} recipient(s).`),
  });

  const stats = dashQuery.data?.data;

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
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          <PrimaryButton
            label="All Batches"
            variant={selectedBatchId === undefined ? 'primary' : 'secondary'}
            onPress={() => setSelectedBatchId(undefined)}
          />
          {(batchesQuery.data?.data ?? []).map((b) => (
            <PrimaryButton
              key={b.id}
              label={b.name}
              variant={selectedBatchId === b.id ? 'primary' : 'secondary'}
              onPress={() => setSelectedBatchId(b.id)}
            />
          ))}
        </View>
        <PrimaryButton label="Sign Out" variant="secondary" onPress={() => void logout()} />
      </MobileCard>

      {notice && (
        <MobileCard title="Notification Settings Updated">
          <Text style={{ fontSize: 12, color: '#047857' }}>{notice}</Text>
        </MobileCard>
      )}

      <MobileStateView loading={dashQuery.isLoading} error={dashQuery.error}>
        <MobileKpiGrid
          items={[
            { label: 'Students (Active)', value: `${stats?.studentsActive ?? 0}/${stats?.students ?? 0}` },
            { label: 'Pending / Inactive', value: `${stats?.studentsPending ?? 0}/${stats?.studentsInactive ?? 0}` },
            { label: 'Coordinators (Act)', value: `${stats?.coordinatorsActive ?? 0}/${stats?.coordinators ?? 0}` },
            { label: 'Today Activities', value: stats?.todayScheduledActivities ?? 0 },
            { label: 'Pending Approvals', value: stats?.pendingScheduleApprovals ?? 0 },
            { label: 'Assess Avg %', value: `${stats?.assessmentPerformanceSummary?.averagePercentScore ?? 0}%` },
          ]}
        />
      </MobileStateView>

      {(stats?.departmentDistribution?.length ?? 0) > 0 && (
        <MobileCard title="Department-Wise Student Distribution">
          <MobileBarChart
            barColor="#7c3aed"
            data={(stats?.departmentDistribution ?? []).map((d) => ({
              label: d.departmentCode,
              value: d.studentCount,
            }))}
          />
        </MobileCard>
      )}

      {(stats?.weeklyContestStatuses?.length ?? 0) > 0 && (
        <MobileCard title="Weekly Contest Status">
          {stats!.weeklyContestStatuses.map((c) => (
            <Text key={c.id} style={{ fontSize: 12 }}>
              • {c.title} ({c.batchName}) — {c.status} • {c.participantsCount} participants
            </Text>
          ))}
        </MobileCard>
      )}

      <MobileCard
        title="Configurable Daily Notification Time"
        subtitle="Runs automatically at this time in each batch timezone (default Asia/Kolkata)"
      >
        <TextInput
          style={styles.input}
          placeholder="HH:MM (24h, e.g. 00:00 or 07:00)"
          value={notifTime}
          onChangeText={setNotifTime}
        />
        <TextInput
          style={styles.input}
          placeholder="Timezone (e.g. Asia/Kolkata)"
          value={notifTz}
          onChangeText={setNotifTz}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <PrimaryButton
            label={saveNotifMutation.isPending ? 'Saving...' : 'Save Time'}
            onPress={() => saveNotifMutation.mutate()}
          />
          <PrimaryButton
            label="Run Check Now"
            variant="secondary"
            onPress={() => sweepMutation.mutate()}
          />
        </View>
      </MobileCard>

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

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#fff',
  },
});
