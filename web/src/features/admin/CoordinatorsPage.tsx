import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function CoordinatorsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [form, setForm] = useState({ fullName: '', email: '', password: '', batchId: '' });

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
      void qc.invalidateQueries({ queryKey: ['coordinators'] });
    },
  });

  return (
    <Card title="Coordinators Management">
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
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={coordsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>
    </Card>
  );
}
