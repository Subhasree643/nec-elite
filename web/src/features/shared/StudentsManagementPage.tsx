import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { IssuedStudentCredentialDto } from '@nec-elite/shared-types';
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
  const navigate = useNavigate();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState('');
  const [batchId, setBatchId] = useState<number | undefined>();
  const [status, setStatus] = useState<string>('');
  const [sortBy, setSortBy] = useState<'createdAt' | 'rollNumber' | 'fullName'>('createdAt');
  const [sortOrder, setSortOrder] = useState<'ASC' | 'DESC'>('DESC');

  const [statusTarget, setStatusTarget] = useState<{
    id: number;
    fullName: string;
    nextStatus: 'ACTIVE' | 'INACTIVE';
  } | null>(null);
  const [issuedCred, setIssuedCred] = useState<IssuedStudentCredentialDto | null>(null);
  const [approvalNotice, setApprovalNotice] = useState<string | null>(null);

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

  const approveMutation = useMutation({
    mutationFn: (vars: { batchId?: number; studentIds?: number[] }) =>
      apiClient.approvePendingStudents(rolePrefix, vars),
    onSuccess: (res) => {
      setApprovalNotice(`Activated ${res.data.activatedCount} pending student account(s) and sent login instructions.`);
      void qc.invalidateQueries({ queryKey: ['students'] });
    },
  });

  const resetPwdMutation = useMutation({
    mutationFn: (studentId: number) => apiClient.resetStudentPassword(studentId),
    onSuccess: (res) => setIssuedCred(res.data),
  });

  const statusMutation = useMutation({
    mutationFn: (vars: { id: number; status: 'ACTIVE' | 'INACTIVE' }) =>
      apiClient.updateStudentStatus(vars.id, vars.status),
    onSuccess: (_res, vars) => {
      setStatusTarget(null);
      setApprovalNotice(
        `Student account ${vars.status === 'ACTIVE' ? 'activated' : 'deactivated (active sessions invalidated)'}. Academic records preserved.`,
      );
      void qc.invalidateQueries({ queryKey: ['students'] });
    },
  });

  return (
    <Card
      title="Students Directory (Excel-Imported)"
      actions={
        <div className="filter-group" style={{ gap: 8 }}>
          <button
            type="button"
            className="btn-primary btn-sm"
            disabled={approveMutation.isPending}
            onClick={() => approveMutation.mutate({ batchId })}
          >
            {approveMutation.isPending ? 'Approving...' : 'Approve Pending Students'}
          </button>
          <button
            type="button"
            className="btn-secondary btn-sm"
            onClick={() => navigate(`/${rolePrefix}/import`)}
          >
            Import Students from Excel
          </button>
        </div>
      }
    >
      {approvalNotice && (
        <div className="card" style={{ marginBottom: 12, background: '#ecfdf5', borderColor: '#6ee7b7' }}>
          {approvalNotice}
        </div>
      )}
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
            <option value="PENDING_APPROVAL">PENDING APPROVAL</option>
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
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {studentsQuery.data?.data.map((s) => (
                <tr key={s.id}>
                  <td>
                    <code>{s.rollNumber}</code>
                  </td>
                  <td>
                    {s.fullName}{' '}
                    {s.isTestAccount && <span className="badge badge-warning">TEST ACCOUNT</span>}
                  </td>
                  <td>{s.email}</td>
                  <td>{s.departmentCode}</td>
                  <td>{s.batchName ?? 'Unassigned'}</td>
                  <td>
                    <StatusBadge value={s.status} />
                  </td>
                  <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                    {s.status === 'PENDING_APPROVAL' && (
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        onClick={() => approveMutation.mutate({ studentIds: [s.id] })}
                      >
                        Approve &amp; Activate
                      </button>
                    )}
                    {rolePrefix === 'admin' && (
                      <>
                        <button
                          type="button"
                          className="btn-secondary btn-sm"
                          onClick={() => resetPwdMutation.mutate(s.id)}
                        >
                          Reset Password
                        </button>
                        {s.status === 'ACTIVE' ? (
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            style={{ color: '#b91c1c', borderColor: '#fca5a5' }}
                            onClick={() =>
                              setStatusTarget({
                                id: s.id,
                                fullName: s.fullName,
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
                                id: s.id,
                                fullName: s.fullName,
                                nextStatus: 'ACTIVE',
                              })
                            }
                          >
                            Activate
                          </button>
                        )}
                      </>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
        <PaginationControls pagination={studentsQuery.data?.pagination} onPageChange={setPage} />
      </StateView>

      <ConfirmDialog
        open={statusTarget !== null}
        title={
          statusTarget?.nextStatus === 'ACTIVE'
            ? 'Activate Student Account'
            : 'Deactivate Student Account'
        }
        message={
          statusTarget?.nextStatus === 'ACTIVE'
            ? `Restore login and platform access for ${statusTarget.fullName} while keeping all historical records intact?`
            : `Deactivate ${statusTarget?.fullName ?? 'this student'}? Active login sessions will be terminated and login blocked immediately while all academic records, results, and progress remain preserved.`
        }
        confirmLabel={statusTarget?.nextStatus === 'ACTIVE' ? 'Activate' : 'Deactivate'}
        onCancel={() => setStatusTarget(null)}
        onConfirm={() => {
          if (statusTarget) {
            statusMutation.mutate({ id: statusTarget.id, status: statusTarget.nextStatus });
          }
        }}
      />

      {issuedCred && (
        <div className="modal-backdrop">
          <div className="modal-card form-grid">
            <h3 style={{ margin: 0 }}>Student Account Provisioned</h3>
            <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
              {issuedCred.passwordPolicyNotice ??
                'Default credential provisioned securely (hashed at rest; student must change password on first login).'}
            </p>
            <div>
              <strong>Name:</strong> {issuedCred.fullName} (<code>{issuedCred.rollNumber}</code>)
            </div>
            <div>
              <strong>Login Email:</strong> <code>{issuedCred.email}</code>
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => {
                  void navigator.clipboard?.writeText(
                    `Student ID: ${issuedCred.rollNumber}\nEmail: ${issuedCred.email}`,
                  );
                }}
              >
                Copy Email &amp; ID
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
