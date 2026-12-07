import { useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { useAuth } from '../../app/AuthContext';
import { apiClient } from '../../services/api';

function fileToResizedAvatarDataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Failed to read selected image file'));
    reader.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error('Invalid image file'));
      img.onload = () => {
        const maxDim = 256;
        const scale = Math.min(1, maxDim / Math.max(img.width || maxDim, img.height || maxDim));
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(img.width * scale));
        canvas.height = Math.max(1, Math.round(img.height * scale));
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(String(reader.result));
          return;
        }
        ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
        resolve(canvas.toDataURL('image/jpeg', 0.85));
      };
      img.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

export function StudentSubmissionsPage() {
  const [page, setPage] = useState(1);
  const subsQuery = useQuery({
    queryKey: ['student-submissions', page],
    queryFn: () => apiClient.listStudentSubmissions({ page, limit: 20 }),
  });

  return (
    <Card title="My Submission History">
      <StateView
        loading={subsQuery.isLoading}
        error={subsQuery.error}
        empty={subsQuery.data?.data.length === 0}
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Contest</th>
                <th>Question</th>
                <th>Language</th>
                <th>Verdict</th>
                <th>Score</th>
                <th>Passed</th>
                <th>Submitted</th>
              </tr>
            </thead>
            <tbody>
              {subsQuery.data?.data.map((s) => (
                <tr key={s.id}>
                  <td>{s.contestTitle}</td>
                  <td>{s.questionTitle}</td>
                  <td>{s.language}</td>
                  <td>
                    <StatusBadge value={s.verdict} />
                  </td>
                  <td>{s.score}</td>
                  <td>
                    {s.passedTestCases}/{s.totalTestCases}
                  </td>
                  <td>{new Date(s.createdAt).toLocaleString()}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={subsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>
    </Card>
  );
}

export function StudentAnalyticsPage() {
  const analyticsQuery = useQuery({
    queryKey: ['student-analytics'],
    queryFn: () => apiClient.getStudentAnalytics(),
  });
  const practiceQuery = useQuery({
    queryKey: ['student-ai-practice'],
    queryFn: () => apiClient.getAiPracticeRecommendations(),
  });

  const analytics = analyticsQuery.data?.data;
  const practice = practiceQuery.data?.data;

  return (
    <StateView loading={analyticsQuery.isLoading} error={analyticsQuery.error}>
      <div className="form-grid">
        <div className="grid-kpi">
          <div className="card">
            <div className="kpi-label">Assessment Average</div>
            <div className="kpi-value">
              {analytics?.overview?.averageAssessmentPercent !== null &&
              analytics?.overview?.averageAssessmentPercent !== undefined
                ? `${analytics.overview.averageAssessmentPercent}%`
                : '—'}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Completed: {analytics?.overview?.totalAssessmentsCompleted ?? 0} assessment(s)
            </div>
          </div>
          <div className="card">
            <div className="kpi-label">Coding Submissions</div>
            <div className="kpi-value">{analytics?.overview?.acceptedCodingSubmissions ?? 0}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Accepted out of {analytics?.overview?.totalCodingSubmissions ?? 0} attempts
            </div>
          </div>
          <div className="card">
            <div className="kpi-label">Roadmap Tasks Completed</div>
            <div className="kpi-value">{analytics?.overview?.completedRoadmapTasks ?? 0}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Active Study Time: {analytics?.overview?.studyMinutes48hOrTotal ?? 0} mins
            </div>
          </div>
          <div className="card">
            <div className="kpi-label">Strong / Weak Topics</div>
            <div className="kpi-value">
              {analytics?.strongTopics?.length ?? 0} / {analytics?.weakTopics?.length ?? 0}
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
              Strong Topics / Weak Areas
            </div>
          </div>
        </div>

        <Card title="Topic-Wise Performance &amp; Study Accuracy">
          <div style={{ width: '100%', height: 250 }}>
            <ResponsiveContainer>
              <BarChart data={analytics?.topics ?? []}>
                <XAxis dataKey="topicName" />
                <YAxis domain={[0, 100]} />
                <Tooltip />
                <Bar dataKey="accuracyPercent" fill="#047857" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Personalized AI Practice &amp; Next Curriculum Actions">
          {practice?.summary && (
            <div
              className="card"
              style={{
                background: '#eff6ff',
                borderColor: '#bfdbfe',
                fontSize: 13,
                color: '#1e3a8a',
                marginBottom: 12,
              }}
            >
              {practice.summary}
            </div>
          )}

          {(analytics?.strongTopics?.length ?? 0) > 0 && (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Strong Topics</div>
              <div className="filter-group">
                {analytics!.strongTopics.map((st) => (
                  <span key={st.topicId} className="badge badge-success">
                    {st.topicName}: {st.accuracyPercent}%
                  </span>
                ))}
              </div>
            </div>
          )}

          {analytics?.weakTopics.length ? (
            <div style={{ marginBottom: 12 }}>
              <div style={{ fontSize: 12, fontWeight: 700, marginBottom: 6 }}>Weak Topics Needing Attention</div>
              <div className="filter-group">
                {analytics.weakTopics.map((wt) => (
                  <span key={wt.topicId} className="badge badge-danger">
                    {wt.topicName}: {wt.accuracyPercent}% accuracy
                  </span>
                ))}
              </div>
            </div>
          ) : (
            <p style={{ color: 'var(--text-muted)', fontSize: 13 }}>
              No weak topics flagged right now — keep completing syllabus tasks &amp; tests.
            </p>
          )}

          {(practice?.recommendedPracticeItems?.length ?? 0) > 0 && (
            <div className="form-grid" style={{ marginBottom: 14 }}>
              <strong style={{ fontSize: 13 }}>Syllabus &amp; Home Study Priorities</strong>
              {practice!.recommendedPracticeItems.map((item) => (
                <div key={item.id} style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
                  <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
                    <strong>{item.title}</strong>
                    <StatusBadge value={item.sourceType} />
                  </div>
                  <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>{item.reason}</div>
                  {item.linkAvailable && item.url && (
                    <a
                      href={item.url}
                      target="_blank"
                      rel="noreferrer"
                      style={{ fontSize: 12, display: 'inline-block', marginTop: 4 }}
                    >
                      Open Verified Practice Resource ↗
                    </a>
                  )}
                </div>
              ))}
            </div>
          )}

          <div className="form-grid">
            {(practice?.recommendedQuestions?.length ?? 0) > 0 && (
              <strong style={{ fontSize: 13 }}>Targeted Coding Problems</strong>
            )}
            {practice?.recommendedQuestions?.map((q) => (
              <div key={q.id} style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
                <strong>{q.title}</strong> <StatusBadge value={q.difficulty} />{' '}
                <span style={{ fontSize: 12, color: 'var(--text-muted)' }}>({q.topicName})</span>
              </div>
            ))}
          </div>
        </Card>

        <Card title="Badges & Learning Streak">
          <p>
            Current Streak: <strong>{analytics?.streak.currentStreak ?? 0}</strong> days • Longest:{' '}
            <strong>{analytics?.streak.longestStreak ?? 0}</strong> days
          </p>
          <div className="filter-group">
            {analytics?.badges.map((b) => (
              <span
                key={b.id}
                className={`badge ${b.earnedAt ? 'badge-success' : 'badge-warning'}`}
              >
                {b.name} {b.earnedAt ? '✓' : '(Locked)'}
              </span>
            ))}
          </div>
        </Card>
      </div>
    </StateView>
  );
}

export function NotificationsPage() {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [page, setPage] = useState(1);

  const notifQuery = useQuery({
    queryKey: ['notifications', page],
    queryFn: () => apiClient.listNotifications({ page, limit: 20 }),
  });

  const markRead = useMutation({
    mutationFn: (id: number) => apiClient.markNotificationRead(id),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['notifications'] }),
  });

  const handleOpenTarget = (n: {
    id: number;
    isRead: boolean;
    category: string;
    referenceId?: number | null;
    targetPath?: string | null;
  }) => {
    if (!n.isRead) markRead.mutate(n.id);
    if (n.targetPath) {
      navigate(n.targetPath);
    } else if (n.category.startsWith('CONTEST') && n.referenceId) {
      navigate(`/student/contests/${n.referenceId}`);
    } else if (n.category.startsWith('CONTEST')) {
      navigate('/student/contests');
    } else if (n.category.startsWith('ASSESSMENT')) {
      navigate('/student/assessments');
    } else if (n.category === 'DAILY_TASK_REMINDER' || n.category === 'MASTER_TIMETABLE') {
      navigate('/student/roadmap');
    }
  };

  return (
    <Card title="Notifications">
      <StateView
        loading={notifQuery.isLoading}
        error={notifQuery.error}
        empty={notifQuery.data?.data.length === 0}
      >
        <div className="form-grid">
          {notifQuery.data?.data.map((n) => {
            const hasNav =
              Boolean(n.targetPath) ||
              n.category.startsWith('CONTEST') ||
              n.category.startsWith('ASSESSMENT') ||
              n.category === 'DAILY_TASK_REMINDER' ||
              n.category === 'MASTER_TIMETABLE';
            return (
              <div
                key={n.id}
                onClick={hasNav ? () => handleOpenTarget(n) : undefined}
                style={{
                  padding: 12,
                  border: '1px solid var(--border)',
                  borderRadius: 8,
                  background: n.isRead ? '#fff' : 'var(--primary-soft)',
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  gap: 12,
                  cursor: hasNav ? 'pointer' : 'default',
                }}
              >
                <div style={{ flex: 1 }}>
                  <strong>{n.title}</strong> <span className="badge badge-info">{n.category}</span>
                  <div style={{ fontSize: 13, marginTop: 4 }}>{n.message}</div>
                </div>
                <div className="filter-group" onClick={(e) => e.stopPropagation()}>
                  {hasNav && (
                    <button
                      type="button"
                      className="btn-primary btn-sm"
                      onClick={() => handleOpenTarget(n)}
                    >
                      {n.category.startsWith('CONTEST') ? 'Open Contest →' : 'Open →'}
                    </button>
                  )}
                  {!n.isRead && (
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => markRead.mutate(n.id)}
                    >
                      Mark Read
                    </button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
        <PaginationControls pagination={notifQuery.data?.pagination} onPageChange={setPage} />
      </StateView>
    </Card>
  );
}

export function StudentProfilePage() {
  const qc = useQueryClient();
  const { user, markPasswordChanged, updateUserProfileState } = useAuth();
  const fileRef = useRef<HTMLInputElement | null>(null);
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [profileErr, setProfileErr] = useState<string | null>(null);
  const [avatarBusy, setAvatarBusy] = useState(false);
  const [pwdForm, setPwdForm] = useState({ current: '', next: '', confirm: '' });
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ['student-profile'],
    queryFn: () => apiClient.getStudentProfile(),
  });

  const updateMutation = useMutation({
    mutationFn: () => {
      const nextPhone = phone.trim();
      if (nextPhone && !/^[0-9+\-\s()]{7,20}$/.test(nextPhone)) {
        throw new Error('Phone number must be 7-20 valid digits/characters');
      }
      return apiClient.updateMyProfile({
        fullName: fullName.trim() || undefined,
        phone: nextPhone || undefined,
      });
    },
    onSuccess: (res) => {
      setProfileErr(null);
      setSavedMsg('Profile updated.');
      updateUserProfileState(res.data);
      void qc.invalidateQueries({ queryKey: ['student-profile'] });
    },
    onError: (err) => {
      setSavedMsg(null);
      setProfileErr(err instanceof Error ? err.message : 'Failed to update profile');
    },
  });

  const handleAvatarUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setProfileErr(null);
    setSavedMsg(null);
    if (!/^image\/(png|jpeg|jpg|webp|gif)$/i.test(file.type)) {
      setProfileErr('Please select a PNG, JPEG, WebP, or GIF image.');
      return;
    }
    setAvatarBusy(true);
    try {
      const dataUrl = await fileToResizedAvatarDataUrl(file);
      const res = await apiClient.updateMyProfile({ avatarData: dataUrl });
      updateUserProfileState(res.data);
      setSavedMsg('Profile picture uploaded.');
      void qc.invalidateQueries({ queryKey: ['student-profile'] });
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to upload profile picture');
    } finally {
      setAvatarBusy(false);
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleRemoveAvatar = async () => {
    setProfileErr(null);
    setSavedMsg(null);
    setAvatarBusy(true);
    try {
      const res = await apiClient.removeMyAvatar();
      updateUserProfileState(res.data);
      setSavedMsg('Profile picture removed.');
      void qc.invalidateQueries({ queryKey: ['student-profile'] });
    } catch (err) {
      setProfileErr(err instanceof Error ? err.message : 'Failed to remove profile picture');
    } finally {
      setAvatarBusy(false);
    }
  };

  const changePwdMutation = useMutation({
    mutationFn: () => apiClient.changePassword(pwdForm.current, pwdForm.next),
    onSuccess: () => {
      setPwdErr(null);
      setPwdMsg('Password changed successfully.');
      setPwdForm({ current: '', next: '', confirm: '' });
      markPasswordChanged();
    },
    onError: (err) => {
      setPwdMsg(null);
      setPwdErr(err instanceof Error ? err.message : 'Password change failed');
    },
  });

  const profile = (profileQuery.data?.data ?? {}) as Record<string, string | null>;
  const avatarSrc = (profile.avatar_data as string | null) ?? user?.avatarData ?? null;

  return (
    <div className="form-grid">
      <Card title="My Academic Profile">
        <StateView loading={profileQuery.isLoading} error={profileQuery.error}>
          <div style={{ display: 'flex', alignItems: 'center', gap: 16, marginBottom: 16, flexWrap: 'wrap' }}>
            {avatarSrc ? (
              <img
                src={avatarSrc}
                alt={profile.full_name ?? 'Student Avatar'}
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
                {(profile.full_name ?? user?.fullName ?? 'S').slice(0, 1).toUpperCase()}
              </div>
            )}
            <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap' }}>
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
                disabled={avatarBusy}
                onClick={() => fileRef.current?.click()}
              >
                {avatarSrc ? 'Replace Photo' : 'Upload Photo'}
              </button>
              {avatarSrc && (
                <button
                  type="button"
                  className="btn-danger btn-sm"
                  disabled={avatarBusy}
                  onClick={() => void handleRemoveAvatar()}
                >
                  Remove Photo
                </button>
              )}
            </div>
          </div>

          <div className="grid-kpi">
            <div>
              <div className="kpi-label">Roll Number</div>
              <div>
                <code>{profile.roll_number}</code>
              </div>
            </div>
            <div>
              <div className="kpi-label">Department</div>
              <div>{profile.department_code}</div>
            </div>
            <div>
              <div className="kpi-label">Batch</div>
              <div>{profile.batch_name ?? 'Unassigned'}</div>
            </div>
            <div>
              <div className="kpi-label">Email</div>
              <div>{profile.email}</div>
            </div>
            <div>
              <div className="kpi-label">Phone</div>
              <div>{profile.phone ?? 'Not provided'}</div>
            </div>
          </div>

          <form
            className="form-grid"
            style={{ maxWidth: 420 }}
            onSubmit={(e) => {
              e.preventDefault();
              updateMutation.mutate();
            }}
          >
            <div className="form-field">
              <label>Update Display Name</label>
              <input
                placeholder={profile.full_name ?? 'Full Name'}
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
              />
            </div>
            <div className="form-field">
              <label>Phone Number</label>
              <input
                placeholder={profile.phone ?? 'Enter phone number (e.g. +91 9876543210)'}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-primary" disabled={updateMutation.isPending}>
              {updateMutation.isPending ? 'Saving...' : 'Save Profile'}
            </button>
            {profileErr && <span className="error-text">{profileErr}</span>}
            {savedMsg && <span style={{ color: 'var(--success)', fontSize: 13 }}>{savedMsg}</span>}
          </form>
        </StateView>
      </Card>

      <Card title="Change Account Password">
        <form
          className="form-grid"
          style={{ maxWidth: 420 }}
          onSubmit={(e) => {
            e.preventDefault();
            setPwdErr(null);
            setPwdMsg(null);
            if (pwdForm.next.length < 6) {
              setPwdErr('New password must be at least 6 characters');
              return;
            }
            if (pwdForm.next !== pwdForm.confirm) {
              setPwdErr('New passwords do not match');
              return;
            }
            changePwdMutation.mutate();
          }}
        >
          <div className="form-field">
            <label>Current Password</label>
            <input
              type="password"
              placeholder="Default on first login: nec@123"
              value={pwdForm.current}
              onChange={(e) => setPwdForm({ ...pwdForm, current: e.target.value })}
              required
            />
          </div>
          <div className="form-field">
            <label>New Password</label>
            <input
              type="password"
              value={pwdForm.next}
              onChange={(e) => setPwdForm({ ...pwdForm, next: e.target.value })}
              required
            />
          </div>
          <div className="form-field">
            <label>Confirm New Password</label>
            <input
              type="password"
              value={pwdForm.confirm}
              onChange={(e) => setPwdForm({ ...pwdForm, confirm: e.target.value })}
              required
            />
          </div>
          <button type="submit" className="btn-primary" disabled={changePwdMutation.isPending}>
            {changePwdMutation.isPending ? 'Updating...' : 'Update Password'}
          </button>
          {pwdErr && <span className="error-text">{pwdErr}</span>}
          {pwdMsg && <span style={{ color: 'var(--success)', fontSize: 13 }}>{pwdMsg}</span>}
        </form>
      </Card>
    </div>
  );
}
