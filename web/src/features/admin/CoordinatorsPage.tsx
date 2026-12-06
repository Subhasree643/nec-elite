import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Card,
  ConfirmDialog,
  PaginationControls,
  StateView,
  StatusBadge,
} from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function CoordinatorsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ fullName: '', email: '', password: '', batchId: '' });
  const [notice, setNotice] = useState<string | null>(null);
  const [statusTarget, setStatusTarget] = useState<{
    id: number;
    fullName: string;
    nextStatus: 'ACTIVE' | 'INACTIVE';
  } | null>(null);
  const [editCoord, setEditCoord] = useState<{
    id: number;
    fullName: string;
    batchIds: number[];
  } | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['batches', 'admin'],
    queryFn: () => apiClient.listBatches('admin', { page: 1, limit: 100 }),
  });

  const coordsQuery = useQuery({
    queryKey: ['coordinators', page, search],
    queryFn: () => apiClient.listCoordinators({ page, limit: 20, search: search || undefined }),
  });

  const createCoord = useMutation({
    mutationFn: () =>
      apiClient.createCoordinator({
        fullName: form.fullName,
        email: form.email,
        password: form.password,
        batchIds: form.batchId ? [Number(form.batchId)] : [],
      }),
    onSuccess: () => {
      setForm({ fullName: '', email: '', password: '', batchId: '' });
      setNotice('Coordinator account created.');
      void qc.invalidateQueries({ queryKey: ['coordinators'] });
    },
  });

  const statusMutation = useMutation({
    mutationFn: (vars: { id: number; status: 'ACTIVE' | 'INACTIVE' }) =>
      apiClient.updateCoordinatorStatus(vars.id, vars.status),
    onSuccess: (_res, vars) => {
      setStatusTarget(null);
      setNotice(
        `Coordinator ${vars.status === 'ACTIVE' ? 'activated' : 'deactivated (active sessions invalidated)'}. Assignments preserved.`,
      );
      void qc.invalidateQueries({ queryKey: ['coordinators'] });
    },
  });

  const updateCoordMutation = useMutation({
    mutationFn: () =>
      apiClient.updateCoordinator(editCoord!.id, {
        fullName: editCoord!.fullName,
        batchIds: editCoord!.batchIds,
      }),
    onSuccess: () => {
      setEditCoord(null);
      setNotice('Coordinator batch assignments updated.');
      void qc.invalidateQueries({ queryKey: ['coordinators'] });
    },
  });

  return (
    <Card title="Coordinators Management">
      {notice && (
        <div className="card" style={{ marginBottom: 12, background: '#ecfdf5', borderColor: '#6ee7b7' }}>
          {notice}
        </div>
      )}
      <form
        className="filter-group"
        style={{ marginBottom: 14 }}
        onSubmit={(e) => {
          e.preventDefault();
          createCoord.mutate();
        }}
      >
        <input
          placeholder="Full Name"
          value={form.fullName}
          onChange={(e) => setForm({ ...form, fullName: e.target.value })}
          required
        />
        <input
          type="email"
          placeholder="Email"
          value={form.email}
          onChange={(e) => setForm({ ...form, email: e.target.value })}
          required
        />
        <input
          type="password"
          placeholder="Temp Password (8+ chars)"
          value={form.password}
          onChange={(e) => setForm({ ...form, password: e.target.value })}
          minLength={8}
          required
        />
        <select
          value={form.batchId}
          onChange={(e) => setForm({ ...form, batchId: e.target.value })}
        >
          <option value="">Assign Batch (optional)</option>
          {batchesQuery.data?.data.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name}
            </option>
          ))}
        </select>
        <button type="submit" className="btn-primary">
          Add Coordinator
        </button>
      </form>

      <div className="toolbar">
        <input
          placeholder="Search coordinators..."
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            setPage(1);
          }}
        />
      </div>

      <StateView
        loading={coordsQuery.isLoading}
        error={coordsQuery.error}
        empty={coordsQuery.data?.data.length === 0}
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Name</th>
                <th>Email</th>
                <th>Assigned Batches</th>
                <th>Status</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {coordsQuery.data?.data.map((c) => (
                <tr key={c.id}>
                  <td>{c.fullName}</td>
                  <td>{c.email}</td>
                  <td>{c.assignedBatches.map((b) => b.name).join(', ') || 'None'}</td>
                  <td>
                    <StatusBadge value={c.status} />
                  </td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      onClick={() =>
                        setEditCoord({
                          id: c.id,
                          fullName: c.fullName,
                          batchIds: c.assignedBatches.map((b) => b.id),
                        })
                      }
                    >
                      Edit Batches
                    </button>
                    {c.status === 'ACTIVE' ? (
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        style={{ color: '#b91c1c', borderColor: '#fca5a5' }}
                        onClick={() =>
                          setStatusTarget({
                            id: c.id,
                            fullName: c.fullName,
                            nextStatus: 'INACTIVE',
                          })
                        }
                      >
                        Deactivate
                      </button>
                    ) : (
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        onClick={() =>
                          setStatusTarget({
                            id: c.id,
                            fullName: c.fullName,
                            nextStatus: 'ACTIVE',
                          })
                        }
                      >
                        Activate
                      </button>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={coordsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>

      <ConfirmDialog
        open={statusTarget !== null}
        title={
          statusTarget?.nextStatus === 'ACTIVE'
            ? 'Activate Coordinator Account'
            : 'Deactivate Coordinator Account'
        }
        message={
          statusTarget?.nextStatus === 'ACTIVE'
            ? `Reactivate ${statusTarget.fullName} with all previous batch assignments restored?`
            : `Deactivate ${statusTarget?.fullName ?? 'this coordinator'}? Active sessions will be invalidated and login prevented until reactivated, while previous assignments remain preserved.`
        }
        confirmLabel={statusTarget?.nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate'}
        onCancel={() => setStatusTarget(null)}
        onConfirm={() => {
          if (statusTarget) {
            statusMutation.mutate({ id: statusTarget.id, status: statusTarget.nextStatus });
          }
        }}
      />

      {editCoord && (
        <div className="modal-backdrop">
          <form
            className="modal-card form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              updateCoordMutation.mutate();
            }}
          >
            <h3 style={{ margin: 0 }}>Edit Coordinator Assignments</h3>
            <div className="form-field">
              <label>Full Name</label>
              <input
                value={editCoord.fullName}
                onChange={(e) => setEditCoord({ ...editCoord, fullName: e.target.value })}
                required
              />
            </div>
            <div className="form-grid" style={{ gap: 6 }}>
              <label>Assigned Batches</label>
              {batchesQuery.data?.data.map((b) => {
                const checked = editCoord.batchIds.includes(b.id);
                return (
                  <label key={b.id} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() =>
                        setEditCoord({
                          ...editCoord,
                          batchIds: checked
                            ? editCoord.batchIds.filter((x) => x !== b.id)
                            : [...editCoord.batchIds, b.id],
                        })
                      }
                    />
                    <span>
                      {b.name} ({b.academicYear} • {b.departmentCode})
                    </span>
                  </label>
                );
              })}
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setEditCoord(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={updateCoordMutation.isPending}>
                Save
              </button>
            </div>
          </form>
        </div>
      )}
    </Card>
  );
}
