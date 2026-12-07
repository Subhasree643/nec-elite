import { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function AdminDashboardPage() {
  const [selectedBatchId, setSelectedBatchId] = useState<number | ''>('');

  const batchesListQuery = useQuery({
    queryKey: ['admin-dashboard-batches'],
    queryFn: () => apiClient.listBatches('admin', { page: 1, limit: 100 }),
  });

  const batchParam = selectedBatchId === '' ? undefined : selectedBatchId;

  const dashQuery = useQuery({
    queryKey: ['admin-dashboard', batchParam ?? 'ALL'],
    queryFn: () => apiClient.getAdminDashboard(batchParam),
  });

  const reportsQuery = useQuery({
    queryKey: ['admin-batch-reports', batchParam ?? 'ALL'],
    queryFn: () => apiClient.getBatchReports('admin', batchParam),
  });

  const notifLogQuery = useQuery({
    queryKey: ['admin-notification-history', batchParam ?? 'ALL'],
    queryFn: () => apiClient.listAdminNotificationHistory({ page: 1, limit: 8, batchId: batchParam }),
  });

  const stats = dashQuery.data?.data;
  const scoreData = (reportsQuery.data?.data ?? []).map((r) => ({
    batchName: r.batchName,
    averageScore: Number(r.averageScore ?? 0),
  }));

  return (
    <div className="form-grid">
      <Card
        title="Batch Filter & Platform Overview"
        actions={
          <div className="filter-group">
            <label htmlFor="admin-batch-filter" style={{ fontSize: 13, fontWeight: 600 }}>
              Select Batch:
            </label>
            <select
              id="admin-batch-filter"
              value={selectedBatchId}
              onChange={(e) => setSelectedBatchId(e.target.value ? Number(e.target.value) : '')}
            >
              <option value="">All Batches</option>
              {(batchesListQuery.data?.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name} ({b.academicYear} — {b.departmentCode})
                </option>
              ))}
            </select>
          </div>
        }
      >
        <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
          {stats?.selectedBatchName
            ? `Showing isolated analytics, students, department counts, assessments, and contests strictly for batch: ${stats.selectedBatchName}.`
            : 'Showing platform-wide statistics across all active batches.'}
        </div>
      </Card>

      <StateView loading={dashQuery.isLoading} error={dashQuery.error}>
        <div className="grid-kpi">
          <div className="card">
            <div className="kpi-label">Students (Active / Pending / Inactive)</div>
            <div className="kpi-value">{stats?.students ?? 0}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Active: {stats?.studentsActive ?? 0} • Pending: {stats?.studentsPending ?? 0} • Inactive:{' '}
              {stats?.studentsInactive ?? 0}
            </div>
          </div>

          <div className="card">
            <div className="kpi-label">Coordinators (Active / Inactive)</div>
            <div className="kpi-value">{stats?.coordinators ?? 0}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Active: {stats?.coordinatorsActive ?? 0} • Inactive: {stats?.coordinatorsInactive ?? 0}
            </div>
          </div>

          <div className="card">
            <div className="kpi-label">Today&apos;s Scheduled Activities</div>
            <div className="kpi-value">{stats?.todayScheduledActivities ?? 0}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Pending Schedule Approvals: {stats?.pendingScheduleApprovals ?? 0}
            </div>
          </div>

          <div className="card">
            <div className="kpi-label">Assessment Performance</div>
            <div className="kpi-value">
              {stats?.assessmentPerformanceSummary?.averagePercentScore ?? 0}%
            </div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Attempts: {stats?.assessmentPerformanceSummary?.totalAttempts ?? 0} • Passed:{' '}
              {stats?.assessmentPerformanceSummary?.passedCount ?? 0}
            </div>
          </div>

          <div className="card">
            <div className="kpi-label">Weekly Contests</div>
            <div className="kpi-value">{stats?.contests ?? 0}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Published: {stats?.contestsPublished ?? 0} • Pending Approval:{' '}
              {stats?.contestsPendingApproval ?? 0}
            </div>
          </div>

          <div className="card">
            <div className="kpi-label">48h Student Logins & Upcoming Tests</div>
            <div className="kpi-value">{stats?.activeLoginSessions48h ?? 0}</div>
            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginTop: 4 }}>
              Upcoming Assessments: {stats?.upcomingAssessmentsCount ?? 0} • Approved Qs:{' '}
              {stats?.questionsApproved ?? 0}
            </div>
          </div>
        </div>
      </StateView>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(340px, 1fr))', gap: 16 }}>
        <Card title="Students per Batch">
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={stats?.batchDistribution ?? []}>
                <XAxis dataKey="batchName" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="studentCount" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Department-Wise Student Distribution">
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={stats?.departmentDistribution ?? []}>
                <XAxis dataKey="departmentCode" />
                <YAxis allowDecimals={false} />
                <Tooltip />
                <Bar dataKey="studentCount" fill="#7c3aed" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>

        <Card title="Batch Average Coding Score">
          <div style={{ width: '100%', height: 240 }}>
            <ResponsiveContainer>
              <BarChart data={scoreData}>
                <XAxis dataKey="batchName" />
                <YAxis domain={[0, 100]} />
                <Tooltip />
                <Bar dataKey="averageScore" fill="#047857" radius={[6, 6, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          </div>
        </Card>
      </div>

      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit, minmax(360px, 1fr))', gap: 16 }}>
        <Card title="Upcoming Assessments">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Title</th>
                  <th>Batch / Dept</th>
                  <th>Scheduled Date</th>
                </tr>
              </thead>
              <tbody>
                {(stats?.upcomingAssessments ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={3} style={{ color: 'var(--text-muted)' }}>
                      No upcoming assessments scheduled yet.
                    </td>
                  </tr>
                ) : (
                  (stats?.upcomingAssessments ?? []).map((a) => (
                    <tr key={a.id}>
                      <td>
                        <strong>{a.title}</strong>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          {a.assessmentKind.replace(/_/g, ' ')}
                        </div>
                      </td>
                      <td>
                        {a.batchName} {a.departmentCode ? `(${a.departmentCode})` : '(All Depts)'}
                      </td>
                      <td>{a.scheduledDate}</td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>

        <Card title="Weekly Contest Status">
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Contest</th>
                  <th>Batch</th>
                  <th>Participants</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {(stats?.weeklyContestStatuses ?? []).length === 0 ? (
                  <tr>
                    <td colSpan={4} style={{ color: 'var(--text-muted)' }}>
                      No contests created or auto-generated yet.
                    </td>
                  </tr>
                ) : (
                  (stats?.weeklyContestStatuses ?? []).map((c) => (
                    <tr key={c.id}>
                      <td>
                        <strong>{c.title}</strong>
                        {c.weekNumber ? (
                          <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                            Week {c.weekNumber}
                          </div>
                        ) : null}
                      </td>
                      <td>{c.batchName}</td>
                      <td>{c.participantsCount}</td>
                      <td>
                        <StatusBadge value={c.status} />
                      </td>
                    </tr>
                  ))
                )}
              </tbody>
            </table>
          </div>
        </Card>
      </div>

      <Card title="Notification Delivery Status & Audit Log">
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Target Batch / Dept</th>
                <th>Category</th>
                <th>Delivered / Recipients</th>
                <th>Read</th>
                <th>Dispatched At</th>
              </tr>
            </thead>
            <tbody>
              {(notifLogQuery.data?.data ?? []).length === 0 ? (
                <tr>
                  <td colSpan={6} style={{ color: 'var(--text-muted)' }}>
                    No notifications dispatched yet.
                  </td>
                </tr>
              ) : (
                (notifLogQuery.data?.data ?? []).map((n) => (
                  <tr key={n.id}>
                    <td>
                      <strong>{n.title}</strong>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>{n.message}</div>
                    </td>
                    <td>
                      {n.batchName ?? 'Platform'}
                      {n.departmentCode ? ` (${n.departmentCode})` : ''}
                    </td>
                    <td>{n.category}</td>
                    <td>
                      <span className="badge badge-success">
                        {n.deliveredCount} / {n.recipientCount} DELIVERED
                      </span>
                    </td>
                    <td>{n.readCount}</td>
                    <td>
                      {n.dispatchedAt
                        ? new Date(n.dispatchedAt).toLocaleString()
                        : new Date(n.createdAt).toLocaleString()}
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </Card>
    </div>
  );
}
