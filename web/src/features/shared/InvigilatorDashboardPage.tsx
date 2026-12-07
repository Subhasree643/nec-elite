import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

interface Props {
  rolePrefix: 'admin' | 'coordinator';
}

export function InvigilatorDashboardPage({ rolePrefix }: Props) {
  const qc = useQueryClient();
  const [batchId, setBatchId] = useState<string>('');
  const [activeOnly, setActiveOnly] = useState<boolean>(false);
  const [selectedSessionId, setSelectedSessionId] = useState<number | null>(null);
  const [resetMsg, setResetMsg] = useState<string | null>(null);

  const resetMutation = useMutation({
    mutationFn: async (s: {
      assessmentId: number | null;
      contestId: number | null;
      studentId: number;
    }) => {
      const reason = 'Admin authorized attempt unlock after fullscreen termination review';
      if (s.assessmentId) {
        return apiClient.resetStudentAssessmentAttempt(s.assessmentId, s.studentId, reason);
      }
      if (s.contestId) {
        return apiClient.resetStudentContestLock(s.contestId, s.studentId, reason);
      }
      throw new Error('Missing exam identifier');
    },
    onSuccess: () => {
      setResetMsg('Exam access reset cleanly; student can restart with proctoring logs preserved.');
      void qc.invalidateQueries({ queryKey: [rolePrefix, 'invigilation-sessions'] });
    },
  });

  const batchesQuery = useQuery({
    queryKey: [rolePrefix, 'invigilation-batches'],
    queryFn: () => apiClient.listBatches(rolePrefix, { page: 1, limit: 100 }),
  });

  const sessionsQuery = useQuery({
    queryKey: [rolePrefix, 'invigilation-sessions', batchId, activeOnly],
    queryFn: () =>
      apiClient.listInvigilationSessions(rolePrefix, {
        batchId: batchId ? Number(batchId) : undefined,
        activeOnly,
      }),
    refetchInterval: 8_000,
  });

  const eventsQuery = useQuery({
    queryKey: [rolePrefix, 'invigilation-events', selectedSessionId],
    queryFn: () => apiClient.getInvigilationSessionEvents(rolePrefix, selectedSessionId!),
    enabled: selectedSessionId != null,
    refetchInterval: 8_000,
  });

  const sessions = sessionsQuery.data?.data ?? [];

  return (
    <div className="form-grid">
      <Card
        title="Live Invigilator Monitoring &amp; Proctoring Audit"
        actions={
          <span className="badge badge-info">Auto-refreshes every 8s • Ephemeral live frames only</span>
        }
      >
        <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: 13 }}>
          Authorized view of live student assessment/contest invigilation status, camera state, temporary live
          monitoring frames (automatically deleted upon exam completion — zero video recording), tab-switch counts,
          and copy/paste/proctoring event logs. Single accidental focus loss never auto-disqualifies a student;
          repeated violations (3+) are flagged for Coordinator/Admin review.
        </p>

        <div className="toolbar">
          <div className="filter-group">
            <select value={batchId} onChange={(e) => setBatchId(e.target.value)}>
              <option value="">All Accessible Batches</option>
              {(batchesQuery.data?.data ?? []).map((b) => (
                <option key={b.id} value={b.id}>
                  {b.name}
                </option>
              ))}
            </select>
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={activeOnly}
                onChange={(e) => setActiveOnly(e.target.checked)}
              />
              In-Progress Sessions Only
            </label>
          </div>
        </div>
        {resetMsg && <div style={{ color: 'var(--success)', fontSize: 13, marginBottom: 8 }}>{resetMsg}</div>}

        <StateView
          loading={sessionsQuery.isLoading}
          error={sessionsQuery.error}
          empty={sessions.length === 0}
          emptyMessage="No proctoring sessions found for the selected filter."
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Student</th>
                  <th>Dept / Batch</th>
                  <th>Exam / Contest</th>
                  <th>Exam Status</th>
                  <th>Camera</th>
                  <th>Live Preview Frame</th>
                  <th>Tab Switches</th>
                  <th>Fullscreen Exits</th>
                  <th>Copy/Paste</th>
                  <th>Flagged / Termination</th>
                  <th>Events</th>
                </tr>
              </thead>
              <tbody>
                {sessions.map((s) => (
                  <tr key={s.id}>
                    <td>
                      <strong>{s.rollNumber}</strong>
                      <div style={{ fontSize: 12 }}>{s.studentName}</div>
                    </td>
                    <td>
                      <div>{s.departmentCode}</div>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>{s.batchName ?? '—'}</div>
                    </td>
                    <td>
                      <strong>{s.examTitle}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Started {new Date(s.startedAt).toLocaleTimeString()}
                      </div>
                    </td>
                    <td>
                      <StatusBadge value={s.isTerminated && !s.resetAt ? 'REJECTED' : s.examStatus} />
                    </td>
                    <td>
                      <StatusBadge value={s.cameraStatus} />
                    </td>
                    <td>
                      {s.examStatus === 'IN_PROGRESS' && s.latestSnapshotBase64 ? (
                        <img
                          src={s.latestSnapshotBase64}
                          alt={`Live feed for ${s.rollNumber}`}
                          style={{
                            width: 96,
                            height: 64,
                            objectFit: 'cover',
                            borderRadius: 6,
                            border: '1px solid var(--border)',
                          }}
                        />
                      ) : (
                        <span style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                          {s.examStatus === 'IN_PROGRESS' ? 'No frame yet' : 'Wiped after submission'}
                        </span>
                      )}
                    </td>
                    <td>{s.tabSwitchCount}</td>
                    <td>
                      <strong>{s.fullscreenExitCount ?? 0}</strong> / 3
                    </td>
                    <td>{s.copyPasteCount}</td>
                    <td>
                      <StatusBadge
                        value={s.isTerminated ? (s.resetAt ? 'APPROVED' : 'REJECTED') : s.flaggedForReview ? 'FLAGGED' : 'CLEAR'}
                      />
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {s.isTerminated
                          ? s.resetAt
                            ? 'Reset by Admin'
                            : s.terminatedReason ?? 'Terminated & Blocked'
                          : `${s.violationCount} warnings`}
                      </div>
                    </td>
                    <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() =>
                          setSelectedSessionId(selectedSessionId === s.id ? null : s.id)
                        }
                      >
                        {selectedSessionId === s.id ? 'Hide Logs' : 'Inspect Events'}
                      </button>
                      {rolePrefix === 'admin' && s.isTerminated && !s.resetAt && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          disabled={resetMutation.isPending}
                          onClick={() => {
                            if (
                              window.confirm(
                                `Reset blocked attempt for ${s.rollNumber} (${s.examTitle})?`,
                              )
                            ) {
                              resetMutation.mutate({
                                assessmentId: s.assessmentId,
                                contestId: s.contestId,
                                studentId: s.studentId,
                              });
                            }
                          }}
                        >
                          Reset Attempt
                        </button>
                      )}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </StateView>
      </Card>

      {selectedSessionId != null && (
        <Card title={`Proctoring Event Log — Session #${selectedSessionId}`}>
          <StateView
            loading={eventsQuery.isLoading}
            error={eventsQuery.error}
            empty={(eventsQuery.data?.data ?? []).length === 0}
            emptyMessage="No events logged in this session yet."
          >
            <div className="form-grid" style={{ gap: 6 }}>
              {(eventsQuery.data?.data ?? []).map((ev) => (
                <div
                  key={ev.id}
                  style={{
                    fontSize: 13,
                    padding: 8,
                    border: '1px solid var(--border)',
                    borderRadius: 6,
                    display: 'flex',
                    justifyContent: 'space-between',
                    gap: 12,
                  }}
                >
                  <div>
                    <StatusBadge value={ev.severity} /> <strong>{ev.eventType}</strong>
                    {ev.details ? ` — ${ev.details}` : ''}
                  </div>
                  <code>{new Date(ev.occurredAt).toLocaleTimeString()}</code>
                </div>
              ))}
            </div>
          </StateView>
        </Card>
      )}
    </div>
  );
}
