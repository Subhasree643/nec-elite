import React, { useState } from 'react';
import { Image, StyleSheet, Text, TextInput, View } from 'react-native';
import * as DocumentPicker from 'expo-document-picker';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { useMobileAuth } from '../../src/context/AuthContext';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

async function assetUriToBase64DataUrl(uri: string, mimeType?: string): Promise<string> {
  const response = await fetch(uri);
  const blob = await response.blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image'));
    reader.onloadend = () => {
      const res = String(reader.result ?? '');
      if (res.startsWith('data:image/')) {
        resolve(res);
      } else {
        resolve(`data:${mimeType || 'image/jpeg'};base64,${res.split(',')[1] ?? ''}`);
      }
    };
    reader.readAsDataURL(blob);
  });
}

export default function StudentProfileScreen() {
  const qc = useQueryClient();
  const { user, logout, markPasswordChanged, updateUserProfileState } = useMobileAuth();
  const [page, setPage] = useState(1);
  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [phone, setPhone] = useState(user?.phone ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);

  const [currentPwd, setCurrentPwd] = useState('');
  const [newPwd, setNewPwd] = useState('');
  const [confirmPwd, setConfirmPwd] = useState('');
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const subsQuery = useQuery({
    queryKey: ['mobile-student-submissions', page],
    queryFn: () => mobileApiClient.listStudentSubmissions({ page, limit: 10 }),
  });

  const profileMutation = useMutation({
    mutationFn: () => {
      const nextPhone = phone.trim();
      if (nextPhone && !/^[0-9+\-\s()]{7,20}$/.test(nextPhone)) {
        throw new Error('Phone number must be 7-20 valid digits/characters');
      }
      return mobileApiClient.updateMyProfile({
        fullName: fullName.trim() || undefined,
        phone: nextPhone || undefined,
      });
    },
    onSuccess: (res) => {
      setProfileErr(null);
      setProfileMsg('Profile saved.');
      updateUserProfileState(res.data);
      void qc.invalidateQueries({ queryKey: ['mobile-student-profile'] });
    },
    onError: (err) => {
      setProfileMsg(null);
      setProfileErr(err instanceof Error ? err.message : 'Failed to update profile');
    },
  });

  const handlePickAvatar = async () => {
    setProfileErr(null);
    setProfileMsg(null);
    try {
      const res = await DocumentPicker.getDocumentAsync({
        type: ['image/png', 'image/jpeg', 'image/webp'],
        copyToCacheDirectory: true,
      });
      if (res.canceled || !res.assets?.[0]) return;
      const asset = res.assets[0];
      setAvatarBusy(true);
      const dataUrl = await assetUriToBase64DataUrl(asset.uri, asset.mimeType);
      const updated = await mobileApiClient.updateMyProfile({ avatarData: dataUrl });
      updateUserProfileState(updated.data);
      setProfileMsg('Profile picture updated.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to upload profile photo');
    } finally {
      setAvatarBusy(false);
    }
  };

  const handleRemoveAvatar = async () => {
    setProfileErr(null);
    setProfileMsg(null);
    setAvatarBusy(true);
    try {
      const updated = await mobileApiClient.removeMyAvatar();
      updateUserProfileState(updated.data);
      setProfileMsg('Profile picture removed.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to remove profile photo');
    } finally {
      setAvatarBusy(false);
    }
  };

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
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: 12, marginBottom: 8 }}>
          {user?.avatarData ? (
            <Image
              source={{ uri: user.avatarData }}
              style={{ width: 64, height: 64, borderRadius: 32, borderWidth: 1, borderColor: '#cbd5e1' }}
            />
          ) : (
            <View
              style={{
                width: 64,
                height: 64,
                borderRadius: 32,
                backgroundColor: '#e2e8f0',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ fontWeight: '700', fontSize: 22 }}>
                {(user?.fullName ?? 'S').slice(0, 1).toUpperCase()}
              </Text>
            </View>
          )}
          <View style={{ gap: 6, flex: 1 }}>
            <PrimaryButton
              label={avatarBusy ? 'Saving Photo...' : user?.avatarData ? 'Replace Photo' : 'Upload Photo'}
              variant="secondary"
              disabled={avatarBusy}
              onPress={() => void handlePickAvatar()}
            />
            {user?.avatarData && (
              <PrimaryButton
                label="Remove Photo"
                variant="danger"
                disabled={avatarBusy}
                onPress={() => void handleRemoveAvatar()}
              />
            )}
          </View>
        </View>

        <Text>Roll Number: {user?.rollNumber ?? '—'}</Text>
        <Text>Phone: {user?.phone ?? 'Not set'}</Text>

        <TextInput
          style={styles.input}
          placeholder="Display Name"
          value={fullName}
          onChangeText={setFullName}
        />
        <TextInput
          style={styles.input}
          placeholder="Phone Number (e.g. +91 9876543210)"
          value={phone}
          onChangeText={setPhone}
          keyboardType="phone-pad"
        />
        {profileErr && <Text style={{ color: '#dc2626', fontSize: 12 }}>{profileErr}</Text>}
        {profileMsg && <Text style={{ color: '#047857', fontSize: 12 }}>{profileMsg}</Text>}
        <PrimaryButton
          label={profileMutation.isPending ? 'Saving...' : 'Save Profile'}
          onPress={() => profileMutation.mutate()}
          disabled={profileMutation.isPending}
        />
        <PrimaryButton label="Sign Out" variant="secondary" onPress={() => void logout()} />
      </MobileCard>

      <MobileCard title="Change Password" subtitle="Update your account password">
        <TextInput
          style={styles.input}
          placeholder="Current Password"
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
