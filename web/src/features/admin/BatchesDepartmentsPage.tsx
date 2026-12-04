import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function BatchesDepartmentsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [deptForm, setDeptForm] = useState({ code: '', name: '' });
  const [batchForm, setBatchForm] = useState({
    departmentId: '',
    name: '',
    academicYear: '2026-2027',
    startDate: new Date().toISOString().slice(0, 10),
  });

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiClient.listDepartments({ page: 1, limit: 100 }),
  });

  const batchesQuery = useQuery({
    queryKey: ['batches', 'admin', page],
    queryFn: () => apiClient.listBatches('admin', { page, limit: 20 }),
  });

  const createDept = useMutation({
    mutationFn: () => apiClient.createDepartment(deptForm),
    onSuccess: () => {
      setDeptForm({ code: '', name: '' });
      void qc.invalidateQueries({ queryKey: ['departments'] });
    },
  });

  const createBatch = useMutation({
    mutationFn: () =>
      apiClient.createBatch({
        departmentId: Number(batchForm.departmentId),
        name: batchForm.name,
        academicYear: batchForm.academicYear,
        startDate: batchForm.startDate,
      }),
    onSuccess: () => {
      setBatchForm({ ...batchForm, name: '' });
      void qc.invalidateQueries({ queryKey: ['batches'] });
    },
  });

  const updateBatchMutation = useMutation({
    mutationFn: (vars: {
      id: number;
      version: number;
      currentAcademicDay?: number;
      allowFutureTasks?: boolean;
    }) =>
      apiClient.updateBatch(vars.id, {
        version: vars.version,
        currentAcademicDay: vars.currentAcademicDay,
        allowFutureTasks: vars.allowFutureTasks,
      }),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['batches'] }),
  });

  const globalFutureMutation = useMutation({
    mutationFn: (allowFutureTasks: boolean) =>
      apiClient.setGlobalFutureTasksVisibility(allowFutureTasks),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['batches'] }),
  });

  return (
    <div className="form-grid">
      <Card
        title="Student Roadmap Future-Task Visibility (Global Admin Setting)"
        actions={
          <div className="filter-group">
            <button
              type="button"
              className="btn-primary btn-sm"
              disabled={globalFutureMutation.isPending}
              onClick={() => globalFutureMutation.mutate(true)}
            >
              Allow Future Tasks (All Batches)
            </button>
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={globalFutureMutation.isPending}
              onClick={() => globalFutureMutation.mutate(false)}
            >
              Lock Future Tasks (Past &amp; Current Only)
            </button>
          </div>
        }
      >
        <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
          When locked (default), students only see past and current academic day tasks &amp; activities. Enable to let students preview upcoming future days.
        </p>
      </Card>

      <Card title="Departments">
        <form
          className="filter-group"
          style={{ marginBottom: 14 }}
          onSubmit={(e) => {
            e.preventDefault();
            createDept.mutate();
          }}
        >
          <input
            placeholder="Code (e.g. CSE)"
            value={deptForm.code}
            onChange={(e) => setDeptForm({ ...deptForm, code: e.target.value })}
            required
          />
          <input
            placeholder="Department Name"
            value={deptForm.name}
            onChange={(e) => setDeptForm({ ...deptForm, name: e.target.value })}
            required
          />
          <button type="submit" className="btn-primary">
            Add Department
          </button>
        </form>
        <div className="filter-group">
          {deptsQuery.data?.data.map((d) => (
            <span key={d.id} className="badge badge-info">
              {d.code} — {d.name}
            </span>
          ))}
        </div>
      </Card>

      <Card title="Academic Batches & Roadmap Day Controls">
        <form
          className="filter-group"
          style={{ marginBottom: 14 }}
          onSubmit={(e) => {
            e.preventDefault();
            createBatch.mutate();
          }}
        >
          <select
            value={batchForm.departmentId}
            onChange={(e) => setBatchForm({ ...batchForm, departmentId: e.target.value })}
            required
          >
            <option value="">Department...</option>
            {deptsQuery.data?.data.map((d) => (
              <option key={d.id} value={d.id}>
                {d.code}
              </option>
            ))}
          </select>
          <input
            placeholder="Batch Name (e.g. Elite-2026-A)"
            value={batchForm.name}
            onChange={(e) => setBatchForm({ ...batchForm, name: e.target.value })}
            required
          />
          <input
            placeholder="Academic Year"
            value={batchForm.academicYear}
            onChange={(e) => setBatchForm({ ...batchForm, academicYear: e.target.value })}
            required
          />
          <input
            type="date"
            value={batchForm.startDate}
            onChange={(e) => setBatchForm({ ...batchForm, startDate: e.target.value })}
            required
          />
          <button type="submit" className="btn-primary">
            Create Batch
          </button>
        </form>

        <StateView
          loading={batchesQuery.isLoading}
          error={batchesQuery.error}
          empty={batchesQuery.data?.data.length === 0}
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Batch</th>
                  <th>Dept</th>
                  <th>Students</th>
                  <th>Current Day</th>
                  <th>Future Tasks</th>
                  <th>Status</th>
                </tr>
              </thead>
              <tbody>
                {batchesQuery.data?.data.map((b) => (
                  <tr key={b.id}>
                    <td>{b.name}</td>
                    <td>{b.departmentCode}</td>
                    <td>{b.studentCount}</td>
                    <td>
                      <div className="filter-group" style={{ gap: 6 }}>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={b.currentAcademicDay <= 1 || updateBatchMutation.isPending}
                          onClick={() =>
                            updateBatchMutation.mutate({
                              id: b.id,
                              version: b.version,
                              currentAcademicDay: b.currentAcademicDay - 1,
                            })
                          }
                        >
                          -1
                        </button>
                        <strong>Day {b.currentAcademicDay}</strong>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          disabled={updateBatchMutation.isPending}
                          onClick={() =>
                            updateBatchMutation.mutate({
                              id: b.id,
                              version: b.version,
                              currentAcademicDay: b.currentAcademicDay + 1,
                            })
                          }
                        >
                          +1
                        </button>
                      </div>
                    </td>
                    <td>
                      <button
                        type="button"
                        className={b.allowFutureTasks ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                        disabled={updateBatchMutation.isPending}
                        onClick={() =>
                          updateBatchMutation.mutate({
                            id: b.id,
                            version: b.version,
                            allowFutureTasks: !b.allowFutureTasks,
                          })
                        }
                      >
                        {b.allowFutureTasks ? 'Visible (Enabled)' : 'Locked (Past & Current)'}
                      </button>
                    </td>
                    <td>
                      <StatusBadge value={b.status} />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls pagination={batchesQuery.data?.pagination} onPageChange={setPage} />
        </StateView>
      </Card>
    </div>
  );
}
