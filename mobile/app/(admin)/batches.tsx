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
  const [deptEmailCode, setDeptEmailCode] = useState('');
  const [deptName, setDeptName] = useState('');
  const [batchName, setBatchName] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2027');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [selectedDeptIds, setSelectedDeptIds] = useState<number[]>([]);

  const deptsQuery = useQuery({
    queryKey: ['mobile-admin-departments'],
    queryFn: () => mobileApiClient.listDepartments({ page: 1, limit: 100 }),
  });

  const batchesQuery = useQuery({
    queryKey: ['mobile-admin-batches', page],
    queryFn: () => mobileApiClient.listBatches('admin', { page, limit: 20 }),
  });

  const createDept = useMutation({
    mutationFn: () =>
      mobileApiClient.createDepartment({
        code: deptCode,
        emailCode: deptEmailCode || null,
        name: deptName,
      }),
    onSuccess: () => {
      setDeptCode('');
      setDeptEmailCode('');
      setDeptName('');
      void qc.invalidateQueries({ queryKey: ['mobile-admin-departments'] });
      void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] });
    },
  });

  const createBatch = useMutation({
    mutationFn: () =>
      mobileApiClient.createBatch({
        departmentIds: selectedDeptIds,
        name: batchName,
        academicYear,
        startDate,
        endDate: endDate || null,
      }),
    onSuccess: () => {
      setBatchName('');
      setEndDate('');
      setSelectedDeptIds([]);
      void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] });
    },
  });

  const toggleDept = (id: number) => {
    setSelectedDeptIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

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
          placeholder="Email Dept Code (e.g. 104, optional)"
          value={deptEmailCode}
          onChangeText={setDeptEmailCode}
        />
        <TextInput
          style={styles.input}
          placeholder="Department Name"
          value={deptName}
          onChangeText={setDeptName}
        />
        <PrimaryButton label="Create Department" onPress={() => createDept.mutate()} />
      </MobileCard>

      <MobileCard title="Create Batch (Multi-Department)">
        <TextInput
          style={styles.input}
          placeholder="Batch Name (e.g. 2026, 2027)"
          value={batchName}
          onChangeText={setBatchName}
        />
        <TextInput
          style={styles.input}
          placeholder="Academic Year (e.g. 2026-2027)"
          value={academicYear}
          onChangeText={setAcademicYear}
        />
        <TextInput
          style={styles.input}
          placeholder="Start Date (YYYY-MM-DD)"
          value={startDate}
          onChangeText={setStartDate}
        />
        <TextInput
          style={styles.input}
          placeholder="End Date (YYYY-MM-DD, optional)"
          value={endDate}
          onChangeText={setEndDate}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {deptsQuery.data?.data.map((d) => {
            const active = selectedDeptIds.includes(d.id);
            return (
              <PrimaryButton
                key={d.id}
                label={active ? `✓ ${d.code}` : d.code}
                variant={active ? 'primary' : 'secondary'}
                onPress={() => toggleDept(d.id)}
              />
            );
          })}
        </View>
        <PrimaryButton
          label={createBatch.isPending ? 'Creating...' : 'Create Batch'}
          disabled={!batchName.trim() || selectedDeptIds.length === 0 || createBatch.isPending}
          onPress={() => createBatch.mutate()}
        />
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
            subtitle={`${b.departmentCode} • ${b.startDate} → ${b.endDate ?? 'Auto'} • ${b.studentCount} students`}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <MobileBadge value={b.status} />
                <MobileBadge value={b.scheduleApprovalStatus ?? 'NONE'} />
              </View>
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
