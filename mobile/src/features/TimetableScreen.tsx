import React, { useMemo, useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BatchScheduleOverviewResponse } from '@nec-elite/shared-types';
import {
  MobileBadge,
  MobileCard,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../components/MobileUi';
import { mobileApiClient } from '../services/api';

export function TimetableScreen({ rolePrefix }: { rolePrefix: 'admin' | 'coordinator' }) {
  const qc = useQueryClient();
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(null);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [selectedDay, setSelectedDay] = useState(1);
  const [tab, setTab] = useState<
    'dayWise' | 'calendar' | 'assessments' | 'contests' | 'home' | 'history'
  >('dayWise');
  const [notice, setNotice] = useState<string | null>(null);

  const [swapDayB, setSwapDayB] = useState('2');
  const [swapReason, setSwapReason] = useState('');

  const [editingItemId, setEditingItemId] = useState<number | null>(null);
  const [editTitle, setEditTitle] = useState('');
  const [editTargetDay, setEditTargetDay] = useState('1');
  const [editReason, setEditReason] = useState('');

  const batchesQuery = useQuery({
    queryKey: ['mobile-batches', rolePrefix],
    queryFn: () => mobileApiClient.listBatches(rolePrefix, { page: 1, limit: 50 }),
  });

  const activeBatchId = selectedBatchId ?? batchesQuery.data?.data[0]?.id ?? null;

  const scheduleQuery = useQuery({
    queryKey: ['mobile-schedule-overview', rolePrefix, activeBatchId],
    enabled: Boolean(activeBatchId),
    queryFn: async () => {
      const res = await mobileApiClient.getBatchScheduleOverview(rolePrefix, activeBatchId!);
      return res.data as unknown as BatchScheduleOverviewResponse;
    },
  });

  const overview = scheduleQuery.data;
  const depts = overview?.batch.departments ?? [];
  const activeDeptId = selectedDeptId ?? depts[0]?.id ?? null;

  const workingDays = useMemo(
    () => (overview?.calendar ?? []).filter((c) => c.dayType === 'WORKING' && c.academicDayNumber),
    [overview],
  );
  const maxDay = workingDays.reduce((m, c) => Math.max(m, c.academicDayNumber ?? 1), 1);

  const dayCollegeItems = useMemo(
    () =>
      (overview?.collegeItems ?? []).filter(
        (i) =>
          i.academicDayNumber === selectedDay && (!activeDeptId || i.departmentId === activeDeptId),
      ),
    [overview, selectedDay, activeDeptId],
  );

  const dayHomePlan = useMemo(
    () =>
      (overview?.homePlans ?? []).find(
        (p) =>
          p.academicDayNumber === selectedDay && (!activeDeptId || p.departmentId === activeDeptId),
      ) ?? null,
    [overview, selectedDay, activeDeptId],
  );

  const invalidate = () => {
    void qc.invalidateQueries({ queryKey: ['mobile-schedule-overview', rolePrefix, activeBatchId] });
    void qc.invalidateQueries({ queryKey: ['mobile-batches', rolePrefix] });
  };

  const approvePublishMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.approveAndPublishBatchSchedule(rolePrefix, activeBatchId!, {
        approveContestsToo: true,
        activatePendingStudentsToo: true,
      }),
    onSuccess: (res) => {
      setNotice(
        `Published schedule! Contests: ${res.data.publishedContestsCount}, Activated students: ${res.data.activatedStudentsCount}.`,
      );
      invalidate();
    },
  });

  const swapMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.swapScheduleDays(rolePrefix, activeBatchId!, {
        departmentId: activeDeptId!,
        dayA: selectedDay,
        dayB: Number(swapDayB),
        reason: swapReason,
      }),
    onSuccess: () => {
      setNotice(`Swapped Day ${selectedDay} ↔ Day ${swapDayB}.`);
      setSwapReason('');
      invalidate();
    },
  });

  const editItemMutation = useMutation({
    mutationFn: async () => {
      if (!editingItemId) return;
      const orig = overview?.collegeItems.find((i) => i.id === editingItemId);
      const targetNum = Number(editTargetDay);
      if (orig && targetNum !== orig.academicDayNumber) {
        await mobileApiClient.moveCollegeScheduleItem(
          rolePrefix,
          editingItemId,
          targetNum,
          editReason,
        );
      }
      await mobileApiClient.editCollegeScheduleItem(rolePrefix, editingItemId, {
        title: editTitle,
        reason: editReason,
      });
    },
    onSuccess: () => {
      setEditingItemId(null);
      setEditReason('');
      setNotice('Activity updated and change history recorded.');
      invalidate();
    },
  });

  return (
    <ScreenScroll
      refreshing={scheduleQuery.isRefetching}
      onRefresh={() => void scheduleQuery.refetch()}
    >
      <MobileCard
        title="Schedule Management"
        subtitle={
          overview
            ? `Batch ${overview.batch.name} • ${overview.batch.startDate} → ${overview.batch.endDate ?? 'Auto'}`
            : undefined
        }
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {batchesQuery.data?.data.map((b) => (
            <PrimaryButton
              key={b.id}
              label={b.name}
              variant={activeBatchId === b.id ? 'primary' : 'secondary'}
              onPress={() => {
                setSelectedBatchId(b.id);
                setSelectedDeptId(null);
                setSelectedDay(1);
              }}
            />
          ))}
        </View>
        {depts.length > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {depts.map((d) => (
              <PrimaryButton
                key={d.id}
                label={d.code}
                variant={activeDeptId === d.id ? 'primary' : 'secondary'}
                onPress={() => setSelectedDeptId(d.id)}
              />
            ))}
          </View>
        )}
        {overview && (
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 }}>
            <MobileBadge value={overview.batch.scheduleApprovalStatus ?? 'NONE'} />
            <PrimaryButton
              label={approvePublishMutation.isPending ? 'Publishing...' : 'Approve & Publish Schedule'}
              onPress={() => approvePublishMutation.mutate()}
              disabled={approvePublishMutation.isPending}
            />
          </View>
        )}
        {notice && <Text style={{ color: '#047857', fontSize: 12 }}>{notice}</Text>}
      </MobileCard>

      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, marginBottom: 10 }}
        contentContainerStyle={{ gap: 6 }}
      >
        {(
          [
            ['dayWise', 'Day-Wise'],
            ['calendar', 'Calendar'],
            ['assessments', 'Assessments'],
            ['contests', 'Contests'],
            ['home', 'Home Plan'],
            ['history', 'History'],
          ] as const
        ).map(([k, lbl]) => (
          <PrimaryButton
            key={k}
            label={lbl}
            variant={tab === k ? 'primary' : 'secondary'}
            onPress={() => setTab(k)}
          />
        ))}
      </ScrollView>

      {overview && (
        <MobileStateView loading={scheduleQuery.isLoading} error={scheduleQuery.error} empty={false}>
          {tab === 'dayWise' && (
            <>
              <MobileCard title={`Day ${selectedDay} of ${maxDay}`}>
                <View style={{ flexDirection: 'row', gap: 8 }}>
                  <PrimaryButton
                    label="Prev Day"
                    variant="secondary"
                    disabled={selectedDay <= 1}
                    onPress={() => setSelectedDay((d) => Math.max(1, d - 1))}
                  />
                  <PrimaryButton
                    label="Next Day"
                    variant="secondary"
                    disabled={selectedDay >= maxDay}
                    onPress={() => setSelectedDay((d) => Math.min(maxDay, d + 1))}
                  />
                </View>
                <Text style={{ fontSize: 12, color: '#475569' }}>
                  Swap Day {selectedDay} with another academic day:
                </Text>
                <TextInput
                  style={styles.input}
                  placeholder="Target Day # (e.g. 2)"
                  value={swapDayB}
                  onChangeText={setSwapDayB}
                  keyboardType="number-pad"
                />
                <TextInput
                  style={styles.input}
                  placeholder="Reason for swapping days..."
                  value={swapReason}
                  onChangeText={setSwapReason}
                />
                <PrimaryButton
                  label="Swap Days"
                  variant="secondary"
                  disabled={!activeDeptId || swapReason.trim().length < 3}
                  onPress={() => swapMutation.mutate()}
                />
              </MobileCard>

              {editingItemId !== null && (
                <MobileCard title="Edit / Move Activity">
                  <TextInput
                    style={styles.input}
                    value={editTitle}
                    onChangeText={setEditTitle}
                    placeholder="Activity Title"
                  />
                  <TextInput
                    style={styles.input}
                    value={editTargetDay}
                    onChangeText={setEditTargetDay}
                    keyboardType="number-pad"
                    placeholder="Academic Day #"
                  />
                  <TextInput
                    style={styles.input}
                    value={editReason}
                    onChangeText={setEditReason}
                    placeholder="Change Reason (required)"
                  />
                  <View style={{ flexDirection: 'row', gap: 8 }}>
                    <PrimaryButton label="Cancel" variant="secondary" onPress={() => setEditingItemId(null)} />
                    <PrimaryButton
                      label="Save Change"
                      disabled={editReason.trim().length < 3}
                      onPress={() => editItemMutation.mutate()}
                    />
                  </View>
                </MobileCard>
              )}

              {dayCollegeItems.map((item) => (
                <MobileCard
                  key={item.id}
                  title={item.title}
                  subtitle={`${item.startTime && item.endTime ? `${item.startTime}–${item.endTime} (${item.durationMinutes}m)` : `${item.durationMinutes} min`} • ${item.itemType}`}
                >
                  {item.description && (
                    <Text style={{ fontSize: 12, color: '#475569' }}>{item.description}</Text>
                  )}
                  {item.details && (
                    <View style={{ backgroundColor: '#f8fafc', padding: 8, borderRadius: 6, gap: 3 }}>
                      {item.details.learningObjectives?.length > 0 && (
                        <Text style={{ fontSize: 11, color: '#1e3a8a' }}>
                          Objectives: {item.details.learningObjectives.join(' • ')}
                        </Text>
                      )}
                      {item.details.syllabusContext ? (
                        <Text style={{ fontSize: 11, color: '#334155' }}>
                          Syllabus Context: {item.details.syllabusContext}
                        </Text>
                      ) : null}
                      {item.details.expectedOutcome ? (
                        <Text style={{ fontSize: 11, color: '#047857' }}>
                          Expected Outcome: {item.details.expectedOutcome}
                        </Text>
                      ) : null}
                    </View>
                  )}
                  <PrimaryButton
                    label="Edit / Move"
                    variant="secondary"
                    onPress={() => {
                      setEditingItemId(item.id);
                      setEditTitle(item.title);
                      setEditTargetDay(String(item.academicDayNumber));
                    }}
                  />
                </MobileCard>
              ))}
            </>
          )}

          {tab === 'calendar' &&
            overview.calendar.slice(0, 60).map((c) => (
              <MobileCard
                key={c.id}
                title={`${c.calendarDate} (${c.dayType})`}
                subtitle={
                  c.academicDayNumber
                    ? `Academic Day ${c.academicDayNumber} • Week ${c.weekNumber}`
                    : `Non-Academic • Week ${c.weekNumber} • ${c.label ?? ''}`
                }
              >
                <MobileBadge value={c.dayType} />
              </MobileCard>
            ))}

          {tab === 'assessments' &&
            overview.assessments.map((a) => (
              <MobileCard
                key={a.id}
                title={a.title}
                subtitle={`Day ${a.academicDayNumber} (${a.scheduledDate}) • ${a.durationMinutes}m`}
              >
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <MobileBadge value={a.status} />
                  <MobileBadge value={a.validationStatus ?? 'VALID'} />
                </View>
              </MobileCard>
            ))}

          {tab === 'contests' &&
            overview.contests.map((c) => (
              <MobileCard
                key={c.id}
                title={c.title}
                subtitle={`Sunday ${new Date(c.startTime).toISOString().slice(0, 10)} • ${c.easyCount ?? 0}E+${c.mediumCount}M+${c.hardCount}H+${c.mcqCount ?? 0}Q`}
              >
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <MobileBadge value={c.status} />
                  <MobileBadge value={c.validationStatus ?? 'VALID'} />
                </View>
              </MobileCard>
            ))}

          {tab === 'home' && dayHomePlan && (
            <MobileCard
              title={`Day ${dayHomePlan.academicDayNumber} Home Study (${dayHomePlan.totalMinutes} min)`}
              subtitle={dayHomePlan.scheduledDate}
            >
              {dayHomePlan.tasks.map((t) => (
                <Text key={t.id} style={{ fontSize: 12, color: '#334155' }}>
                  • [{t.sourceTag}] {t.title} ({t.durationMinutes}m)
                </Text>
              ))}
            </MobileCard>
          )}

          {tab === 'history' &&
            (overview.changeHistory.length > 0 ? (
              overview.changeHistory.map((h) => (
                <MobileCard
                  key={h.id}
                  title={h.actionType}
                  subtitle={`${h.changedByName} • ${new Date(h.createdAt).toLocaleString()}`}
                >
                  <Text style={{ fontSize: 12, color: '#334155' }}>{h.reason}</Text>
                </MobileCard>
              ))
            ) : (
              <MobileCard title="Schedule Change History">
                <Text style={{ fontSize: 12, color: '#64748b' }}>
                  No schedule edits or swaps recorded yet.
                </Text>
              </MobileCard>
            ))}
        </MobileStateView>
      )}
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
