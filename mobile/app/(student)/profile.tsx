import React, { useState } from 'react';
import { Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import { useMobileAuth } from '../../src/context/AuthContext';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function StudentProfileScreen() {
  const { user, logout } = useMobileAuth();
  const [page, setPage] = useState(1);

  const subsQuery = useQuery({
    queryKey: ['mobile-student-submissions', page],
    queryFn: () => mobileApiClient.listStudentSubmissions({ page, limit: 10 }),
  });

  return (
    <ScreenScroll refreshing={subsQuery.isRefetching} onRefresh={() => void subsQuery.refetch()}>
      <MobileCard title={user?.fullName ?? 'Student'} subtitle={user?.email}>
        <Text>Roll Number: {user?.rollNumber ?? '—'}</Text>
        <PrimaryButton label="Sign Out" variant="secondary" onPress={() => void logout()} />
      </MobileCard>

      <MobileCard title="Submission History">
        {subsQuery.data?.data.map((s) => (
          <View
            key={s.id}
            style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, gap: 4 }}
          >
            <Text style={{ fontWeight: '600' }}>{s.questionTitle}</Text>
            <MobileBadge value={s.verdict} />
            <Text style={{ fontSize: 12, color: '#64748b' }}>
              {s.language} • Score {s.score} ({s.passedTestCases}/{s.totalTestCases})
            </Text>
          </View>
        ))}
        <MobilePagination pagination={subsQuery.data?.pagination} onPageChange={setPage} />
      </MobileCard>
    </ScreenScroll>
  );
}
