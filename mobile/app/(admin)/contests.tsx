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
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function AdminContestsScreen() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);

  const contestsQuery = useQuery({
    queryKey: ['mobile-admin-contests', page],
    queryFn: () => mobileApiClient.listAdminContests({ page, limit: 20 }),
  });

  const reviewContest = useMutation({
    mutationFn: (vars: { id: number; decision: 'APPROVED' | 'REJECTED'; version: number }) =>
      mobileApiClient.approveContest(vars.id, vars.decision, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-contests'] }),
  });

  const publishContest = useMutation({
    mutationFn: (vars: { id: number; version: number }) =>
      mobileApiClient.publishContest(vars.id, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-contests'] }),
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
      >
        {contestsQuery.data?.data.map((c) => (
          <MobileCard
            key={c.id}
            title={c.title}
            subtitle={`${c.batchName} • ${c.mediumCount}M + ${c.hardCount}H`}
          >
            <MobileBadge value={c.status} />
            <Text style={{ fontSize: 12, color: '#64748b' }}>
              {new Date(c.startTime).toLocaleDateString()} – {new Date(c.endTime).toLocaleDateString()}
            </Text>
            <View style={{ flexDirection: 'row', gap: 8 }}>
              {c.status === 'PENDING_APPROVAL' && (
                <>
                  <PrimaryButton
                    label="Approve"
                    onPress={() =>
                      reviewContest.mutate({ id: c.id, decision: 'APPROVED', version: c.version })
                    }
                  />
                  <PrimaryButton
                    label="Reject"
                    variant="danger"
                    onPress={() =>
                      reviewContest.mutate({ id: c.id, decision: 'REJECTED', version: c.version })
                    }
                  />
                </>
              )}
              {c.status === 'APPROVED' && (
                <PrimaryButton
                  label="Publish"
                  onPress={() => publishContest.mutate({ id: c.id, version: c.version })}
                />
              )}
            </View>
          </MobileCard>
        ))}
        <MobilePagination pagination={contestsQuery.data?.pagination} onPageChange={setPage} />
      </MobileStateView>
    </ScreenScroll>
  );
}
