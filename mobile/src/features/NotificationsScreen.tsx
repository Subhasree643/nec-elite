import React, { useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ROLES } from '@nec-elite/constants';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../components/MobileUi';
import { useMobileAuth } from '../context/AuthContext';
import { mobileApiClient } from '../services/api';

export function NotificationsScreen() {
  const qc = useQueryClient();
  const router = useRouter();
  const { user } = useMobileAuth();
  const [page, setPage] = useState(1);

  const notifQuery = useQuery({
    queryKey: ['mobile-notifications', page],
    queryFn: () => mobileApiClient.listNotifications({ page, limit: 20 }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: number) => mobileApiClient.markNotificationRead(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-notifications'] }),
  });

  const openTarget = (n: {
    id: number;
    isRead: boolean;
    category: string;
    referenceId?: number | null;
    targetPath?: string | null;
  }) => {
    if (!n.isRead) markReadMutation.mutate(n.id);
    if (user?.role !== ROLES.STUDENT) return;

    if (n.category.startsWith('CONTEST') && n.referenceId) {
      router.push({
        pathname: '/(student)/contest-ide',
        params: { contestId: String(n.referenceId) },
      });
    } else if (n.category.startsWith('CONTEST') || n.category.startsWith('ASSESSMENT')) {
      router.push('/(student)/contests');
    } else if (n.category === 'DAILY_TASK_REMINDER' || n.category === 'MASTER_TIMETABLE') {
      router.push('/(student)/roadmap');
    }
  };

  return (
    <ScreenScroll
      refreshing={notifQuery.isRefetching}
      onRefresh={() => void notifQuery.refetch()}
    >
      <MobileStateView
        loading={notifQuery.isLoading}
        error={notifQuery.error}
        empty={notifQuery.data?.data.length === 0}
        emptyMessage="No notifications yet."
      >
        {notifQuery.data?.data.map((n) => {
          const canNav =
            user?.role === ROLES.STUDENT &&
            (n.category.startsWith('CONTEST') ||
              n.category.startsWith('ASSESSMENT') ||
              n.category === 'DAILY_TASK_REMINDER' ||
              n.category === 'MASTER_TIMETABLE');
          return (
            <MobileCard key={n.id} title={n.title} subtitle={n.message}>
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <MobileBadge value={n.isRead ? 'READ' : n.category} />
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  {canNav && (
                    <PrimaryButton
                      label={n.category.startsWith('CONTEST') ? 'Open Contest' : 'Open'}
                      onPress={() => openTarget(n)}
                    />
                  )}
                  {!n.isRead && (
                    <PrimaryButton
                      label="Mark Read"
                      variant="secondary"
                      onPress={() => markReadMutation.mutate(n.id)}
                    />
                  )}
                </View>
              </View>
            </MobileCard>
          );
        })}
        <MobilePagination pagination={notifQuery.data?.pagination} onPageChange={setPage} />
      </MobileStateView>
    </ScreenScroll>
  );
}
