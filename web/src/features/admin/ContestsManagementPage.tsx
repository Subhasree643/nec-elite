import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function ContestsManagementPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [selectedContestId, setSelectedContestId] = useState<number | null>(null);
  const [lbFilter, setLbFilter] = useState({
    contestId: '',
    batchId: '',
    departmentId: '',
    weekNumber: '',
  });
  const [feedbackForm, setFeedbackForm] = useState({
    targetScope: 'BATCH' as 'INDIVIDUAL' | 'BATCH' | 'DEPARTMENT',
    batchId: '',
    departmentId: '',
    studentId: '',
    title: '',
    message: '',
  });
  const [feedbackNotice, setFeedbackNotice] = useState<string | null>(null);

  const deptsQuery = useQuery({
    queryKey: ['departments', 'admin'],
    queryFn: () => apiClient.listDepartments({ page: 1, limit: 100 }),
  });

  const batchesQuery = useQuery({
    queryKey: ['batches', 'admin'],
    queryFn: () => apiClient.listBatches('admin', { page: 1, limit: 100 }),
  });

  const contestsQuery = useQuery({
    queryKey: ['admin-contests', page],
    queryFn: () => apiClient.listAdminContests({ page, limit: 20 }),
  });

  const analysisQuery = useQuery({
    queryKey: ['admin-contest-analysis', selectedContestId],
    enabled: selectedContestId !== null,
    queryFn: () => apiClient.getAdminContestAnalysis(selectedContestId!),
  });

  const feedbackHistoryQuery = useQuery({
    queryKey: ['admin-feedback-history'],
    queryFn: () => apiClient.listAdminFeedbackHistory({ page: 1, limit: 10 }),
  });

  const adminLeaderboardQuery = useQuery({
    queryKey: ['admin-contest-leaderboard', lbFilter],
    queryFn: () =>
      apiClient.getAdminContestLeaderboard({
        contestId: lbFilter.contestId ? Number(lbFilter.contestId) : undefined,
        batchId: lbFilter.batchId ? Number(lbFilter.batchId) : undefined,
        departmentId: lbFilter.departmentId ? Number(lbFilter.departmentId) : undefined,
        weekNumber: lbFilter.weekNumber ? Number(lbFilter.weekNumber) : undefined,
      }),
  });

  const sendFeedbackMutation = useMutation({
    mutationFn: () =>
      apiClient.sendAdminFeedback({
        targetScope: feedbackForm.targetScope,
        batchId: feedbackForm.batchId ? Number(feedbackForm.batchId) : null,
        departmentId: feedbackForm.departmentId ? Number(feedbackForm.departmentId) : null,
        studentId: feedbackForm.studentId ? Number(feedbackForm.studentId) : null,
        contestId: selectedContestId,
        title: feedbackForm.title,
        message: feedbackForm.message,
      }),
    onSuccess: (res) => {
      setFeedbackNotice(
        `Feedback delivered to ${res.data.recipientCount} student(s) (${res.data.targetScope}).`,
      );
      setFeedbackForm({ ...feedbackForm, title: '', message: '' });
      void qc.invalidateQueries({ queryKey: ['admin-feedback-history'] });
    },
  });

  const reviewContest = useMutation({
    mutationFn: (vars: { id: number; decision: 'APPROVED' | 'REJECTED'; version: number }) =>
      apiClient.approveContest(vars.id, vars.decision, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-contests'] }),
  });

  const publishContest = useMutation({
    mutationFn: (vars: { id: number; version: number }) =>
      apiClient.publishContest(vars.id, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['admin-contests'] }),
  });

  return (
    <Card title="Auto-Generated Sunday Weekly Contests & Analysis">
      <div
        className="card"
        style={{
          marginBottom: 14,
          background: '#eff6ff',
          borderColor: '#bfdbfe',
          fontSize: 13,
          color: '#1e3a8a',
        }}
      >
        Weekly Sunday Contests (<strong>2 Easy + 2 Medium + 2 Hard coding + 15 MCQs</strong>) are automatically generated for every calendar Sunday week upon Excel timetable upload and placed in pending review.
      </div>

      <StateView
        loading={contestsQuery.isLoading}
        error={contestsQuery.error}
        empty={contestsQuery.data?.data.length === 0}
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Title</th>
                <th>Batch</th>
                <th>Composition</th>
                <th>Window</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {contestsQuery.data?.data.map((c) => (
                <tr key={c.id}>
                  <td>{c.title}</td>
                  <td>{c.batchName}</td>
                  <td>
                    {(c.easyCount ?? 0) > 0
                      ? `${c.easyCount}E + ${c.mediumCount}M + ${c.hardCount}H + ${c.mcqCount ?? 0} MCQ`
                      : `${c.mediumCount}M + ${c.hardCount}H`}
                  </td>
                  <td>
                    {new Date(c.startTime).toLocaleDateString()} –{' '}
                    {new Date(c.endTime).toLocaleDateString()}
                  </td>
                  <td>
                    <StatusBadge value={c.status} />
                  </td>
                  <td style={{ display: 'flex', gap: 6 }}>
                    {c.status === 'PENDING_APPROVAL' && (
                      <>
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() =>
                            reviewContest.mutate({
                              id: c.id,
                              decision: 'APPROVED',
                              version: c.version,
                            })
                          }
                        >
                          Approve
                        </button>
                        <button
                          type="button"
                          className="btn-danger btn-sm"
                          onClick={() =>
                            reviewContest.mutate({
                              id: c.id,
                              decision: 'REJECTED',
                              version: c.version,
                            })
                          }
                        >
                          Reject
                        </button>
                      </>
                    )}
                    {c.status === 'APPROVED' && (
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        onClick={() =>
                          publishContest.mutate({ id: c.id, version: c.version })
                        }
                      >
                        Publish
                      </button>
                    )}
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() => {
                        setSelectedContestId(c.id);
                        setFeedbackForm((prev) => ({
                          ...prev,
                          batchId: String(c.batchId),
                        }));
                      }}
                    >
                      Analyze Results
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={contestsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>

      {selectedContestId !== null && analysisQuery.data?.data && (
        <div className="form-grid" style={{ marginTop: 18 }}>
          <Card title={`Contest Result Analysis — ${analysisQuery.data.data.contest.title}`}>
            <div className="grid-kpi">
              <div>
                <div className="kpi-label">Batch Students</div>
                <div className="kpi-value">{analysisQuery.data.data.summary.participants}</div>
              </div>
              <div>
                <div className="kpi-label">Avg Total Score</div>
                <div className="kpi-value">{analysisQuery.data.data.summary.avgTotalScore}</div>
              </div>
              <div>
                <div className="kpi-label">Avg Coding</div>
                <div className="kpi-value">{analysisQuery.data.data.summary.avgCodingScore}</div>
              </div>
              <div>
                <div className="kpi-label">Avg MCQ</div>
                <div className="kpi-value">{analysisQuery.data.data.summary.avgMcqScore}</div>
              </div>
              <div>
                <div className="kpi-label">Needs Support</div>
                <div className="kpi-value">{analysisQuery.data.data.summary.needsSupportCount}</div>
              </div>
            </div>

            <div className="filter-group" style={{ marginBottom: 12 }}>
              {analysisQuery.data.data.departmentStats.map((ds) => (
                <span key={ds.departmentId} className="badge badge-info">
                  {ds.departmentCode}: {ds.participants} students • Avg {ds.avgTotalScore}
                </span>
              ))}
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Roll No</th>
                    <th>Student</th>
                    <th>Dept</th>
                    <th>Coding</th>
                    <th>MCQ</th>
                    <th>Total</th>
                    <th>Status</th>
                    <th>Action</th>
                  </tr>
                </thead>
                <tbody>
                  {analysisQuery.data.data.students.map((st) => (
                    <tr key={st.studentId}>
                      <td><code>{st.rollNumber}</code></td>
                      <td>{st.fullName}</td>
                      <td>{st.departmentCode}</td>
                      <td>{st.codingScore}</td>
                      <td>{st.mcqScore}</td>
                      <td><strong>{st.totalScore}</strong></td>
                      <td>
                        <StatusBadge value={st.needsSupport ? 'NEEDS_SUPPORT' : 'ON_TRACK'} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() =>
                            setFeedbackForm((prev) => ({
                              ...prev,
                              targetScope: 'INDIVIDUAL',
                              studentId: String(st.studentId),
                              title: `Feedback: ${analysisQuery.data.data.contest.title}`,
                            }))
                          }
                        >
                          Send Feedback
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>
      )}

      <div className="form-grid" style={{ marginTop: 18 }}>
        <Card title="Admin Feedback Notification (Individual / Batch / Department)">
          <form
            className="form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              setFeedbackNotice(null);
              sendFeedbackMutation.mutate();
            }}
          >
            <div className="filter-group">
              <select
                value={feedbackForm.targetScope}
                onChange={(e) =>
                  setFeedbackForm({
                    ...feedbackForm,
                    targetScope: e.target.value as 'INDIVIDUAL' | 'BATCH' | 'DEPARTMENT',
                  })
                }
              >
                <option value="BATCH">Entire Batch / Student Group</option>
                <option value="DEPARTMENT">Department-Wise</option>
                <option value="INDIVIDUAL">Individual Student</option>
              </select>

              {feedbackForm.targetScope !== 'INDIVIDUAL' && (
                <select
                  value={feedbackForm.batchId}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, batchId: e.target.value })}
                  required={feedbackForm.targetScope === 'BATCH'}
                >
                  <option value="">
                    {feedbackForm.targetScope === 'DEPARTMENT' ? 'All Batches (Optional filter)' : 'Select Batch...'}
                  </option>
                  {batchesQuery.data?.data.map((b) => (
                    <option key={b.id} value={b.id}>
                      Batch {b.name}
                    </option>
                  ))}
                </select>
              )}

              {feedbackForm.targetScope === 'DEPARTMENT' && (
                <select
                  value={feedbackForm.departmentId}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, departmentId: e.target.value })}
                  required
                >
                  <option value="">Select Department...</option>
                  {deptsQuery.data?.data.map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              )}

              {feedbackForm.targetScope === 'INDIVIDUAL' && (
                <input
                  type="number"
                  placeholder="Student ID (or pick from Analysis table)"
                  value={feedbackForm.studentId}
                  onChange={(e) => setFeedbackForm({ ...feedbackForm, studentId: e.target.value })}
                  required
                />
              )}
            </div>

            <input
              placeholder="Feedback Title"
              value={feedbackForm.title}
              onChange={(e) => setFeedbackForm({ ...feedbackForm, title: e.target.value })}
              required
            />
            <textarea
              rows={3}
              placeholder="Write detailed feedback / guidance for the selected recipient(s)..."
              value={feedbackForm.message}
              onChange={(e) => setFeedbackForm({ ...feedbackForm, message: e.target.value })}
              required
            />
            <button type="submit" className="btn-primary" disabled={sendFeedbackMutation.isPending}>
              {sendFeedbackMutation.isPending ? 'Sending Notification...' : 'Send Feedback Notification'}
            </button>
            {feedbackNotice && <div style={{ color: 'var(--success)', fontSize: 13 }}>{feedbackNotice}</div>}
            {sendFeedbackMutation.error && (
              <div className="error-text">
                {sendFeedbackMutation.error instanceof Error
                  ? sendFeedbackMutation.error.message
                  : 'Failed to send feedback'}
              </div>
            )}
          </form>

          {(feedbackHistoryQuery.data?.data ?? []).length > 0 && (
            <div style={{ marginTop: 14 }}>
              <h4 style={{ margin: '0 0 8px' }}>Recent Admin Feedback History</h4>
              <div className="form-grid" style={{ gap: 6 }}>
                {feedbackHistoryQuery.data?.data.map((fh) => (
                  <div key={fh.id} style={{ padding: 8, border: '1px solid var(--border)', borderRadius: 8, fontSize: 12 }}>
                    <strong>{fh.title}</strong> • <StatusBadge value={fh.targetScope} /> •{' '}
                    {fh.recipientCount} recipient(s) •{' '}
                    {fh.studentName ?? fh.departmentCode ?? fh.batchName ?? 'All'}
                  </div>
                ))}
              </div>
            </div>
          )}
        </Card>
      </div>

      <div className="form-grid" style={{ marginTop: 18 }}>
        <Card title="Ranked Weekly Contest Leaderboard & Multi-Week Comparison">
          <div className="filter-group" style={{ marginBottom: 14 }}>
            <select
              value={lbFilter.contestId}
              onChange={(e) => setLbFilter({ ...lbFilter, contestId: e.target.value })}
            >
              <option value="">All Weekly Contests</option>
              {(adminLeaderboardQuery.data?.data.contests ?? []).map((c) => (
                <option key={c.id} value={c.id}>
                  {c.title} ({c.batchName})
                </option>
              ))}
            </select>
            <select
              value={lbFilter.batchId}
              onChange={(e) => setLbFilter({ ...lbFilter, batchId: e.target.value })}
            >
              <option value="">All Batches</option>
              {batchesQuery.data?.data.map((b) => (
                <option key={b.id} value={b.id}>
                  Batch {b.name}
                </option>
              ))}
            </select>
            <select
              value={lbFilter.departmentId}
              onChange={(e) => setLbFilter({ ...lbFilter, departmentId: e.target.value })}
            >
              <option value="">All Departments</option>
              {deptsQuery.data?.data.map((d) => (
                <option key={d.id} value={d.id}>
                  {d.code}
                </option>
              ))}
            </select>
            <input
              type="number"
              min={1}
              placeholder="Week #"
              value={lbFilter.weekNumber}
              onChange={(e) => setLbFilter({ ...lbFilter, weekNumber: e.target.value })}
              style={{ width: 95 }}
            />
          </div>

          <StateView
            loading={adminLeaderboardQuery.isLoading}
            error={adminLeaderboardQuery.error}
            empty={(adminLeaderboardQuery.data?.data.entries ?? []).length === 0}
            emptyMessage="No student contest leaderboard records match the current filters."
          >
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Rank</th>
                    <th>Contest</th>
                    <th>Student</th>
                    <th>Batch / Dept</th>
                    <th>Coding</th>
                    <th>MCQ</th>
                    <th>Total</th>
                    <th>Solved</th>
                    <th>Prev Week Δ</th>
                    <th>Status</th>
                  </tr>
                </thead>
                <tbody>
                  {(adminLeaderboardQuery.data?.data.entries ?? []).slice(0, 60).map((entry) => (
                    <tr key={`${entry.contestId}-${entry.studentId}`}>
                      <td>
                        <strong>#{entry.rank}</strong>
                      </td>
                      <td>
                        <div>{entry.contestTitle}</div>
                        {entry.weekNumber ? (
                          <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                            Week {entry.weekNumber}
                          </div>
                        ) : null}
                      </td>
                      <td>
                        <code>{entry.rollNumber}</code>
                        <div style={{ fontSize: 12 }}>{entry.fullName}</div>
                      </td>
                      <td>
                        {entry.batchName} ({entry.departmentCode})
                      </td>
                      <td>{entry.codingScore}</td>
                      <td>{entry.mcqScore}</td>
                      <td>
                        <strong>{entry.totalScore}</strong>
                      </td>
                      <td>{entry.solvedCount}</td>
                      <td>
                        {entry.scoreDeltaFromPreviousWeek === null ? (
                          <span style={{ color: 'var(--text-muted)' }}>—</span>
                        ) : (
                          <span
                            style={{
                              color:
                                entry.scoreDeltaFromPreviousWeek >= 0
                                  ? 'var(--success)'
                                  : '#b91c1c',
                              fontWeight: 600,
                            }}
                          >
                            {entry.scoreDeltaFromPreviousWeek >= 0 ? '+' : ''}
                            {entry.scoreDeltaFromPreviousWeek}
                          </span>
                        )}
                      </td>
                      <td>
                        <StatusBadge value={entry.submissionStatus} />
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </StateView>
        </Card>
      </div>
    </Card>
  );
}
