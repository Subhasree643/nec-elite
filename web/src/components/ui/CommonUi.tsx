import React from 'react';
import type { PaginationMeta } from '@nec-elite/shared-types';

export function Card({
  title,
  actions,
  children,
}: {
  title?: string;
  actions?: React.ReactNode;
  children: React.ReactNode;
}) {
  return (
    <section className="card">
      {(title || actions) && (
        <div className="toolbar" style={{ marginBottom: 14 }}>
          {title && <h2 style={{ margin: 0, fontSize: 17 }}>{title}</h2>}
          {actions && <div className="filter-group">{actions}</div>}
        </div>
      )}
      {children}
    </section>
  );
}

export function StatusBadge({ value }: { value: string }) {
  const upper = value.toUpperCase();
  let cls = 'badge badge-info';
  if (['ACTIVE', 'APPROVED', 'PUBLISHED', 'ACCEPTED', 'VALID', 'COMPLETED'].includes(upper)) {
    cls = 'badge badge-success';
  } else if (['PENDING', 'PENDING_APPROVAL', 'PLANNED', 'DRAFT', 'DUPLICATE_IN_FILE'].includes(upper)) {
    cls = 'badge badge-warning';
  } else if (['REJECTED', 'INACTIVE', 'LOCKED', 'INVALID', 'WRONG_ANSWER', 'COMPILATION_ERROR', 'RUNTIME_ERROR'].includes(upper)) {
    cls = 'badge badge-danger';
  }
  return <span className={cls}>{value}</span>;
}

export function StateView({
  loading,
  error,
  empty,
  emptyMessage = 'No records found.',
  children,
}: {
  loading?: boolean;
  error?: unknown;
  empty?: boolean;
  emptyMessage?: string;
  children: React.ReactNode;
}) {
  if (loading) {
    return <div className="card">Loading data...</div>;
  }
  if (error) {
    const message = error instanceof Error ? error.message : 'Failed to load data';
    return (
      <div className="card" style={{ borderColor: '#fecaca', background: '#fef2f2' }}>
        <p className="error-text" style={{ margin: 0 }}>
          {message}
        </p>
      </div>
    );
  }
  if (empty) {
    return (
      <div className="card" style={{ textAlign: 'center', color: 'var(--text-muted)' }}>
        {emptyMessage}
      </div>
    );
  }
  return <>{children}</>;
}

export function PaginationControls({
  pagination,
  onPageChange,
}: {
  pagination?: PaginationMeta;
  onPageChange: (page: number) => void;
}) {
  if (!pagination) return null;
  return (
    <div className="pagination-bar">
      <span>
        Page {pagination.page} of {pagination.totalPages} ({pagination.totalRecords} records)
      </span>
      <div className="filter-group">
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={pagination.page <= 1}
          onClick={() => onPageChange(pagination.page - 1)}
        >
          Previous
        </button>
        <button
          type="button"
          className="btn-secondary btn-sm"
          disabled={pagination.page >= pagination.totalPages}
          onClick={() => onPageChange(pagination.page + 1)}
        >
          Next
        </button>
      </div>
    </div>
  );
}

export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel = 'Confirm',
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel?: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <div className="modal-backdrop">
      <div className="modal-card">
        <h3 style={{ marginTop: 0 }}>{title}</h3>
        <p style={{ color: 'var(--text-muted)' }}>{message}</p>
        <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 10 }}>
          <button type="button" className="btn-secondary" onClick={onCancel}>
            Cancel
          </button>
          <button type="button" className="btn-danger" onClick={onConfirm}>
            {confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
