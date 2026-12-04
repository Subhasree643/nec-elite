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
  const [showAdd, setShowAdd] = useState(false);
  const [rollNumber, setRollNumber] = useState('');
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(null);
  const [issuedCred, setIssuedCred] = useState<IssuedStudentCredentialDto | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['mobile-batches', rolePrefix],
    queryFn: () => mobileApiClient.listBatches(rolePrefix, { page: 1, limit: 50 }),
  });

  const studentsQuery = useQuery({
    queryKey: ['mobile-students', rolePrefix, page, search],
    queryFn: () =>
      mobileApiClient.listStudents(rolePrefix, {
        page,
        limit: 20,
        search: search || undefined,
      }),
  });

  const createMutation = useMutation({
    mutationFn: () => {
      const batch =
        batchesQuery.data?.data.find((b) => b.id === selectedBatchId) ??
        batchesQuery.data?.data[0];
      if (!batch) throw new Error('Create or assign a batch first');
      return mobileApiClient.createStudent(rolePrefix, {
        rollNumber,
        fullName,
        email,
        departmentId: batch.departmentId,
        batchId: batch.id,
      });
    },
    onSuccess: (res) => {
      setShowAdd(false);
      setRollNumber('');
      setFullName('');
      setEmail('');
      if (res.data.issuedCredential) {
        setIssuedCred(res.data.issuedCredential);
      }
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
      <MobileCard title="Students Directory">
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
          label={showAdd ? 'Cancel' : '+ Add Student'}
          variant={showAdd ? 'secondary' : 'primary'}
          onPress={() => setShowAdd((v) => !v)}
        />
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

      {showAdd && (
        <MobileCard title="New Student">
          <TextInput
            style={styles.input}
            placeholder="Roll Number (e.g. 00245)"
            value={rollNumber}
            onChangeText={setRollNumber}
          />
          <TextInput
            style={styles.input}
            placeholder="Full Name"
            value={fullName}
            onChangeText={setFullName}
          />
          <TextInput
            style={styles.input}
            placeholder="Email"
            autoCapitalize="none"
            keyboardType="email-address"
            value={email}
            onChangeText={setEmail}
          />
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {batchesQuery.data?.data.map((b) => (
              <PrimaryButton
                key={b.id}
                label={b.name}
                variant={selectedBatchId === b.id ? 'primary' : 'secondary'}
                onPress={() => setSelectedBatchId(b.id)}
              />
            ))}
          </View>
          {createMutation.error && (
            <Text style={{ color: '#b91c1c' }}>
              {createMutation.error instanceof Error
                ? createMutation.error.message
                : 'Failed to create student'}
            </Text>
          )}
          <PrimaryButton
            label={createMutation.isPending ? 'Saving...' : 'Create Student'}
            onPress={() => createMutation.mutate()}
          />
        </MobileCard>
      )}

      <MobileStateView
        loading={studentsQuery.isLoading}
        error={studentsQuery.error}
        empty={studentsQuery.data?.data.length === 0}
      >
        {studentsQuery.data?.data.map((s) => (
          <MobileCard key={s.id} title={s.fullName} subtitle={`${s.rollNumber} • ${s.email}`}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
              <Text style={{ color: '#475569', fontSize: 13 }}>
                {s.departmentCode} • {s.batchName ?? 'Unassigned'}
              </Text>
              <MobileBadge value={s.status} />
            </View>
            {rolePrefix === 'admin' && (
              <PrimaryButton
                label="Reset Password"
                variant="secondary"
                onPress={() => resetPwdMutation.mutate(s.id)}
              />
            )}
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
