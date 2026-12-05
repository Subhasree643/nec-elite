import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IssuedStudentCredentialDto } from '@nec-elite/shared-types';
import { createStudentSchema } from '@nec-elite/validation';
import {
  Card,
  ConfirmDialog,
  PaginationControls,
  StateView,
  StatusBadge,
} from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function StudentsManagementPage({
  rolePrefix,
}: {
  rolePrefix: 'admin' | 'coordinator';
}) {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [batchId, setBatchId] = useState<number | undefined>();
  const [status, setStatus] = useState<string>('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'rollNumber' | 'fullName'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');

  const [showCreate, setShowCreate] = useState(false);
  const [form, setForm] = useState({
    rollNumber: '',
    email: '',
    fullName: '',
    phone: '',
    departmentId: '',
    batchId: '',
  });
  const [formError, setFormError] = useState<string | null>(null);
  const [deactivateTargetId, setDeactivateTargetId] = useState<number | null>(null);
  const [issuedCred, setIssuedCred] = useState<IssuedStudentCredentialDto | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['batches', rolePrefix],
    queryFn: () => apiClient.listBatches(rolePrefix, { page: 1, limit: 100 }),
  });

  const studentsQuery = useQuery({
    queryKey: ['students', rolePrefix, page, search, batchId, status, sortBy, sortOrder],
    queryFn: () =>
      apiClient.listStudents(rolePrefix, {
        page,
        limit: 20,
        search: search || undefined,
        batchId,
        status: status || undefined,
        sortBy,
        sortOrder,
      }),
  });

  const createMutation = useMutation({
    mutationFn: (payload: Record<string, unknown>) =>
      apiClient.createStudent(rolePrefix, payload),
    onSuccess: (res) => {
      void qc.invalidateQueries({ queryKey: ['students'] });
      setShowCreate(false);
      setForm({ rollNumber: '', email: '', fullName: '', phone: '', departmentId: '', batchId: '' });
      setFormError(null);
      if (res.data.issuedCredential) {
        setIssuedCred(res.data.issuedCredential);
      }
    },
    onError: (err) => setFormError(err instanceof Error ? err.message : 'Create failed'),
  });

  const resetPwdMutation = useMutation({
    mutationFn: (studentId: number) => apiClient.resetStudentPassword(studentId),
    onSuccess: (res) => setIssuedCred(res.data),
  });

  const handleCreate = (e: React.FormEvent) => {
    e.preventDefault();
    const selectedBatch = batchesQuery.data?.data.find((b) => b.id === Number(form.batchId));
    const parsed = createStudentSchema.safeParse({
      rollNumber: form.rollNumber,
      email: form.email,
      fullName: form.fullName,
      phone: form.phone || null,
      departmentId: Number(
        form.departmentId || selectedBatch?.departments?.[0]?.id || selectedBatch?.departmentId,
      ),
      batchId: Number(form.batchId),
    });
    if (!parsed.success) {
      setFormError(parsed.error.issues[0]?.message ?? 'Invalid input');
      return;
    }
    createMutation.mutate(parsed.data);
  };

  return (
    <Card
      title="Students Directory"
      actions={
        <button type="button" className="btn-primary" onClick={() => setShowCreate(true)}>
          + Add Student
        </button>
      }
    >
      <div className="toolbar">
        <div className="filter-group">
          <input
            placeholder="Search name, email, or roll number..."
            value={search}
            onChange={(e) => {
              setSearch(e.target.value);
              setPage(1);
            }}
            style={{ minWidth: 260 }}
          />
          <select
            value={batchId ?? ''}
            onChange={(e) => {
              setBatchId(e.target.value ? Number(e.target.value) : undefined);
              setPage(1);
            }}
          >
            <option value="">All Batches</option>
            {batchesQuery.data?.data.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.departmentCode})
              </option>
            ))}
          </select>
          <select
            value={status}
            onChange={(e) => {
              setStatus(e.target.value);
              setPage(1);
            }}
          >
            <option value="">All Statuses</option>
            <option value="ACTIVE">ACTIVE</option>
            <option value="INACTIVE">INACTIVE</option>
            <option value="LOCKED">LOCKED</option>
          </select>
        </div>

        <div className="filter-group">
          <select value={sortBy} onChange={(e) => setSortBy(e.target.value as typeof sortBy)}>
            <option value="createdAt">Newest</option>
            <option value="rollNumber">Roll Number</option>
            <option value="fullName">Name</option>
          </select>
          <select value={sortOrder} onChange={(e) => setSortOrder(e.target.value as 'ASC' | 'DESC')}>
            <option value="DESC">Desc</option>
            <option value="ASC">Asc</option>
          </select>
        </div>
      </div>

      <StateView
        loading={studentsQuery.isLoading}
        error={studentsQuery.error}
        empty={studentsQuery.data?.data.length === 0}
        emptyMessage="No students match the current filters."
      >
        <div className="table-wrap">
          <table>
            <thead>
              <tr>
                <th>Roll Number</th>
                <th>Full Name</th>
                <th>Email</th>
                <th>Department</th>
                <th>Batch</th>
                <th>Status</th>
                {rolePrefix === 'admin' && <th>Actions</th>}
              </tr>
            </thead>
            <tbody>
              {studentsQuery.data?.data.map((s) => (
                <tr key={s.id}>
                  <td>
                    <code>{s.rollNumber}</code>
                  </td>
                  <td>{s.fullName}</td>
                  <td>{s.email}</td>
                  <td>{s.departmentCode}</td>
                  <td>{s.batchName ?? 'Unassigned'}</td>
                  <td>
                    <StatusBadge value={s.status} />
                  </td>
                  {rolePrefix === 'admin' && (
                    <td style={{ display: 'flex', gap: 6 }}>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => resetPwdMutation.mutate(s.id)}
                      >
                        Reset Password
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        onClick={() => setDeactivateTargetId(s.id)}
                      >
                        Deactivate
                      </button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={studentsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>

      {showCreate && (
        <div className="modal-backdrop">
          <form className="modal-card form-grid" onSubmit={handleCreate}>
            <h3 style={{ margin: 0 }}>Create Student</h3>
            <div className="form-field">
              <label>Roll Number (leading zeros preserved)</label>
              <input
                value={form.rollNumber}
                onChange={(e) => setForm({ ...form, rollNumber: e.target.value })}
                placeholder="00234"
                required
              />
            </div>
            <div className="form-field">
              <label>Full Name</label>
              <input
                value={form.fullName}
                onChange={(e) => setForm({ ...form, fullName: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Email</label>
              <input
                type="email"
                value={form.email}
                onChange={(e) => setForm({ ...form, email: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Batch</label>
              <select
                value={form.batchId}
                onChange={(e) => setForm({ ...form, batchId: e.target.value, departmentId: '' })}
                required
              >
                <option value="">Select Batch...</option>
                {batchesQuery.data?.data.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.name} ({b.departmentCode})
                  </option>
                ))}
              </select>
            </div>
            {form.batchId && (
              <div className="form-field">
                <label>Department</label>
                <select
                  value={form.departmentId}
                  onChange={(e) => setForm({ ...form, departmentId: e.target.value })}
                  required
                >
                  <option value="">Select Department...</option>
                  {(
                    batchesQuery.data?.data.find((b) => b.id === Number(form.batchId))
                      ?.departments ?? []
                  ).map((d) => (
                    <option key={d.id} value={d.id}>
                      {d.code} — {d.name}
                    </option>
                  ))}
                </select>
              </div>
            )}
            {formError && <div className="error-text">{formError}</div>}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setShowCreate(false)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={createMutation.isPending}>
                {createMutation.isPending ? 'Saving...' : 'Create Student'}
              </button>
            </div>
          </form>
        </div>
      )}

      <ConfirmDialog
        open={deactivateTargetId !== null}
        title="Deactivate Student"
        message="This soft-deletes the student account while preserving historical contest and submission records."
        confirmLabel="Deactivate"
        onCancel={() => setDeactivateTargetId(null)}
        onConfirm={() => {
          if (deactivateTargetId) {
            void apiClient.deactivateStudent(deactivateTargetId).then(() => {
              setDeactivateTargetId(null);
              void qc.invalidateQueries({ queryKey: ['students'] });
            });
          }
        }}
      />

      {issuedCred && (
        <div className="modal-backdrop">
          <div className="modal-card form-grid">
            <h3 style={{ margin: 0 }}>Student Login Credentials</h3>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
              Share these one-time credentials securely with the student.
            </p>
            <div>
              <strong>Name:</strong> {issuedCred.fullName} (<code>{issuedCred.rollNumber}</code>)
            </div>
            <div>
              <strong>Login Email:</strong> <code>{issuedCred.email}</code>
            </div>
            <div>
              <strong>Password:</strong> <code>{issuedCred.initialPassword}</code>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    `Email: ${issuedCred.email}\nPassword: ${issuedCred.initialPassword}`,
                  );
                }}
              >
                Copy Credentials
              </button>
              <button type="button" className="btn-primary" onClick={() => setIssuedCred(null)}>
                Done
              </button>
            </div>
          </div>
        </div>
      )}
    </Card>
  );
}
