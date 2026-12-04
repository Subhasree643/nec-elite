import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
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

export default function AdminBatchesScreen() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [deptCode, setDeptCode] = useState('');
  const [deptName, setDeptName] = useState('');

  const batchesQuery = useQuery({
    queryKey: ['mobile-admin-batches', page],
    queryFn: () => mobileApiClient.listBatches('admin', { page, limit: 20 }),
  });

  const createDept = useMutation({
    mutationFn: () => mobileApiClient.createDepartment({ code: deptCode, name: deptName }),
    onSuccess: () => {
      setDeptCode('');
      setDeptName('');
      void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] });
    },
  });

  const updateBatch = useMutation({
    mutationFn: (vars: {
      id: number;
      version: number;
      currentAcademicDay?: number;
      allowFutureTasks?: boolean;
    }) =>
      mobileApiClient.updateBatch(vars.id, {
        version: vars.version,
        currentAcademicDay: vars.currentAcademicDay,
        allowFutureTasks: vars.allowFutureTasks,
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] }),
  });

  const globalFutureMutation = useMutation({
    mutationFn: (allowFutureTasks: boolean) =>
      mobileApiClient.setGlobalFutureTasksVisibility(allowFutureTasks),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] }),
  });

  return (
    <ScreenScroll refreshing={batchesQuery.isRefetching} onRefresh={() => void batchesQuery.refetch()}>
      <MobileCard
        title="Student Future Tasks (Global Setting)"
        subtitle="Lock to show only past & current day tasks, or enable to let students view future days."
      >
        <View style={{ flexDirection: 'row', gap: 8 }}>
          <PrimaryButton
            label="Unlock Future (All)"
            onPress={() => globalFutureMutation.mutate(true)}
          />
          <PrimaryButton
            label="Lock Future (All)"
            variant="secondary"
            onPress={() => globalFutureMutation.mutate(false)}
          />
        </View>
      </MobileCard>

      <MobileCard title="Quick Add Department">
        <TextInput
          style={styles.input}
          placeholder="Code (e.g. CSE)"
          value={deptCode}
          onChangeText={setDeptCode}
        />
        <TextInput
          style={styles.input}
          placeholder="Department Name"
          value={deptName}
          onChangeText={setDeptName}
        />
        <PrimaryButton label="Create Department" onPress={() => createDept.mutate()} />
      </MobileCard>

      <MobileStateView
        loading={batchesQuery.isLoading}
        error={batchesQuery.error}
        empty={batchesQuery.data?.data.length === 0}
      >
        {batchesQuery.data?.data.map((b) => (
          <MobileCard
            key={b.id}
            title={b.name}
            subtitle={`${b.departmentCode} • ${b.academicYear} • ${b.studentCount} students`}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <MobileBadge value={b.status} />
              <Text style={{ fontWeight: '700' }}>Current: Day {b.currentAcademicDay}</Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <PrimaryButton
                label="Day -1"
                variant="secondary"
                disabled={b.currentAcademicDay <= 1}
                onPress={() =>
                  updateBatch.mutate({
                    id: b.id,
                    version: b.version,
                    currentAcademicDay: b.currentAcademicDay - 1,
                  })
                }
              />
              <PrimaryButton
                label="Day +1"
                variant="secondary"
                onPress={() =>
                  updateBatch.mutate({
                    id: b.id,
                    version: b.version,
                    currentAcademicDay: b.currentAcademicDay + 1,
                  })
                }
              />
              <PrimaryButton
                label={b.allowFutureTasks ? 'Future: Visible' : 'Future: Locked'}
                variant={b.allowFutureTasks ? 'primary' : 'secondary'}
                onPress={() =>
                  updateBatch.mutate({
                    id: b.id,
                    version: b.version,
                    allowFutureTasks: !b.allowFutureTasks,
                  })
                }
              />
            </View>
          </MobileCard>
        ))}
        <MobilePagination pagination={batchesQuery.data?.pagination} onPageChange={setPage} />
      </MobileStateView>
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
