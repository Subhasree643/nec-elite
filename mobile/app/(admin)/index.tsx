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

      {notice && (
        <MobileCard title="Notification Settings Updated">
          <Text style={{ fontSize: 12, color: '#047857' }}>{notice}</Text>
        </MobileCard>
      )}

      <MobileStateView loading={dashQuery.isLoading} error={dashQuery.error}>
        <MobileKpiGrid
          items={[
            { label: 'Total Students', value: stats.totalStudents ?? 0 },
            { label: 'Coordinators', value: stats.totalCoordinators ?? 0 },
            { label: 'Active Batches', value: stats.totalBatches ?? 0 },
            { label: 'Submissions', value: stats.totalSubmissions ?? 0 },
          ]}
        />
      </MobileStateView>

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
