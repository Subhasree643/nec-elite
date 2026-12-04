import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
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
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editVersion, setEditVersion] = useState(1);
  const [newTitle, setNewTitle] = useState('');
  const [reason, setReason] = useState('');

  const batchesQuery = useQuery({
    queryKey: ['mobile-batches', rolePrefix],
    queryFn: () => mobileApiClient.listBatches(rolePrefix, { page: 1, limit: 50 }),
  });

  const activeBatchId = selectedBatchId ?? batchesQuery.data?.data[0]?.id ?? null;

  const timetableQuery = useQuery({
    queryKey: ['mobile-timetable', rolePrefix, activeBatchId],
    enabled: Boolean(activeBatchId),
    queryFn: () => mobileApiClient.listTimetable(rolePrefix, activeBatchId!),
  });

  const historyQuery = useQuery({
    queryKey: ['mobile-schedule-history', rolePrefix, activeBatchId],
    enabled: Boolean(activeBatchId),
    queryFn: () =>
      mobileApiClient.listScheduleHistory(rolePrefix, {
        batchId: activeBatchId!,
        page: 1,
        limit: 10,
      }),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.updateTimetableEntry(rolePrefix, editingId!, {
        title: newTitle,
        reason,
        version: editVersion,
      }),
    onSuccess: () => {
      setEditingId(null);
      setReason('');
      void qc.invalidateQueries({ queryKey: ['mobile-timetable'] });
    },
  });

  return (
    <ScreenScroll
      refreshing={timetableQuery.isRefetching}
      onRefresh={() => void timetableQuery.refetch()}
    >
      <MobileCard title="Batch Timetable">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {batchesQuery.data?.data.map((b) => (
            <PrimaryButton
              key={b.id}
              label={b.name}
              variant={activeBatchId === b.id ? 'primary' : 'secondary'}
              onPress={() => setSelectedBatchId(b.id)}
            />
          ))}
        </View>
      </MobileCard>

      {editingId !== null && (
        <MobileCard title="Reschedule (Mandatory Reason)">
          <TextInput
            style={styles.input}
            value={newTitle}
            onChangeText={setNewTitle}
            placeholder="Session title"
          />
          <TextInput
            style={styles.input}
            value={reason}
            onChangeText={setReason}
            placeholder="Mandatory reason (notifies batch students)"
          />
          <View style={{ flexDirection: 'row', gap: 8 }}>
            <PrimaryButton label="Cancel" variant="secondary" onPress={() => setEditingId(null)} />
            <PrimaryButton
              label="Save & Notify"
              onPress={() => updateMutation.mutate()}
              disabled={reason.trim().length < 5}
            />
          </View>
        </MobileCard>
      )}

      <MobileStateView
        loading={timetableQuery.isLoading}
        error={timetableQuery.error}
        empty={timetableQuery.data?.data.length === 0}
      >
        {timetableQuery.data?.data.map((entry) => (
          <MobileCard
            key={entry.id}
            title={`Academic Day ${entry.academicDayNumber}: ${entry.title}`}
            subtitle={`${entry.scheduledDate} • v${entry.version}`}
          >
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <MobileBadge value={entry.isLocked ? 'LOCKED' : 'ACTIVE'} />
              <PrimaryButton
                label="Edit"
                variant="secondary"
                onPress={() => {
                  setEditingId(entry.id);
                  setNewTitle(entry.title);
                  setEditVersion(entry.version);
                }}
              />
            </View>
          </MobileCard>
        ))}
      </MobileStateView>

      <MobileCard title="Schedule Change History">
        {historyQuery.data?.data.length ? (
          historyQuery.data.data.map((h) => (
            <Text key={h.id} style={{ fontSize: 12, color: '#334155' }}>
              • Day {h.academicDayNumber} ({h.changedByName}): {h.reason}
            </Text>
          ))
        ) : (
          <Text style={{ fontSize: 12, color: '#64748b' }}>No schedule modifications recorded.</Text>
        )}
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
