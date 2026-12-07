import React, { useRef, useState } from 'react';
import { Card } from '../../components/ui/CommonUi';
import { useAuth } from '../../app/AuthContext';
import { apiClient } from '../../services/api';

function fileToResizedDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image format'));
      img.onload = () => {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const width = Math.max(1, Math.round(img.width * scale));
        const height = Math.max(1, Math.round(img.height * scale));
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function AdminProfilePage() {
  const { user, markPasswordChanged, updateUserProfileState } = useAuth();
  const fileRef = useRef<HTMLInputElement | null>(null);

  const [fullName, setFullName] = useState(user?.fullName ?? '');
  const [profileMsg, setProfileMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [profileBusy, setProfileBusy] = useState(false);

  const [pwdForm, setPwdForm] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);
  const [pwdBusy, setPwdBusy] = useState(false);

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileMsg(null);
    setProfileErr(null);
    setProfileBusy(true);
    try {
      const res = await apiClient.updateMyProfile({ fullName: fullName.trim() });
      updateUserProfileState(res.data);
      setProfileMsg('Profile updated successfully.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to update profile');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileMsg(null);
    setProfileErr(null);
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setProfileErr('Please select a PNG, JPEG, WebP, or GIF image.');
      return;
    }
    setProfileBusy(true);
    try {
      const dataUrl = await fileToResizedDataUrl(file);
      const res = await apiClient.updateMyProfile({ avatarData: dataUrl });
      updateUserProfileState(res.data);
      setProfileMsg('Profile picture updated.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to upload profile picture');
    } finally {
      setProfileBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    setProfileMsg(null);
    setProfileErr(null);
    setProfileBusy(true);
    try {
      const res = await apiClient.removeMyAvatar();
      updateUserProfileState(res.data);
      setProfileMsg('Profile picture removed.');
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to remove profile picture');
    } finally {
      setProfileBusy(false);
    }
  };

  const handleChangePassword = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwdMsg(null);
    setPwdErr(null);
    if (pwdForm.newPassword.length < 6) {
      setPwdErr('New password must be at least 6 characters');
      return;
    }
    if (pwdForm.newPassword !== pwdForm.confirmPassword) {
      setPwdErr('New password and confirmation do not match');
      return;
    }
    setPwdBusy(true);
    try {
      await apiClient.changePassword(pwdForm.currentPassword, pwdForm.newPassword);
      markPasswordChanged();
      setPwdForm({ currentPassword: '', newPassword: '', confirmPassword: '' });
      setPwdMsg('Administrator password updated successfully.');
    } catch (err) {
      setPwdErr(err instanceof Error ? err.message : 'Failed to update password');
    } finally {
      setPwdBusy(false);
    }
  };

  return (
    <div className="form-grid" style={{ maxWidth: 680 }}>
      <Card title="Administrator Profile">
        <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 18, flexWrap: 'wrap' }}>
          {user?.avatarData ? (
            <img
              src={user.avatarData}
              alt={user.fullName}
              style={{
                width: 72,
                height: 72,
                borderRadius: '50%',
                objectFit: 'cover',
                border: '2px solid var(--border)',
              }}
            />
          ) : (
            <div
              style={{
                width: 72,
                height: 72,
                borderRadius: '50%',
                background: 'var(--bg-subtle, #e2e8f0)',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                fontSize: 24,
                fontWeight: 700,
              }}
            >
              {(user?.fullName ?? 'A').slice(0, 1).toUpperCase()}
            </div>
          )}
          <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              onChange={(e) => void handleAvatarUpload(e)}
              style={{ display: 'none' }}
            />
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={profileBusy}
              onClick={() => fileRef.current?.click()}
            >
              {user?.avatarData ? 'Replace Photo' : 'Upload Photo'}
            </button>
            {user?.avatarData && (
              <button
                type="button"
                className="btn-danger btn-sm"
                disabled={profileBusy}
                onClick={() => void handleRemoveAvatar()}
              >
                Remove Photo
              </button>
            )}
          </div>
        </div>

        <form className="form-grid" onSubmit={handleSaveProfile}>
          <div className="form-field">
            <label>Email Address</label>
            <input value={user?.email ?? ''} disabled />
          </div>
          <div className="form-field">
            <label>Full Name</label>
            <input
              value={fullName}
              onChange={(e) => setFullName(e.target.value)}
              minLength={2}
              maxLength={120}
              required
            />
          </div>
          {profileErr && <div className="error-text">{profileErr}</div>}
          {profileMsg && <div style={{ color: 'var(--success)' }}>{profileMsg}</div>}
          <div>
            <button type="submit" className="btn-primary" disabled={profileBusy}>
              {profileBusy ? 'Saving...' : 'Save Profile'}
            </button>
          </div>
        </form>
      </Card>

      <Card title="Change Account Password">
        <form className="form-grid" onSubmit={handleChangePassword}>
          <div className="form-field">
            <label>Current Password</label>
            <input
              type="password"
              value={pwdForm.currentPassword}
              onChange={(e) => setPwdForm({ ...pwdForm, currentPassword: e.target.value })}
              required
            />
          </div>
          <div className="form-field">
            <label>New Password (min 6 chars)</label>
            <input
              type="password"
              value={pwdForm.newPassword}
              onChange={(e) => setPwdForm({ ...pwdForm, newPassword: e.target.value })}
              minLength={6}
              required
            />
          </div>
          <div className="form-field">
            <label>Confirm New Password</label>
            <input
              type="password"
              value={pwdForm.confirmPassword}
              onChange={(e) => setPwdForm({ ...pwdForm, confirmPassword: e.target.value })}
              required
            />
          </div>
          {pwdErr && <div className="error-text">{pwdErr}</div>}
          {pwdMsg && <div style={{ color: 'var(--success)' }}>{pwdMsg}</div>}
          <div>
            <button type="submit" className="btn-primary" disabled={pwdBusy}>
              {pwdBusy ? 'Updating...' : 'Update Password'}
            </button>
          </div>
        </form>
      </Card>
    </div>
  );
}
