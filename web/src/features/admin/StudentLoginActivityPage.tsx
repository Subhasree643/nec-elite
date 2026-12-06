import React, { useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { ChevronDown, ChevronRight, Download } from 'lucide-react';
import { Card, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

function formatDuration(seconds: number): string {
  if (!seconds || seconds <= 0) return '0 min';
  const hrs = Math.floor(seconds / 3600);
  const mins = Math.floor((seconds % 3600) / 60);
  const secs = seconds % 60;
  if (hrs > 0) return `${hrs}h ${mins}m`;
  if (mins > 0) return `${mins}m ${secs}s`;
  return `${secs}s`;
}

function toFriendlySectionName(rawPath: string): string {
  if (rawPath.includes('/roadmap')) return 'Learning Schedule & Home Plan';
  if (rawPath.includes('/assessments')) return 'Assessments & Aptitude';
  if (rawPath.includes('/contests')) return 'Weekly Contests';
  if (rawPath.includes('/analytics')) return 'Analytics & AI Practice';
  if (rawPath.includes('/submissions')) return 'Submissions';
  if (rawPath.includes('/notifications')) return 'Notifications';
  if (rawPath.includes('/profile')) return 'Profile';
  return 'Dashboard';
}

export function StudentLoginActivityPage() {
  const [batchId, setBatchId] = useState<string>('');
  const [departmentId, setDepartmentId] = useState<string>('');
  const [date, setDate] = useState<string>('');
  const [search, setSearch] = useState<string>('');
  const [expandedSessionId, setExpandedSessionId] = useState<number | null>(null);
  const [exporting, setExporting] = useState(false);
  const [exportErr, setExportErr] = useState<string | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['admin-batches-activity'],
    queryFn: () => apiClient.listBatches('admin', { page: 1, limit: 100 }),
  });

  const deptsQuery = useQuery({
    queryKey: ['admin-depts-activity'],
    queryFn: () => apiClient.listDepartments(),
  });

  const activityQuery = useQuery({
    queryKey: ['admin-login-activity', batchId, departmentId, date, search],
    queryFn: () =>
      apiClient.listAdminLoginActivity({
        batchId: batchId ? Number(batchId) : undefined,
        departmentId: departmentId ? Number(departmentId) : undefined,
        date: date || undefined,
        search: search.trim() || undefined,
      }),
    refetchInterval: 30_000,
  });

  const sessions = activityQuery.data?.data.sessions ?? [];
  const retentionHours = activityQuery.data?.data.retentionHours ?? 48;

  const handleExportExcel = async () => {
    setExportErr(null);
    setExporting(true);
    try {
      const blob = await apiClient.downloadLoginActivityExcel({
        batchId: batchId ? Number(batchId) : undefined,
        departmentId: departmentId ? Number(departmentId) : undefined,
        date: date || undefined,
        search: search.trim() || undefined,
      });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `student-login-activity-${date || 'last-48h'}.xlsx`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (err) {
      setExportErr(err instanceof Error ? err.message : 'Failed to export Excel');
    } finally {
      setExporting(false);
    }
  };

  return (
    <Card
      title="Student Login Activity Monitoring"
      actions={
        <div className="filter-group">
          <span className="badge badge-info">Auto-purged after {retentionHours}h</span>
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={exporting}
            onClick={() => void handleExportExcel()}
          >
            <Download size={14} /> {exporting ? 'Exporting...' : 'Export Excel (.xlsx)'}
          </button>
        </div>
      }
    >
      <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: 13 }}>
        Click any student row to expand or collapse session usage details. Records older than 48 hours are
        automatically deleted without touching student accounts or academic results.
      </p>

      <div className="toolbar">
        <div className="filter-group">
          <input
            placeholder="Search Student ID, Name or Email..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
          />
          <select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
            <option value="">All Batches</option>
            {(batchesQuery.data?.data ?? []).map((b) => (
              <option key={b.id} value={b.id}>
                {b.name}
              </option>
            ))}
          </select>
          <select value={departmentId} onChange={(e) => setDepartmentId(e.target.value)}>
            <option value="">All Departments</option>
            {(deptsQuery.data?.data ?? []).map((d) => (
              <option key={d.id} value={d.id}>
                {d.code} — {d.name}
              </option>
            ))}
          </select>
          <input type="date" value={date} onChange={(e) => setDate(e.target.value)} />
        </div>
      </div>

      {exportErr && <div className="error-text" style={{ marginBottom: 10 }}>{exportErr}</div>}

      <StateView
        loading={activityQuery.isLoading}
        error={activityQuery.error}
        empty={sessions.length === 0}
        emptyMessage="No student login activity recorded within the last 48 hours."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Student ID &amp; Name</th>
                <th>Dept / Batch</th>
                <th>Login Date</th>
                <th>Login / Logout</th>
                <th>Session Duration</th>
                <th>Daily Usage</th>
                <th>Sessions</th>
                <th>Last Activity</th>
              </tr>
            </thead>
            <tbody>
              {sessions.map((s) => {
                const isExpanded = expandedSessionId === s.sessionId;
                const friendlySections = Array.from(
                  new Set(s.pagesAccessed.map((p) => toFriendlySectionName(p))),
                );
                return (
                  <React.Fragment key={s.sessionId}>
                    <tr
                      onClick={() => setExpandedSessionId(isExpanded ? null : s.sessionId)}
                      style={{ cursor: 'pointer', background: isExpanded ? '#f8fafc' : undefined }}
                      title="Click to expand or collapse session details"
                    >
                      <td>
                        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                          {isExpanded ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                          <div>
                            <strong>{s.rollNumber}</strong>
                            <div style={{ fontSize: 12 }}>{s.studentName}</div>
                          </div>
                        </div>
                      </td>
                      <td>
                        <div>{s.departmentCode}</div>
                        <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.batchName ?? '—'}</div>
                      </td>
                      <td>{s.loginDate}</td>
                      <td>
                        <div>In: {new Date(s.loginTime).toLocaleTimeString()}</div>
                        <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                          Out: {s.logoutTime ? new Date(s.logoutTime).toLocaleTimeString() : 'Active'}
                        </div>
                      </td>
                      <td>
                        <strong>{formatDuration(s.sessionDurationSeconds)}</strong>
                      </td>
                      <td>{formatDuration(s.dailyUsageSeconds)}</td>
                      <td>{s.sessionsCountForDay}</td>
                      <td>{new Date(s.lastActivityTime).toLocaleTimeString()}</td>
                    </tr>
                    {isExpanded && (
                      <tr>
                        <td colSpan={8} style={{ background: '#f8fafc', padding: 12 }}>
                          <div style={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 12, fontSize: 13 }}>
                            <div>
                              <strong>Email:</strong> {s.email}
                            </div>
                            <div>
                              <strong>Session Status:</strong>{' '}
                              <StatusBadge value={s.isActive ? 'ACTIVE' : s.closeReason ?? 'CLOSED'} />
                            </div>
                            <div>
                              <strong>Sections Opened:</strong>{' '}
                              {friendlySections.length > 0 ? friendlySections.join(', ') : 'Dashboard'}
                            </div>
                          </div>
                        </td>
                      </tr>
                    )}
                  </React.Fragment>
                );
              })}
            </tbody>
          </table>
        </div>
      </StateView>
    </Card>
  );
}
