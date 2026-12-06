import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BatchDto, BatchEditImpactDto, DepartmentDto } from '@nec-elite/shared-types';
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
  const [editDept, setEditDept] = useState<{
    id: number;
    code: string;
    emailCode: string;
    name: string;
  } | null>(null);

  const [batchName, setBatchName] = useState('');
  const [academicYear, setAcademicYear] = useState('2026-2030');
  const [startDate, setStartDate] = useState(new Date().toISOString().slice(0, 10));
  const [endDate, setEndDate] = useState('');
  const [selectedDeptIds, setSelectedDeptIds] = useState<number[]>([]);

  const [editBatch, setEditBatch] = useState<{
    id: number;
    version: number;
    name: string;
    academicYear: string;
    startDate: string;
    endDate: string;
    timezone: string;
    dailyNotificationTime: string;
    includeSaturdays: boolean;
    departmentIds: number[];
    holidayDatesText: string;
  } | null>(null);
  const [impact, setImpact] = useState<BatchEditImpactDto | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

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

  const updateDept = useMutation({
    mutationFn: () =>
      mobileApiClient.updateDepartment(editDept!.id, {
        code: editDept!.code,
        emailCode: editDept!.emailCode || null,
        name: editDept!.name,
      }),
    onSuccess: () => {
      setEditDept(null);
      setNotice('Department updated.');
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
        timezone: 'Asia/Kolkata',
      }),
    onSuccess: () => {
      setBatchName('');
      setEndDate('');
      setSelectedDeptIds([]);
      setNotice('Batch created.');
      void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] });
    },
  });

  const toggleDept = (id: number) => {
    setSelectedDeptIds((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const parseDates = (raw: string) =>
    raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));

  const updateBatch = useMutation({
    mutationFn: (vars: { id: number; payload: Record<string, unknown> }) =>
      mobileApiClient.updateBatch(vars.id, vars.payload),
    onSuccess: () => {
      setEditBatch(null);
      setImpact(null);
      setNotice('Batch updated & calendar mappings recalculated safely.');
      void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] });
    },
  });

  const globalFutureMutation = useMutation({
    mutationFn: (allowFutureTasks: boolean) =>
      mobileApiClient.setGlobalFutureTasksVisibility(allowFutureTasks),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-batches'] }),
  });

  const openEdit = (b: BatchDto) => {
    setImpact(null);
    setEditBatch({
      id: b.id,
      version: b.version,
      name: b.name,
      academicYear: b.academicYear,
      startDate: b.startDate,
      endDate: b.endDate ?? '',
      timezone: b.timezone ?? 'Asia/Kolkata',
      dailyNotificationTime: b.dailyNotificationTime ?? '00:00',
      includeSaturdays: b.includeSaturdays ?? true,
      departmentIds: (b.departments ?? []).map((d) => d.id),
      holidayDatesText: '',
    });
  };

  const previewImpact = async () => {
    if (!editBatch) return;
    const res = await mobileApiClient.previewBatchEditImpact(editBatch.id, {
      startDate: editBatch.startDate,
      endDate: editBatch.endDate || null,
      includeSaturdays: editBatch.includeSaturdays,
      holidayDates: parseDates(editBatch.holidayDatesText),
    });
    setImpact(res.data);
  };

  return (
    <ScreenScroll refreshing={batchesQuery.isRefetching} onRefresh={() => void batchesQuery.refetch()}>
      {notice && (
        <MobileCard title="Update Notice">
          <Text style={{ fontSize: 12, color: '#047857' }}>{notice}</Text>
        </MobileCard>
      )}

      <MobileCard
        title="Student Next-Day Visibility (Global Setting)"
        subtitle="Under Auto-Date Lock, schedules advance automatically at 12:00 AM in batch timezone."
      >
        <View style={{ flexDirection: 'row', gap: 8, flexWrap: 'wrap' }}>
          <PrimaryButton
            label="Unlock Future (All)"
            onPress={() => globalFutureMutation.mutate(true)}
          />
          <PrimaryButton
            label="Auto-Date Lock (All)"
            variant="secondary"
            onPress={() => globalFutureMutation.mutate(false)}
          />
        </View>
      </MobileCard>

      <MobileCard title="Departments (Tap to Edit)">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {deptsQuery.data?.data.map((d: DepartmentDto) => (
            <PrimaryButton
              key={d.id}
              label={`${d.code}${d.emailCode ? ` [${d.emailCode}]` : ''} ✎`}
              variant="secondary"
              onPress={() =>
                setEditDept({
                  id: d.id,
                  code: d.code,
                  emailCode: d.emailCode ?? '',
                  name: d.name,
                })
              }
            />
          ))}
        </View>
        {editDept ? (
          <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8 }}>
            <TextInput
              style={styles.input}
              placeholder="Code"
              value={editDept.code}
              onChangeText={(v) => setEditDept({ ...editDept, code: v })}
            />
            <TextInput
              style={styles.input}
              placeholder="Email Code"
              value={editDept.emailCode}
              onChangeText={(v) => setEditDept({ ...editDept, emailCode: v })}
            />
            <TextInput
              style={styles.input}
              placeholder="Department Name"
              value={editDept.name}
              onChangeText={(v) => setEditDept({ ...editDept, name: v })}
            />
            <View style={{ flexDirection: 'row', gap: 8 }}>
              <PrimaryButton label="Save Dept" onPress={() => updateDept.mutate()} />
              <PrimaryButton label="Cancel" variant="secondary" onPress={() => setEditDept(null)} />
            </View>
          </View>
        ) : (
          <View style={{ gap: 6, borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8 }}>
            <TextInput
              style={styles.input}
              placeholder="New Dept Code (e.g. ECE)"
              value={deptCode}
              onChangeText={setDeptCode}
            />
            <TextInput
              style={styles.input}
              placeholder="Email Dept Code (e.g. 106, optional)"
              value={deptEmailCode}
              onChangeText={setDeptEmailCode}
            />
            <TextInput
              style={styles.input}
              placeholder="Department Name"
              value={deptName}
              onChangeText={setDeptName}
            />
            <PrimaryButton label="Add Department" onPress={() => createDept.mutate()} />
          </View>
        )}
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
          placeholder="Cohort Duration (e.g. 2026-2030)"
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

      {editBatch && (
        <MobileCard
          title={`Edit Batch: ${editBatch.name}`}
          subtitle="Modify dates, departments, notification time, or holidays safely"
        >
          <TextInput
            style={styles.input}
            placeholder="Batch Name"
            value={editBatch.name}
            onChangeText={(v) => setEditBatch({ ...editBatch, name: v })}
          />
          <TextInput
            style={styles.input}
            placeholder="Cohort Years (e.g. 2025-2029)"
            value={editBatch.academicYear}
            onChangeText={(v) => setEditBatch({ ...editBatch, academicYear: v })}
          />
          <TextInput
            style={styles.input}
            placeholder="Start Date (YYYY-MM-DD)"
            value={editBatch.startDate}
            onChangeText={(v) => setEditBatch({ ...editBatch, startDate: v })}
          />
          <TextInput
            style={styles.input}
            placeholder="End Date (YYYY-MM-DD)"
            value={editBatch.endDate}
            onChangeText={(v) => setEditBatch({ ...editBatch, endDate: v })}
          />
          <TextInput
            style={styles.input}
            placeholder="Daily Notification Time (HH:MM)"
            value={editBatch.dailyNotificationTime}
            onChangeText={(v) => setEditBatch({ ...editBatch, dailyNotificationTime: v })}
          />
          <TextInput
            style={styles.input}
            placeholder="Holidays (YYYY-MM-DD, comma-separated)"
            value={editBatch.holidayDatesText}
            onChangeText={(v) => setEditBatch({ ...editBatch, holidayDatesText: v })}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            <PrimaryButton
              label={editBatch.includeSaturdays ? 'Saturdays: Working ✓' : 'Saturdays: Off'}
              variant={editBatch.includeSaturdays ? 'primary' : 'secondary'}
              onPress={() =>
                setEditBatch({ ...editBatch, includeSaturdays: !editBatch.includeSaturdays })
              }
            />
          </View>
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {deptsQuery.data?.data.map((d) => {
              const sel = editBatch.departmentIds.includes(d.id);
              return (
                <PrimaryButton
                  key={d.id}
                  label={sel ? `✓ ${d.code}` : d.code}
                  variant={sel ? 'primary' : 'secondary'}
                  onPress={() =>
                    setEditBatch({
                      ...editBatch,
                      departmentIds: sel
                        ? editBatch.departmentIds.filter((x) => x !== d.id)
                        : [...editBatch.departmentIds, d.id],
                    })
                  }
                />
              );
            })}
          </View>
          {impact && (
            <Text style={{ fontSize: 12, color: '#1e3a8a', backgroundColor: '#eff6ff', padding: 8 }}>
              Impact: {impact.calendarDaysCount} days • {impact.affectedUpcomingAssessmentsCount}{' '}
              upcoming assessments updated • {impact.preservedCompletedAssessmentsCount} completed
              assessments &amp; {impact.preservedStartedOrCompletedContestsCount} active contests preserved.
            </Text>
          )}
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
            <PrimaryButton
              label="Preview Impact"
              variant="secondary"
              onPress={() => void previewImpact()}
            />
            <PrimaryButton
              label={updateBatch.isPending ? 'Saving...' : 'Save Changes'}
              onPress={() =>
                updateBatch.mutate({
                  id: editBatch.id,
                  payload: {
                    version: editBatch.version,
                    name: editBatch.name,
                    academicYear: editBatch.academicYear,
                    startDate: editBatch.startDate,
                    endDate: editBatch.endDate || null,
                    timezone: editBatch.timezone,
                    dailyNotificationTime: editBatch.dailyNotificationTime,
                    includeSaturdays: editBatch.includeSaturdays,
                    departmentIds: editBatch.departmentIds,
                    holidayDates: parseDates(editBatch.holidayDatesText),
                  },
                })
              }
            />
            <PrimaryButton
              label="Cancel"
              variant="secondary"
              onPress={() => setEditBatch(null)}
            />
          </View>
        </MobileCard>
      )}

      <MobileStateView
        loading={batchesQuery.isLoading}
        error={batchesQuery.error}
        empty={batchesQuery.data?.data.length === 0}
      >
        {batchesQuery.data?.data.map((b) => (
          <MobileCard
            key={b.id}
            title={`${b.name} (Cohort ${b.academicYear})`}
            subtitle={`${b.departmentCode} • ${b.startDate} → ${b.endDate ?? 'Auto'} • ${b.studentCount} students`}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                <MobileBadge value={b.status} />
                <MobileBadge value={b.scheduleApprovalStatus ?? 'NONE'} />
              </View>
              <Text style={{ fontWeight: '700', fontSize: 12 }}>
                Live: Day {b.currentAcademicDay} • Notify {b.dailyNotificationTime ?? '00:00'}
              </Text>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              <PrimaryButton label="Edit Batch" onPress={() => openEdit(b)} />
              <PrimaryButton
                label={b.allowFutureTasks ? 'Future: Visible' : 'Auto-Date Locked'}
                variant={b.allowFutureTasks ? 'primary' : 'secondary'}
                onPress={() =>
                  updateBatch.mutate({
                    id: b.id,
                    payload: {
                      version: b.version,
                      allowFutureTasks: !b.allowFutureTasks,
                    },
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
