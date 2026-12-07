import React, { useState } from 'react';
import { Alert, StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IssuedStudentCredentialDto } from '@nec-elite/shared-types';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../components/MobileUi';
import { mobileApiClient } from '../services/api';

export function StudentsScreen({ rolePrefix }: { rolePrefix: 'admin' | 'coordinator' }) {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [statusFilter, setStatusFilter] = useState('');
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);
  const [issuedCred, setIssuedCred] = useState<IssuedStudentCredentialDto | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['mobile-students', rolePrefix, page, search, statusFilter],
    queryFn: () =>
      mobileApiClient.listStudents(rolePrefix, {
        page,
        limit: 20,
        search: search || undefined,
        status: statusFilter || undefined,
      }),
  });

  const approvePendingMutation = useMutation({
    mutationFn: (vars: { studentIds?: number[] }) =>
      mobileApiClient.approvePendingStudents(rolePrefix, vars),
    onSuccess: (res) => {
      setApprovalNotice(`Activated ${res.data.activatedCount} pending student account(s).`);
      void qc.invalidateQueries({ queryKey: ['mobile-students'] });
    },
  });

  const resetPwdMutation = useMutation({
    mutationFn: (studentId: number) => mobileApiClient.resetStudentPassword(studentId),
    onSuccess: (res) => setIssuedCred(res.data),
  });

  const statusMutation = useMutation({
    mutationFn: (vars: { id: number; status: 'ACTIVE' | 'INACTIVE' }) =>
      mobileApiClient.updateStudentStatus(vars.id, vars.status),
    onSuccess: (_res, vars) => {
      setApprovalNotice(
        `Student account ${vars.status === 'ACTIVE' ? 'activated' : 'deactivated (active sessions invalidated)'}. Academic records preserved.`,
      );
      void qc.invalidateQueries({ queryKey: ['mobile-students'] });
    },
  });

  const confirmStatusToggle = (id: number, fullName: string, nextStatus: 'ACTIVE' | 'INACTIVE') => {
    Alert.alert(
      nextStatus === 'ACTIVE' ? 'Activate Student Account' : 'Deactivate Student Account',
      nextStatus === 'ACTIVE'
        ? `Restore platform access for ${fullName}?`
        : `Deactivate ${fullName}? Active sessions will end immediately and login will be blocked while all academic records remain intact.`,
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate',
          style: nextStatus === 'ACTIVE' ? 'default' : 'destructive',
          onPress: () => statusMutation.mutate({ id, status: nextStatus }),
        },
      ],
    );
  };

  return (
    <ScreenScroll
      refreshing={studentsQuery.isRefetching}
      onRefresh={() => void studentsQuery.refetch()}
    >
      <MobileCard title="Students Directory (Excel-Imported)">
        <TextInput
          style={styles.input}
          placeholder="Search name, email, or roll number..."
          value={search}
          onChangeText={(text) => {
            setSearch(text);
            setPage(1);
          }}
        />
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
          {['', 'ACTIVE', 'INACTIVE', 'PENDING_APPROVAL'].map((st) => (
            <PrimaryButton
              key={st || 'ALL'}
              label={st || 'ALL'}
              variant={statusFilter === st ? 'primary' : 'secondary'}
              onPress={() => {
                setStatusFilter(st);
                setPage(1);
              }}
            />
          ))}
        </View>
        <PrimaryButton
          label={approvePendingMutation.isPending ? 'Approving...' : 'Approve Pending Students'}
          onPress={() => approvePendingMutation.mutate({})}
          disabled={approvePendingMutation.isPending}
        />
        {approvalNotice && (
          <Text style={{ color: '#047857', fontSize: 12 }}>{approvalNotice}</Text>
        )}
      </MobileCard>

      {issuedCred && (
        <MobileCard
          title="Student Account Provisioned"
          subtitle={`${issuedCred.fullName} (${issuedCred.rollNumber})`}
        >
          <Text>Email: {issuedCred.email}</Text>
          <Text style={{ fontSize: 12, color: '#475569' }}>
            {issuedCred.passwordPolicyNotice ??
              'Initial password provisioned securely (student must change on first login).'}
          </Text>
          <PrimaryButton label="Dismiss" variant="secondary" onPress={() => setIssuedCred(null)} />
        </MobileCard>
      )}

      <MobileStateView
        loading={studentsQuery.isLoading}
        error={studentsQuery.error}
        empty={studentsQuery.data?.data.length === 0}
      >
        {studentsQuery.data?.data.map((s) => (
          <MobileCard key={s.id} title={s.fullName} subtitle={`${s.rollNumber} • ${s.email}`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 6 }}>
              <Text style={{ color: '#475569', fontSize: 13 }}>
                {s.departmentCode} • {s.batchName ?? 'Unassigned'} {s.phone ? `• 📞 ${s.phone}` : ''}
              </Text>
              <View style={{ flexDirection: 'row', gap: 6 }}>
                {s.isTestAccount && <MobileBadge value="TEST" />}
                <MobileBadge value={s.status} />
              </View>
            </View>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {s.status === 'PENDING_APPROVAL' && (
                <PrimaryButton
                  label="Approve & Activate"
                  onPress={() => approvePendingMutation.mutate({ studentIds: [s.id] })}
                />
              )}
              {rolePrefix === 'admin' && (
                <>
                  <PrimaryButton
                    label="Reset Password"
                    variant="secondary"
                    onPress={() => resetPwdMutation.mutate(s.id)}
                  />
                  {s.status === 'ACTIVE' ? (
                    <PrimaryButton
                      label="Deactivate"
                      variant="danger"
                      onPress={() => confirmStatusToggle(s.id, s.fullName, 'INACTIVE')}
                    />
                  ) : (
                    <PrimaryButton
                      label="Activate"
                      onPress={() => confirmStatusToggle(s.id, s.fullName, 'ACTIVE')}
                    />
                  )}
                </>
              )}
            </View>
          </MobileCard>
        ))}
        <MobilePagination pagination={studentsQuery.data?.pagination} onPageChange={setPage} />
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
