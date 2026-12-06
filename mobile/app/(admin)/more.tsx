import React, { useState } from 'react';
import { Alert, Platform, ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MobileBadge,
  MobileCard,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { ExcelImportScreen } from '../../src/features/ExcelImportScreen';
import { TimetableScreen } from '../../src/features/TimetableScreen';
import { mobileApiClient } from '../../src/services/api';

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0 min';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  if (hrs > 0) return `${hrs}h ${mins}m`;
  return `${Math.max(1, mins)}m`;
}

function toFriendlySectionName(rawPath: string): string {
  if (rawPath.includes('/roadmap')) return 'Schedule & Home Plan';
  if (rawPath.includes('/assessments')) return 'Assessments';
  if (rawPath.includes('/contests')) return 'Weekly Contests';
  if (rawPath.includes('/analytics')) return 'Analytics';
  if (rawPath.includes('/submissions')) return 'Submissions';
  if (rawPath.includes('/notifications')) return 'Notifications';
  if (rawPath.includes('/profile')) return 'Profile';
  return 'Dashboard';
}

export default function AdminToolsScreen() {
  const qc = useQueryClient();
  const [section, setSection] = useState<
    'import' | 'timetable' | 'coordinators' | 'activity' | 'invigilation'
  >('import');

  const [coordForm, setCoordForm] = useState({ fullName: '', email: '', password: '' });
  const [coordNotice, setCoordNotice] = useState<string | null>(null);
  const [editingCoord, setEditingCoord] = useState<{
    id: number;
    fullName: string;
    batchIds: number[];
  } | null>(null);
  const [expandedSessionId, setExpandedSessionId] = useState<number | null>(null);
  const [activitySearch, setActivitySearch] = useState('');
  const [exportMsg, setExportMsg] = useState<string | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['mobile-admin-batches-lookup'],
    enabled: section === 'coordinators',
    queryFn: () => mobileApiClient.listBatches('admin', { page: 1, limit: 100 }),
  });

  const coordsQuery = useQuery({
    queryKey: ['mobile-admin-coordinators'],
    enabled: section === 'coordinators',
    queryFn: () => mobileApiClient.listCoordinators({ page: 1, limit: 20 }),
  });

  const activityQuery = useQuery({
    queryKey: ['mobile-admin-login-activity', activitySearch],
    enabled: section === 'activity',
    queryFn: () =>
      mobileApiClient.listAdminLoginActivity({ search: activitySearch.trim() || undefined }),
  });

  const invigilationQuery = useQuery({
    queryKey: ['mobile-admin-invigilation'],
    enabled: section === 'invigilation',
    queryFn: () => mobileApiClient.listInvigilationSessions('admin', {}),
  });

  const createCoordMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.createCoordinator({
        fullName: coordForm.fullName,
        email: coordForm.email,
        password: coordForm.password,
        batchIds: [],
      }),
    onSuccess: () => {
      setCoordForm({ fullName: '', email: '', password: '' });
      setCoordNotice('Coordinator created.');
      void qc.invalidateQueries({ queryKey: ['mobile-admin-coordinators'] });
    },
  });

  const coordStatusMutation = useMutation({
    mutationFn: (vars: { id: number; status: 'ACTIVE' | 'INACTIVE' }) =>
      mobileApiClient.updateCoordinatorStatus(vars.id, vars.status),
    onSuccess: (_res, vars) => {
      setCoordNotice(
        `Coordinator ${vars.status === 'ACTIVE' ? 'activated' : 'deactivated (active sessions invalidated)'}.`,
      );
      void qc.invalidateQueries({ queryKey: ['mobile-admin-coordinators'] });
    },
  });

  const saveCoordBatchesMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.updateCoordinator(editingCoord!.id, {
        fullName: editingCoord!.fullName,
        batchIds: editingCoord!.batchIds,
      }),
    onSuccess: () => {
      setEditingCoord(null);
      setCoordNotice('Coordinator batch assignments updated.');
      void qc.invalidateQueries({ queryKey: ['mobile-admin-coordinators'] });
    },
  });

  const handleExportActivity = async () => {
    setExportMsg(null);
    try {
      const blob = await mobileApiClient.downloadLoginActivityExcel({
        search: activitySearch.trim() || undefined,
      });
      if (Platform.OS === 'web' && typeof URL !== 'undefined') {
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `student-login-activity-48h.xlsx`;
        a.click();
        URL.revokeObjectURL(url);
        setExportMsg('Downloaded student-login-activity-48h.xlsx');
      } else {
        setExportMsg(`Exported ${(blob.size / 1024).toFixed(1)} KB Excel report successfully.`);
      }
    } catch (err) {
      setExportMsg(err instanceof Error ? err.message : 'Export failed');
    }
  };

  const confirmCoordStatus = (id: number, name: string, nextStatus: 'ACTIVE' | 'INACTIVE') => {
    Alert.alert(
      nextStatus === 'ACTIVE' ? 'Activate Coordinator' : 'Deactivate Coordinator',
      nextStatus === 'ACTIVE'
        ? `Restore login & assignments for ${name}?`
        : `Deactivate ${name}? Active sessions will be invalidated while assignments remain preserved.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate',
          style: nextStatus === 'ACTIVE' ? 'default' : 'destructive',
          onPress: () => coordStatusMutation.mutate({ id, status: nextStatus }),
        },
      ],
    );
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#f4f6fb' }}>
      <ScrollView
        horizontal
        showsHorizontalScrollIndicator={false}
        style={{ flexGrow: 0, paddingHorizontal: 12, paddingVertical: 10 }}
        contentContainerStyle={{ gap: 8 }}
      >
        <PrimaryButton
          label="Excel Import"
          variant={section === 'import' ? 'primary' : 'secondary'}
          onPress={() => setSection('import')}
        />
        <PrimaryButton
          label="Schedule Mgmt"
          variant={section === 'timetable' ? 'primary' : 'secondary'}
          onPress={() => setSection('timetable')}
        />
        <PrimaryButton
          label="Coordinators"
          variant={section === 'coordinators' ? 'primary' : 'secondary'}
          onPress={() => setSection('coordinators')}
        />
        <PrimaryButton
          label="Login Activity (48h)"
          variant={section === 'activity' ? 'primary' : 'secondary'}
          onPress={() => setSection('activity')}
        />
        <PrimaryButton
          label="Invigilator"
          variant={section === 'invigilation' ? 'primary' : 'secondary'}
          onPress={() => setSection('invigilation')}
        />
      </ScrollView>

      {section === 'import' && <ExcelImportScreen rolePrefix="admin" />}
      {section === 'timetable' && <TimetableScreen rolePrefix="admin" />}
      {section === 'coordinators' && (
        <ScreenScroll>
          {coordNotice && (
            <MobileCard title="Coordinator Status">
              <Text style={{ fontSize: 12, color: '#047857' }}>{coordNotice}</Text>
            </MobileCard>
          )}
          <MobileCard title="Add Coordinator">
            <TextInput
              style={styles.input}
              placeholder="Full Name"
              value={coordForm.fullName}
              onChangeText={(v) => setCoordForm({ ...coordForm, fullName: v })}
            />
            <TextInput
              style={styles.input}
              placeholder="Email"
              autoCapitalize="none"
              value={coordForm.email}
              onChangeText={(v) => setCoordForm({ ...coordForm, email: v })}
            />
            <TextInput
              style={styles.input}
              placeholder="Password (8+ chars)"
              secureTextEntry
              value={coordForm.password}
              onChangeText={(v) => setCoordForm({ ...coordForm, password: v })}
            />
            <PrimaryButton label="Create Coordinator" onPress={() => createCoordMutation.mutate()} />
          </MobileCard>
          {editingCoord && (
            <MobileCard title={`Assign Batches: ${editingCoord.fullName}`}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {batchesQuery.data?.data.map((b) => {
                  const sel = editingCoord.batchIds.includes(b.id);
                  return (
                    <PrimaryButton
                      key={b.id}
                      label={sel ? `✓ ${b.name}` : b.name}
                      variant={sel ? 'primary' : 'secondary'}
                      onPress={() =>
                        setEditingCoord({
                          ...editingCoord,
                          batchIds: sel
                            ? editingCoord.batchIds.filter((x) => x !== b.id)
                            : [...editingCoord.batchIds, b.id],
                        })
                      }
                    />
                  );
                })}
              </View>
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <PrimaryButton label="Save Batches" onPress={() => saveCoordBatchesMutation.mutate()} />
                <PrimaryButton label="Cancel" variant="secondary" onPress={() => setEditingCoord(null)} />
              </View>
            </MobileCard>
          )}
          {coordsQuery.data?.data.map((c) => (
            <MobileCard
              key={c.id}
              title={c.fullName}
              subtitle={`${c.email} • Batches: ${c.assignedBatches.map((b) => b.name).join(', ') || 'None'}`}
            >
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
                <MobileBadge value={c.status} />
                <View style={{ flexDirection: 'row', gap: 6 }}>
                  <PrimaryButton
                    label="Batches"
                    variant="secondary"
                    onPress={() =>
                      setEditingCoord({
                        id: c.id,
                        fullName: c.fullName,
                        batchIds: c.assignedBatches.map((b) => b.id),
                      })
                    }
                  />
                  {c.status === 'ACTIVE' ? (
                    <PrimaryButton
                      label="Deactivate"
                      variant="danger"
                      onPress={() => confirmCoordStatus(c.id, c.fullName, 'INACTIVE')}
                    />
                  ) : (
                    <PrimaryButton
                      label="Activate"
                      onPress={() => confirmCoordStatus(c.id, c.fullName, 'ACTIVE')}
                    />
                  )}
                </View>
              </View>
            </MobileCard>
          ))}
        </ScreenScroll>
      )}
      {section === 'activity' && (
        <ScreenScroll>
          <MobileCard
            title="Student Login Activity (48h Retention)"
            subtitle="Tap any student session card to expand or collapse details."
          >
            <TextInput
              style={styles.input}
              placeholder="Filter by Student ID or Name..."
              value={activitySearch}
              onChangeText={setActivitySearch}
            />
            <PrimaryButton
              label="Export Excel (.xlsx)"
              variant="secondary"
              onPress={() => void handleExportActivity()}
            />
            {exportMsg && <Text style={{ fontSize: 12, color: '#047857' }}>{exportMsg}</Text>}
          </MobileCard>
          {(activityQuery.data?.data.sessions ?? []).map((s) => {
            const isExpanded = expandedSessionId === s.sessionId;
            const friendlySections = Array.from(
              new Set(s.pagesAccessed.map((p) => toFriendlySectionName(p))),
            );
            return (
              <MobileCard
                key={s.sessionId}
                title={`${s.rollNumber} • ${s.studentName}`}
                subtitle={`${s.departmentCode} (${s.batchName ?? '—'}) • ${s.loginDate}`}
              >
                <Text style={{ fontSize: 12, color: '#334155' }}>
                  Session: {formatDuration(s.sessionDurationSeconds)} • Daily Total:{' '}
                  {formatDuration(s.dailyUsageSeconds)} • Sessions: {s.sessionsCountForDay}
                </Text>
                <Text style={{ fontSize: 12, color: '#475569' }}>
                  In: {new Date(s.loginTime).toLocaleTimeString()} • Out:{' '}
                  {s.logoutTime ? new Date(s.logoutTime).toLocaleTimeString() : 'Active'} • Last:{' '}
                  {new Date(s.lastActivityTime).toLocaleTimeString()}
                </Text>
                <PrimaryButton
                  label={isExpanded ? 'Hide Details ▲' : 'Expand Details ▼'}
                  variant="secondary"
                  onPress={() => setExpandedSessionId(isExpanded ? null : s.sessionId)}
                />
                {isExpanded && (
                  <View style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 6, gap: 4 }}>
                    <Text style={{ fontSize: 12 }}>Email: {s.email}</Text>
                    <Text style={{ fontSize: 12 }}>
                      Status: {s.isActive ? 'ACTIVE' : s.closeReason ?? 'CLOSED'}
                    </Text>
                    <Text style={{ fontSize: 12 }}>
                      Sections: {friendlySections.join(', ') || 'Dashboard'}
                    </Text>
                  </View>
                )}
              </MobileCard>
            );
          })}
        </ScreenScroll>
      )}
      {section === 'invigilation' && (
        <ScreenScroll>
          {(invigilationQuery.data?.data ?? []).map((s) => (
            <MobileCard
              key={s.id}
              title={`${s.rollNumber} • ${s.examTitle}`}
              subtitle={`Camera: ${s.cameraStatus} • ${s.examStatus}`}
            >
              <Text style={{ fontSize: 12, color: '#475569' }}>
                Tab Switches: {s.tabSwitchCount} • Copy/Paste: {s.copyPasteCount}
              </Text>
              <MobileBadge value={s.flaggedForReview ? 'FLAGGED' : 'CLEAR'} />
            </MobileCard>
          ))}
        </ScreenScroll>
      )}
    </View>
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
