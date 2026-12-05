import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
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
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);
  const [issuedCred, setIssuedCred] = useState<IssuedStudentCredentialDto | null>(null);

  const studentsQuery = useQuery({
    queryKey: ['mobile-students', rolePrefix, page, search],
    queryFn: () =>
      mobileApiClient.listStudents(rolePrefix, {
        page,
        limit: 20,
        search: search || undefined,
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
          title="Issued Student Login Credentials"
          subtitle={`${issuedCred.fullName} (${issuedCred.rollNumber})`}
        >
          <Text>Email: {issuedCred.email}</Text>
          <Text style={{ fontWeight: '700' }}>Password: {issuedCred.initialPassword}</Text>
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
                {s.departmentCode} • {s.batchName ?? 'Unassigned'}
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
                <PrimaryButton
                  label="Reset Password"
                  variant="secondary"
                  onPress={() => resetPwdMutation.mutate(s.id)}
                />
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
