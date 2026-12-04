import { useQuery } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function StudentDashboardPage() {
  const dashQuery = useQuery({
    queryKey: ['student-dashboard'],
    queryFn: () => apiClient.getStudentDashboard(),
  });

  const analyticsQuery = useQuery({
    queryKey: ['student-analytics'],
    queryFn: () => apiClient.getStudentAnalytics(),
  });

  const data = (dashQuery.data?.data ?? {}) as {
    streak?: { currentStreak: number; longestStreak: number };
    weakTopics?: Array<{ topicId: number; topicName: string; accuracyPercent: number }>;
    badgesEarnedCount?: number;
    todayPlan?: { academicDayNumber: number; title: string; scheduledDate: string } | null;
    activeContests?: Array<{ id: number; title: string; endTime: string; status: string }>;
    studyPlanStats?: {
      totalTasks: number;
      completedTasks: number;
      pendingTasks: number;
      completionPercent: number;
      nextTasks: Array<{
        id: number;
        academicDayNumber: number;
        subjectName: string;
        courseCode: string | null;
        topicName: string;
      }>;
    };
  };

  const sp = data.studyPlanStats;

  return (
    <StateView loading={dashQuery.isLoading} error={dashQuery.error}>
      <div className="grid-kpi">
        <div className="card">
          <div className="kpi-label">Current Streak</div>
          <div className="kpi-value">{data.streak?.currentStreak ?? 0} days</div>
        </div>
        <div className="card">
          <div className="kpi-label">Longest Streak</div>
          <div className="kpi-value">{data.streak?.longestStreak ?? 0} days</div>
        </div>
        <div className="card">
          <div className="kpi-label">Badges Earned</div>
          <div className="kpi-value">{data.badgesEarnedCount ?? 0}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Weak Topics</div>
          <div className="kpi-value">{data.weakTopics?.length ?? 0}</div>
        </div>
      </div>

      <Card
        title="Personalized Study Plan Progress"
        actions={
          <Link className="btn-primary btn-sm" to="/student/roadmap" style={{ textDecoration: 'none' }}>
            Open Full Study Plan
          </Link>
        }
      >
        <div style={{ marginBottom: 10 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: 13, marginBottom: 6 }}>
            <span>
              Completed <strong>{sp?.completedTasks ?? 0}</strong> of{' '}
              <strong>{sp?.totalTasks ?? 0}</strong> tasks ({sp?.pendingTasks ?? 0} pending)
            </span>
            <strong>{sp?.completionPercent ?? 0}%</strong>
          </div>
          <div style={{ height: 10, background: 'var(--border)', borderRadius: 999, overflow: 'hidden' }}>
            <div
              style={{
                width: `${sp?.completionPercent ?? 0}%`,
                height: '100%',
                background: 'var(--success)',
              }}
            />
          </div>
        </div>
        {sp?.nextTasks && sp.nextTasks.length > 0 && (
          <div className="form-grid" style={{ gap: 8 }}>
            {sp.nextTasks.map((t) => (
              <div key={t.id} style={{ fontSize: 13 }}>
                <strong>Day {t.academicDayNumber}:</strong> {t.subjectName}{' '}
                {t.courseCode ? <code>({t.courseCode})</code> : null} — {t.topicName}
              </div>
            ))}
          </div>
        )}
      </Card>

      <Card title="Topic-Wise Accuracy (%)">
        <div style={{ width: '100%', height: 240 }}>
          <ResponsiveContainer>
            <BarChart data={analyticsQuery.data?.data.topics ?? []}>
              <XAxis dataKey="topicName" />
              <YAxis domain={[0, 100]} />
              <Tooltip />
              <Bar dataKey="accuracyPercent" fill="#047857" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Today's Batch Timetable">
        {data.todayPlan ? (
          <div>
            <strong>
              Day {data.todayPlan.academicDayNumber}: {data.todayPlan.title}
            </strong>{' '}
            <span style={{ color: 'var(--text-muted)' }}>({data.todayPlan.scheduledDate})</span>
          </div>
        ) : (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>
            No batch timetable entries published yet.
          </p>
        )}
      </Card>

      <Card title="Weekly Contests">
        {data.activeContests && data.activeContests.length > 0 ? (
          <div className="form-grid">
            {data.activeContests.map((c) => (
              <div key={c.id} className="toolbar" style={{ marginBottom: 0 }}>
                <div>
                  <strong>{c.title}</strong> <StatusBadge value={c.status} />
                </div>
                <Link
                  className="btn-primary btn-sm"
                  to={`/student/contests/${c.id}`}
                  style={{ textDecoration: 'none' }}
                >
                  Open Contest IDE
                </Link>
              </div>
            ))}
          </div>
        ) : (
          <p style={{ margin: 0, color: 'var(--text-muted)' }}>No active contests right now.</p>
        )}
      </Card>
    </StateView>
  );
}
