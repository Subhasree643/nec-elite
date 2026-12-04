import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../components/MobileUi';
import { mobileApiClient } from '../services/api';

export function NotificationsScreen() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);

  const notifQuery = useQuery({
    queryKey: ['mobile-notifications', page],
    queryFn: () => mobileApiClient.listNotifications({ page, limit: 20 }),
  });

  const markReadMutation = useMutation({
    mutationFn: (id: number) => mobileApiClient.markNotificationRead(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-notifications'] }),
  });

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
        {notifQuery.data?.data.map((n) => (
          <MobileCard key={n.id} title={n.title} subtitle={n.message}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <MobileBadge value={n.isRead ? 'READ' : n.category} />
              {!n.isRead && (
                <PrimaryButton
                  label="Mark Read"
                  variant="secondary"
                  onPress={() => markReadMutation.mutate(n.id)}
                />
              )}
            </View>
          </MobileCard>
        ))}
        <MobilePagination pagination={notifQuery.data?.pagination} onPageChange={setPage} />
      </MobileStateView>
    </ScreenScroll>
  );
}
