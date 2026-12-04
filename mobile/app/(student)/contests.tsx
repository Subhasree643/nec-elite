import React, { useState } from 'react';
import { Text } from 'react-native';
import { useRouter } from 'expo-router';
import { useQuery } from '@tanstack/react-query';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function StudentContestsScreen() {
  const router = useRouter();
  const [page, setPage] = useState(1);

  const contestsQuery = useQuery({
    queryKey: ['mobile-student-contests', page],
    queryFn: () => mobileApiClient.listStudentContests({ page, limit: 20 }),
  });

  return (
    <ScreenScroll
      refreshing={contestsQuery.isRefetching}
      onRefresh={() => void contestsQuery.refetch()}
    >
      <MobileStateView
        loading={contestsQuery.isLoading}
        error={contestsQuery.error}
        empty={contestsQuery.data?.data.length === 0}
        emptyMessage="No published contests available for your batch."
      >
        {contestsQuery.data?.data.map((c) => (
          <MobileCard
            key={c.id}
            title={c.title}
            subtitle={`${c.mediumCount} Medium + ${c.hardCount} Hard`}
          >
            <MobileBadge value={c.status} />
            <Text style={{ fontSize: 12, color: '#64748b' }}>
              Ends: {new Date(c.endTime).toLocaleString()}
            </Text>
            <PrimaryButton
              label="Open Coding Editor"
              onPress={() =>
                router.push({
                  pathname: '/(student)/contest-ide',
                  params: { contestId: String(c.id) },
                })
              }
            />
          </MobileCard>
        ))}
        <MobilePagination pagination={contestsQuery.data?.pagination} onPageChange={setPage} />
      </MobileStateView>
    </ScreenScroll>
  );
}
