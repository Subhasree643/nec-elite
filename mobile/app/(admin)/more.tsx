import React, { useState } from 'react';
import { ScrollView, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { ExcelImportScreen } from '../../src/features/ExcelImportScreen';
import { TimetableScreen } from '../../src/features/TimetableScreen';
import { mobileApiClient } from '../../src/services/api';

export default function AdminToolsScreen() {
  const qc = useQueryClient();
  const [section, setSection] = useState<
    'questions' | 'import' | 'timetable' | 'coordinators' | 'audit'
  >('import');

  const [coordForm, setCoordForm] = useState({ fullName: '', email: '', password: '' });
  const [auditPage, setAuditPage] = useState(1);

  const questionsQuery = useQuery({
    queryKey: ['mobile-admin-questions'],
    enabled: section === 'questions',
    queryFn: () => mobileApiClient.listAdminQuestions({ page: 1, limit: 20 }),
  });

  const coordsQuery = useQuery({
    queryKey: ['mobile-admin-coordinators'],
    enabled: section === 'coordinators',
    queryFn: () => mobileApiClient.listCoordinators({ page: 1, limit: 20 }),
  });

  const auditQuery = useQuery({
    queryKey: ['mobile-admin-audit', auditPage],
    enabled: section === 'audit',
    queryFn: () => mobileApiClient.listAuditLogs({ page: auditPage, limit: 15 }),
  });

  const generateMutation = useMutation({
    mutationFn: () => mobileApiClient.generateAiQuestions({ topicId: 1, difficulty: 'MEDIUM', count: 2 }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-questions'] }),
  });

  const reviewMutation = useMutation({
    mutationFn: (vars: { id: number; decision: 'APPROVED' | 'REJECTED' }) =>
      mobileApiClient.reviewQuestion(vars.id, vars.decision),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-questions'] }),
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
      void qc.invalidateQueries({ queryKey: ['mobile-admin-coordinators'] });
    },
  });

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
          label="AI Questions"
          variant={section === 'questions' ? 'primary' : 'secondary'}
          onPress={() => setSection('questions')}
        />
        <PrimaryButton
          label="Timetable"
          variant={section === 'timetable' ? 'primary' : 'secondary'}
          onPress={() => setSection('timetable')}
        />
        <PrimaryButton
          label="Coordinators"
          variant={section === 'coordinators' ? 'primary' : 'secondary'}
          onPress={() => setSection('coordinators')}
        />
        <PrimaryButton
          label="Audit Logs"
          variant={section === 'audit' ? 'primary' : 'secondary'}
          onPress={() => setSection('audit')}
        />
      </ScrollView>

      {section === 'import' && <ExcelImportScreen rolePrefix="admin" />}
      {section === 'timetable' && <TimetableScreen rolePrefix="admin" />}
      {section === 'questions' && (
        <ScreenScroll>
          <MobileCard title="AI Question Review">
            <PrimaryButton
              label="Generate 2 Medium AI Questions"
              onPress={() => generateMutation.mutate()}
            />
          </MobileCard>
          {questionsQuery.data?.data.map((q) => (
            <MobileCard key={q.id} title={q.title} subtitle={`${q.topicName} • ${q.difficulty}`}>
              <MobileBadge value={q.reviewStatus} />
              <View style={{ flexDirection: 'row', gap: 8 }}>
                <PrimaryButton
                  label="Approve"
                  disabled={q.reviewStatus === 'APPROVED'}
                  onPress={() => reviewMutation.mutate({ id: q.id, decision: 'APPROVED' })}
                />
                <PrimaryButton
                  label="Reject"
                  variant="danger"
                  disabled={q.reviewStatus === 'REJECTED'}
                  onPress={() => reviewMutation.mutate({ id: q.id, decision: 'REJECTED' })}
                />
              </View>
            </MobileCard>
          ))}
        </ScreenScroll>
      )}
      {section === 'coordinators' && (
        <ScreenScroll>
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
          {coordsQuery.data?.data.map((c) => (
            <MobileCard key={c.id} title={c.fullName} subtitle={c.email}>
              <MobileBadge value={c.status} />
            </MobileCard>
          ))}
        </ScreenScroll>
      )}
      {section === 'audit' && (
        <ScreenScroll>
          {auditQuery.data?.data.map((log) => (
            <MobileCard
              key={log.id}
              title={log.action}
              subtitle={`${log.actorName ?? 'System'} (${log.actorRole ?? '—'}) • ${new Date(log.createdAt).toLocaleString()}`}
            >
              <Text style={{ fontSize: 12, color: '#475569' }}>
                {log.entityType}#{log.entityId}
              </Text>
            </MobileCard>
          ))}
          <MobilePagination pagination={auditQuery.data?.pagination} onPageChange={setAuditPage} />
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
