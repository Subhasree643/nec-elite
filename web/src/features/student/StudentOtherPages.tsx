import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { useAuth } from '../../app/AuthContext';
import { apiClient } from '../../services/api';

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
  const practice = (practiceQuery.data?.data ?? {}) as {
    recommendedQuestions?: Array<{ id: number; title: string; difficulty: string; topicName: string }>;
  };

  return (
    <StateView loading={analyticsQuery.isLoading} error={analyticsQuery.error}>
      <div className="form-grid">
        <Card title="Topic-Wise Performance">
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

        <Card title="Weak Topics & AI Personalized Practice">
          {analytics?.weakTopics.length ? (
            <div className="filter-group" style={{ marginBottom: 12 }}>
              {analytics.weakTopics.map((wt) => (
                <span key={wt.topicId} className="badge badge-danger">
                  {wt.topicName}: {wt.accuracyPercent}% accuracy
                </span>
              ))}
            </div>
          ) : (
            <p style={{ color: 'var(--text-muted)' }}>No weak topics detected yet.</p>
          )}
          <div className="form-grid">
            {practice.recommendedQuestions?.map((q) => (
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
  const { markPasswordChanged } = useAuth();
  const [fullName, setFullName] = useState('');
  const [phone, setPhone] = useState('');
  const [savedMsg, setSavedMsg] = useState<string | null>(null);
  const [pwdForm, setPwdForm] = useState({ current: '', next: '', confirm: '' });
  const [pwdMsg, setPwdMsg] = useState<string | null>(null);
  const [pwdErr, setPwdErr] = useState<string | null>(null);

  const profileQuery = useQuery({
    queryKey: ['student-profile'],
    queryFn: () => apiClient.getStudentProfile(),
  });

  const updateMutation = useMutation({
    mutationFn: () =>
      apiClient.updateStudentProfile({
        fullName: fullName || undefined,
        phone: phone || undefined,
      }),
    onSuccess: () => {
      setSavedMsg('Profile updated.');
      void qc.invalidateQueries({ queryKey: ['student-profile'] });
    },
  });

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

  const profile = (profileQuery.data?.data ?? {}) as Record<string, string>;

  return (
    <div className="form-grid">
      <Card title="My Academic Profile">
        <StateView loading={profileQuery.isLoading} error={profileQuery.error}>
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
              <label>Phone</label>
              <input
                placeholder={profile.phone ?? 'Phone number'}
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
              />
            </div>
            <button type="submit" className="btn-primary" disabled={updateMutation.isPending}>
              Save Profile
            </button>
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
