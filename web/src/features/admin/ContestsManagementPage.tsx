import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function ContestsManagementPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [form, setForm] = useState({
    batchId: '',
    title: '',
    description: 'Weekly coding assessment (2 Medium + 2 Hard)',
    startTime: new Date().toISOString().slice(0, 16),
    endTime: new Date(Date.now() + 7 * 86400 * 1000).toISOString().slice(0, 16),
  });

  const batchesQuery = useQuery({
    queryKey: ['batches', 'admin'],
    queryFn: () => apiClient.listBatches('admin', { page: 1, limit: 100 }),
  });

  const contestsQuery = useQuery({
    queryKey: ['admin-contests', page],
    queryFn: () => apiClient.listAdminContests({ page, limit: 20 }),
  });

  const generateContest = useMutation({
    mutationFn: () =>
      apiClient.generateContest({
        batchId: Number(form.batchId),
        title: form.title,
        description: form.description,
        startTime: new Date(form.startTime).toISOString(),
        endTime: new Date(form.endTime).toISOString(),
      }),
    onSuccess: () => {
      setForm({ ...form, title: '' });
      void qc.invalidateQueries({ queryKey: ['admin-contests'] });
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
    <Card title="Weekly Contests (2 Medium + 2 Hard)">
      <form
        className="filter-group"
        style={{ marginBottom: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          generateContest.mutate();
        }}
      >
        <select
          value={form.batchId}
          onChange={(e) => setForm({ ...form, batchId: e.target.value })}
          required
        >
          <option value="">Target Batch...</option>
          {batchesQuery.data?.data.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <input
          placeholder="Contest Title"
          value={form.title}
          onChange={(e) => setForm({ ...form, title: e.target.value })}
          required
        />
        <input
          type="datetime-local"
          value={form.startTime}
          onChange={(e) => setForm({ ...form, startTime: e.target.value })}
          required
        />
        <input
          type="datetime-local"
          value={form.endTime}
          onChange={(e) => setForm({ ...form, endTime: e.target.value })}
          required
        />
        <button type="submit" className="btn-primary">
          Generate Contest
        </button>
      </form>
      {generateContest.error && (
        <p className="error-text">
          {generateContest.error instanceof Error
            ? generateContest.error.message
            : 'Contest generation failed'}
        </p>
      )}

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
                    {c.mediumCount}M + {c.hardCount}H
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
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={contestsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>
    </Card>
  );
}
