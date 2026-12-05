import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery } from '@tanstack/react-query';
import { useMobileAuth } from '../../src/context/AuthContext';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function StudentProfileScreen() {
  const { user, logout, markPasswordChanged } = useMobileAuth();
  const [page, setPage] = useState(1);
  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const subsQuery = useQuery({
    queryKey: ['mobile-student-submissions', page],
    queryFn: () => mobileApiClient.listStudentSubmissions({ page, limit: 10 }),
  });

  const changePwdMutation = useMutation({
    mutationFn: () => mobileApiClient.changePassword(currentPwd, newPwd),
    onSuccess: () => {
      setPwdErr(null);
      setPwdMsg('Password changed successfully.');
      setCurrentPwd('');
      setNewPwd('');
      setConfirmPwd('');
      markPasswordChanged();
    },
    onError: (err) => {
      setPwdMsg(null);
      setPwdErr(err instanceof Error ? err.message : 'Failed to change password');
    },
  });

  const handleUpdatePassword = () => {
    setPwdErr(null);
    setPwdMsg(null);
    if (newPwd.length < 6) {
      setPwdErr('New password must be at least 6 characters');
      return;
    }
    if (newPwd !== confirmPwd) {
      setPwdErr('New passwords do not match');
      return;
    }
    changePwdMutation.mutate();
  };

  return (
    <ScreenScroll refreshing={subsQuery.isRefetching} onRefresh={() => void subsQuery.refetch()}>
      <MobileCard title={user?.fullName ?? 'Student'} subtitle={user?.email}>
        <Text>Roll Number: {user?.rollNumber ?? '—'}</Text>
        <PrimaryButton label="Sign Out" variant="secondary" onPress={() => void logout()} />
      </MobileCard>

      <MobileCard
        title="Change Password"
        subtitle={
          user?.mustChangePassword
            ? 'First login: default password is nec@123'
            : 'Update your account password'
        }
      >
        <TextInput
          style={styles.input}
          placeholder="Current Password (default: nec@123)"
          secureTextEntry
          value={currentPwd}
          onChangeText={setCurrentPwd}
        />
        <TextInput
          style={styles.input}
          placeholder="New Password (min 6 characters)"
          secureTextEntry
          value={newPwd}
          onChangeText={setNewPwd}
        />
        <TextInput
          style={styles.input}
          placeholder="Confirm New Password"
          secureTextEntry
          value={confirmPwd}
          onChangeText={setConfirmPwd}
        />
        {pwdErr && <Text style={{ color: '#dc2626', fontSize: 12 }}>{pwdErr}</Text>}
        {pwdMsg && <Text style={{ color: '#047857', fontSize: 12 }}>{pwdMsg}</Text>}
        <PrimaryButton
          label={changePwdMutation.isPending ? 'Updating...' : 'Update Password'}
          onPress={handleUpdatePassword}
          disabled={changePwdMutation.isPending}
        />
      </MobileCard>

      <MobileCard title="Submission History">
        {subsQuery.data?.data.map((s) => (
          <View
            key={s.id}
            style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, gap: 4 }}
          >
            <Text style={{ fontWeight: '600' }}>{s.questionTitle}</Text>
            <MobileBadge value={s.verdict} />
            <Text style={{ fontSize: 12, color: '#64748b' }}>
              {s.language} • Score {s.score} ({s.passedTestCases}/{s.totalTestCases})
            </Text>
          </View>
        ))}
        <MobilePagination pagination={subsQuery.data?.pagination} onPageChange={setPage} />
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
