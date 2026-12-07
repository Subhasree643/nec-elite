import React, { useEffect, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BatchDeleteImpactDto, BatchDto, BatchEditImpactDto, DepartmentDto } from '@nec-elite/shared-types';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function BatchesDepartmentsPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [deptForm, setDeptForm] = useState({ code: '', emailCode: '', name: '' });
  const [editDept, setEditDept] = useState<{
    id: number;
    code: string;
    emailCode: string;
    name: string;
  } | null>(null);

  const [batchForm, setBatchForm] = useState({
    departmentIds: [] as number[],
    name: '',
    academicYear: '2026-2030',
    startDate: new Date().toISOString().slice(0, 10),
    endDate: '',
    timezone: 'Asia/Kolkata',
    dailyNotificationTime: '00:00',
    includeSaturdays: true,
  });
  const [batchError, setBatchError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);

  const [notifForm, setNotifForm] = useState({
    dailyNotificationTime: '00:00',
    timezone: 'Asia/Kolkata',
  });

  const [editBatch, setEditBatch] = useState<{
    id: number;
    version: number;
    name: string;
    academicYear: string;
    startDate: string;
    endDate: string;
    timezone: string;
    dailyNotificationTime: string;
    includeSaturdays: boolean;
    status: string;
    departmentIds: number[];
    holidayDatesText: string;
    workingDatesText: string;
  } | null>(null);
  const [editImpact, setEditImpact] = useState<BatchEditImpactDto | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<BatchDeleteImpactDto | null>(null);
  const [deleteConfirmName, setDeleteConfirmName] = useState('');

  const deleteBatchMutation = useMutation({
    mutationFn: (vars: { id: number; confirmName: string }) =>
      apiClient.deleteBatch(vars.id, vars.confirmName),
    onSuccess: () => {
      setDeleteTarget(null);
      setDeleteConfirmName('');
      setNotice('Batch archived/deleted safely while preserving historical audit trails.');
      void qc.invalidateQueries({ queryKey: ['batches'] });
      void qc.invalidateQueries({ queryKey: ['admin-dashboard'] });
    },
    onError: (err) => setBatchError(err instanceof Error ? err.message : 'Failed to delete batch'),
  });

  const openDeleteModal = async (b: BatchDto) => {
    setDeleteConfirmName('');
    try {
      const res = await apiClient.previewBatchDeleteImpact(b.id);
      setDeleteTarget(res.data);
    } catch (err) {
      setBatchError(err instanceof Error ? err.message : 'Unable to inspect batch dependencies');
    }
  };

  const deptsQuery = useQuery({
    queryKey: ['departments'],
    queryFn: () => apiClient.listDepartments({ page: 1, limit: 100 }),
  });

  const batchesQuery = useQuery({
    queryKey: ['batches', 'admin', page],
    queryFn: () => apiClient.listBatches('admin', { page, limit: 20 }),
  });

  const notifSettingsQuery = useQuery({
    queryKey: ['admin-notification-settings'],
    queryFn: () => apiClient.getNotificationSettings(),
  });

  useEffect(() => {
    if (notifSettingsQuery.data?.data) {
      setNotifForm({
        dailyNotificationTime: notifSettingsQuery.data.data.dailyNotificationTime,
        timezone: notifSettingsQuery.data.data.defaultTimezone,
      });
    }
  }, [notifSettingsQuery.data]);

  const createDept = useMutation({
    mutationFn: () =>
      apiClient.createDepartment({
        code: deptForm.code,
        emailCode: deptForm.emailCode || null,
        name: deptForm.name,
      }),
    onSuccess: () => {
      setDeptForm({ code: '', emailCode: '', name: '' });
      setNotice('Department added.');
      void qc.invalidateQueries({ queryKey: ['departments'] });
    },
  });

  const updateDeptMutation = useMutation({
    mutationFn: () =>
      apiClient.updateDepartment(editDept!.id, {
        code: editDept!.code,
        emailCode: editDept!.emailCode || null,
        name: editDept!.name,
      }),
    onSuccess: () => {
      setEditDept(null);
      setNotice('Department details updated.');
      void qc.invalidateQueries({ queryKey: ['departments'] });
      void qc.invalidateQueries({ queryKey: ['batches'] });
    },
  });

  const createBatch = useMutation({
    mutationFn: () =>
      apiClient.createBatch({
        departmentIds: batchForm.departmentIds,
        name: batchForm.name,
        academicYear: batchForm.academicYear,
        startDate: batchForm.startDate,
        endDate: batchForm.endDate || null,
        timezone: batchForm.timezone,
        dailyNotificationTime: batchForm.dailyNotificationTime,
        includeSaturdays: batchForm.includeSaturdays,
      }),
    onSuccess: () => {
      setBatchError(null);
      setBatchForm({ ...batchForm, name: '', departmentIds: [], endDate: '' });
      setNotice('Batch created.');
      void qc.invalidateQueries({ queryKey: ['batches'] });
    },
    onError: (err) => setBatchError(err instanceof Error ? err.message : 'Batch creation failed'),
  });

  const toggleDeptSelection = (deptId: number) => {
    setBatchForm((prev) => ({
      ...prev,
      departmentIds: prev.departmentIds.includes(deptId)
        ? prev.departmentIds.filter((id) => id !== deptId)
        : [...prev.departmentIds, deptId],
    }));
  };

  const updateBatchMutation = useMutation({
    mutationFn: (vars: { id: number; payload: Record<string, unknown> }) =>
      apiClient.updateBatch(vars.id, vars.payload),
    onSuccess: () => {
      setEditBatch(null);
      setEditImpact(null);
      setNotice('Batch details & academic calendar mappings updated safely.');
      void qc.invalidateQueries({ queryKey: ['batches'] });
      void qc.invalidateQueries({ queryKey: ['schedule-overview'] });
    },
    onError: (err) => setBatchError(err instanceof Error ? err.message : 'Failed to update batch'),
  });

  const saveNotifSettingsMutation = useMutation({
    mutationFn: () =>
      apiClient.updateNotificationSettings({
        dailyNotificationTime: notifForm.dailyNotificationTime,
        timezone: notifForm.timezone,
      }),
    onSuccess: (res) => {
      setNotice(
        `Daily notification time updated to ${res.data.dailyNotificationTime} (${res.data.defaultTimezone}).`,
      );
      void qc.invalidateQueries({ queryKey: ['admin-notification-settings'] });
      void qc.invalidateQueries({ queryKey: ['batches'] });
    },
  });

  const runNotifSweepMutation = useMutation({
    mutationFn: () => apiClient.runDailyNotificationsJob(),
    onSuccess: (res) =>
      setNotice(
        `Daily notification check finished: ${res.data.sentNotifications} notifications dispatched (${res.data.recipientsCount} recipients).`,
      ),
  });

  const globalFutureMutation = useMutation({
    mutationFn: (allowFutureTasks: boolean) =>
      apiClient.setGlobalFutureTasksVisibility(allowFutureTasks),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['batches'] }),
  });

  const parseDateList = (raw: string) =>
    raw
      .split(/[\s,]+/)
      .map((s) => s.trim())
      .filter((s) => /^\d{4}-\d{2}-\d{2}$/.test(s));

  const openEditModal = (b: BatchDto) => {
    setEditImpact(null);
    setEditBatch({
      id: b.id,
      version: b.version,
      name: b.name,
      academicYear: b.academicYear,
      startDate: b.startDate,
      endDate: b.endDate ?? '',
      timezone: b.timezone ?? 'Asia/Kolkata',
      dailyNotificationTime: b.dailyNotificationTime ?? '00:00',
      includeSaturdays: b.includeSaturdays ?? true,
      status: b.status,
      departmentIds: (b.departments ?? []).map((d) => d.id),
      holidayDatesText: '',
      workingDatesText: '',
    });
  };

  const handlePreviewImpact = async () => {
    if (!editBatch) return;
    const impact = await apiClient.previewBatchEditImpact(editBatch.id, {
      startDate: editBatch.startDate,
      endDate: editBatch.endDate || null,
      includeSaturdays: editBatch.includeSaturdays,
      holidayDates: parseDateList(editBatch.holidayDatesText),
      workingDates: parseDateList(editBatch.workingDatesText),
    });
    setEditImpact(impact.data);
  };

  return (
    <div className="form-grid">
      {notice && (
        <div className="card" style={{ background: '#ecfdf5', borderColor: '#6ee7b7' }}>
          {notice}
        </div>
      )}

      <div className="two-col-grid">
        <Card
          title="Configurable Daily Notification Schedule"
          actions={
            <button
              type="button"
              className="btn-secondary btn-sm"
              disabled={runNotifSweepMutation.isPending}
              onClick={() => runNotifSweepMutation.mutate()}
            >
              Run Check Now
            </button>
          }
        >
          <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: 13 }}>
            Daily notifications (modules, home study, today&apos;s aptitude, assessments &amp; resource links) dispatch
            automatically at this time in each batch&apos;s configured timezone without duplicates.
          </p>
          <form
            className="filter-group"
            onSubmit={(e) => {
              e.preventDefault();
              saveNotifSettingsMutation.mutate();
            }}
          >
            <input
              type="time"
              value={notifForm.dailyNotificationTime}
              onChange={(e) => setNotifForm({ ...notifForm, dailyNotificationTime: e.target.value })}
              required
            />
            <input
              value={notifForm.timezone}
              onChange={(e) => setNotifForm({ ...notifForm, timezone: e.target.value })}
              placeholder="Asia/Kolkata"
              style={{ width: 140 }}
              required
            />
            <button type="submit" className="btn-primary btn-sm" disabled={saveNotifSettingsMutation.isPending}>
              Save Notification Time
            </button>
          </form>
        </Card>

        <Card
          title="Student Next-Day & Future Visibility (Global Setting)"
          actions={
            <div className="filter-group">
              <button
                type="button"
                className="btn-primary btn-sm"
                disabled={globalFutureMutation.isPending}
                onClick={() => globalFutureMutation.mutate(true)}
              >
                Unlock Future
              </button>
              <button
                type="button"
                className="btn-secondary btn-sm"
                disabled={globalFutureMutation.isPending}
                onClick={() => globalFutureMutation.mutate(false)}
              >
                Auto-Date Lock
              </button>
            </div>
          }
        >
          <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
            Under Auto-Date Lock (default), approved batch schedules automatically advance to the next academic
            day at 12:00 AM in each batch&apos;s timezone (`Asia/Kolkata`) without manual intervention.
          </p>
        </Card>
      </div>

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
            placeholder="Email Code (e.g. 104)"
            value={deptForm.emailCode}
            onChange={(e) => setDeptForm({ ...deptForm, emailCode: e.target.value })}
            style={{ width: 140 }}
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
        <div className="filter-group" style={{ flexWrap: 'wrap', gap: 8 }}>
          {deptsQuery.data?.data.map((d: DepartmentDto) => (
            <button
              key={d.id}
              type="button"
              className="btn-secondary btn-sm"
              onClick={() =>
                setEditDept({
                  id: d.id,
                  code: d.code,
                  emailCode: d.emailCode ?? '',
                  name: d.name,
                })
              }
              title="Click to edit department details or code"
            >
              {d.code}
              {d.emailCode ? ` [${d.emailCode}]` : ''} — {d.name} ✎
            </button>
          ))}
        </div>
      </Card>

      <Card title="Academic Batches (Cohort &amp; Timetable Configuration)">
        <form
          className="form-grid"
          style={{ marginBottom: 16 }}
          onSubmit={(e) => {
            e.preventDefault();
            setBatchError(null);
            if (batchForm.departmentIds.length === 0) {
              setBatchError('Select at least one department for this batch');
              return;
            }
            createBatch.mutate();
          }}
        >
          <div className="filter-group" style={{ flexWrap: 'wrap' }}>
            <input
              placeholder="Batch Name (e.g. 2025, 2026)"
              value={batchForm.name}
              onChange={(e) => setBatchForm({ ...batchForm, name: e.target.value })}
              required
            />
            <input
              placeholder="Cohort Duration (e.g. 2025-2029)"
              value={batchForm.academicYear}
              onChange={(e) => setBatchForm({ ...batchForm, academicYear: e.target.value })}
              required
            />
            <input
              type="date"
              title="Timetable Start Date"
              value={batchForm.startDate}
              onChange={(e) => setBatchForm({ ...batchForm, startDate: e.target.value })}
              required
            />
            <input
              type="date"
              title="Timetable End Date (optional)"
              value={batchForm.endDate}
              onChange={(e) => setBatchForm({ ...batchForm, endDate: e.target.value })}
            />
            <input
              type="time"
              title="Daily Notification Time"
              value={batchForm.dailyNotificationTime}
              onChange={(e) =>
                setBatchForm({ ...batchForm, dailyNotificationTime: e.target.value })
              }
            />
            <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
              <input
                type="checkbox"
                checked={batchForm.includeSaturdays}
                onChange={(e) =>
                  setBatchForm({ ...batchForm, includeSaturdays: e.target.checked })
                }
              />
              Saturdays Working
            </label>
            <button type="submit" className="btn-primary" disabled={createBatch.isPending}>
              Create Batch
            </button>
          </div>
          <div className="filter-group" style={{ gap: 8, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--text-muted)' }}>Departments in Batch:</span>
            {deptsQuery.data?.data.map((d) => {
              const selected = batchForm.departmentIds.includes(d.id);
              return (
                <button
                  key={d.id}
                  type="button"
                  className={selected ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                  onClick={() => toggleDeptSelection(d.id)}
                >
                  {selected ? '✓ ' : ''}
                  {d.code}
                </button>
              );
            })}
          </div>
          {batchError && <div className="error-text">{batchError}</div>}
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
                  <th>Batch / Cohort</th>
                  <th>Timetable Dates</th>
                  <th>Depts</th>
                  <th>Students</th>
                  <th>Live Day</th>
                  <th>Notify Time</th>
                  <th>Schedule</th>
                  <th>Actions</th>
                </tr>
              </thead>
              <tbody>
                {batchesQuery.data?.data.map((b) => (
                  <tr key={b.id}>
                    <td>
                      <strong>{b.name}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        Cohort {b.academicYear} • <StatusBadge value={b.status} />
                      </div>
                    </td>
                    <td style={{ fontSize: 12 }}>
                      {b.startDate} → {b.endDate ?? 'Auto'}
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>
                        {b.timezone ?? 'Asia/Kolkata'} •{' '}
                        {b.includeSaturdays !== false ? 'Sat Working' : 'Sat Off'}
                      </div>
                    </td>
                    <td>{b.departmentCode}</td>
                    <td>{b.studentCount}</td>
                    <td>
                      <strong>Day {b.currentAcademicDay}</strong>
                      <div style={{ fontSize: 11, color: 'var(--text-muted)' }}>Auto at 12AM</div>
                    </td>
                    <td>{b.dailyNotificationTime ?? '00:00'}</td>
                    <td>
                      <StatusBadge value={b.scheduleApprovalStatus ?? 'NONE'} />
                    </td>
                    <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                      <button
                        type="button"
                        className="btn-primary btn-sm"
                        onClick={() => openEditModal(b)}
                      >
                        Edit Batch
                      </button>
                      <button
                        type="button"
                        className={b.allowFutureTasks ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                        onClick={() =>
                          updateBatchMutation.mutate({
                            id: b.id,
                            payload: {
                              version: b.version,
                              allowFutureTasks: !b.allowFutureTasks,
                            },
                          })
                        }
                      >
                        {b.allowFutureTasks ? 'Future Open' : 'Date-Locked'}
                      </button>
                      <button
                        type="button"
                        className="btn-secondary btn-sm"
                        style={{ color: '#b91c1c', borderColor: '#fca5a5' }}
                        onClick={() => void openDeleteModal(b)}
                      >
                        Delete Batch
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <PaginationControls pagination={batchesQuery.data?.pagination} onPageChange={setPage} />
        </StateView>
      </Card>

      {editDept && (
        <div className="modal-backdrop">
          <form
            className="modal-card form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              updateDeptMutation.mutate();
            }}
          >
            <h3 style={{ margin: 0 }}>Edit Department</h3>
            <div className="form-field">
              <label>Department Code</label>
              <input
                value={editDept.code}
                onChange={(e) => setEditDept({ ...editDept, code: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Institutional Email Code</label>
              <input
                value={editDept.emailCode}
                onChange={(e) => setEditDept({ ...editDept, emailCode: e.target.value })}
              />
            </div>
            <div className="form-field">
              <label>Department Name</label>
              <input
                value={editDept.name}
                onChange={(e) => setEditDept({ ...editDept, name: e.target.value })}
                required
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setEditDept(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary" disabled={updateDeptMutation.isPending}>
                Save Department
              </button>
            </div>
          </form>
        </div>
      )}

      {editBatch && (
        <div className="modal-backdrop">
          <form
            className="modal-card form-grid"
            style={{ maxWidth: 640, maxHeight: '90vh', overflowY: 'auto' }}
            onSubmit={(e) => {
              e.preventDefault();
              updateBatchMutation.mutate({
                id: editBatch.id,
                payload: {
                  version: editBatch.version,
                  name: editBatch.name,
                  academicYear: editBatch.academicYear,
                  startDate: editBatch.startDate,
                  endDate: editBatch.endDate || null,
                  timezone: editBatch.timezone,
                  dailyNotificationTime: editBatch.dailyNotificationTime,
                  includeSaturdays: editBatch.includeSaturdays,
                  status: editBatch.status,
                  departmentIds: editBatch.departmentIds,
                  holidayDates: parseDateList(editBatch.holidayDatesText),
                  workingDates: parseDateList(editBatch.workingDatesText),
                },
              });
            }}
          >
            <h3 style={{ margin: 0 }}>Edit Batch &amp; Academic Calendar Settings</h3>
            <div className="two-col-grid">
              <div className="form-field">
                <label>Batch Name</label>
                <input
                  value={editBatch.name}
                  onChange={(e) => setEditBatch({ ...editBatch, name: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Cohort Duration (e.g. 2025-2029)</label>
                <input
                  value={editBatch.academicYear}
                  onChange={(e) => setEditBatch({ ...editBatch, academicYear: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Academic Start Date</label>
                <input
                  type="date"
                  value={editBatch.startDate}
                  onChange={(e) => setEditBatch({ ...editBatch, startDate: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Academic End Date</label>
                <input
                  type="date"
                  value={editBatch.endDate}
                  onChange={(e) => setEditBatch({ ...editBatch, endDate: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Timezone</label>
                <input
                  value={editBatch.timezone}
                  onChange={(e) => setEditBatch({ ...editBatch, timezone: e.target.value })}
                  required
                />
              </div>
              <div className="form-field">
                <label>Daily Notification Time</label>
                <input
                  type="time"
                  value={editBatch.dailyNotificationTime}
                  onChange={(e) =>
                    setEditBatch({ ...editBatch, dailyNotificationTime: e.target.value })
                  }
                  required
                />
              </div>
            </div>

            <div className="filter-group" style={{ justifyContent: 'space-between' }}>
              <label style={{ display: 'flex', alignItems: 'center', gap: 6, fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={editBatch.includeSaturdays}
                  onChange={(e) =>
                    setEditBatch({ ...editBatch, includeSaturdays: e.target.checked })
                  }
                />
                Saturdays are Working Academic Days
              </label>
              <select
                value={editBatch.status}
                onChange={(e) => setEditBatch({ ...editBatch, status: e.target.value })}
              >
                <option value="PLANNED">PLANNED</option>
                <option value="ACTIVE">ACTIVE</option>
                <option value="COMPLETED">COMPLETED</option>
                <option value="ARCHIVED">ARCHIVED</option>
              </select>
            </div>

            <div>
              <label style={{ fontSize: 13, fontWeight: 600 }}>Departments in Batch</label>
              <div className="filter-group" style={{ gap: 6, marginTop: 6, flexWrap: 'wrap' }}>
                {deptsQuery.data?.data.map((d) => {
                  const selected = editBatch.departmentIds.includes(d.id);
                  return (
                    <button
                      key={d.id}
                      type="button"
                      className={selected ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                      onClick={() =>
                        setEditBatch({
                          ...editBatch,
                          departmentIds: selected
                            ? editBatch.departmentIds.filter((id) => id !== d.id)
                            : [...editBatch.departmentIds, d.id],
                        })
                      }
                    >
                      {selected ? '✓ ' : ''}
                      {d.code}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="two-col-grid">
              <div className="form-field">
                <label>Add Holiday Dates (YYYY-MM-DD, comma-separated)</label>
                <input
                  placeholder="2026-12-25, 2027-01-01"
                  value={editBatch.holidayDatesText}
                  onChange={(e) => setEditBatch({ ...editBatch, holidayDatesText: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Convert Dates to Working (YYYY-MM-DD)</label>
                <input
                  placeholder="Optional override dates"
                  value={editBatch.workingDatesText}
                  onChange={(e) => setEditBatch({ ...editBatch, workingDatesText: e.target.value })}
                />
              </div>
            </div>

            {editImpact && (
              <div className="card" style={{ background: '#eff6ff', borderColor: '#bfdbfe', fontSize: 12 }}>
                <strong>Impact Summary:</strong> {editImpact.calendarDaysCount} calendar days •{' '}
                {editImpact.affectedCollegeItemsCount} learning modules &amp;{' '}
                {editImpact.affectedHomePlansCount} home plans remapped •{' '}
                {editImpact.affectedUpcomingAssessmentsCount} upcoming assessments recalculated •{' '}
                <strong>{editImpact.preservedCompletedAssessmentsCount}</strong> completed assessments &amp;{' '}
                <strong>{editImpact.preservedStartedOrCompletedContestsCount}</strong> active/completed contests
                preserved untouched.
                {editImpact.warnings.map((w, idx) => (
                  <div key={idx} style={{ marginTop: 4, color: '#1e3a8a' }}>
                    • {w}
                  </div>
                ))}
              </div>
            )}

            <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8, flexWrap: 'wrap' }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => void handlePreviewImpact()}
              >
                Preview Calendar Impact
              </button>
              <div className="filter-group">
                <button type="button" className="btn-secondary" onClick={() => setEditBatch(null)}>
                  Cancel
                </button>
                <button
                  type="submit"
                  className="btn-primary"
                  disabled={updateBatchMutation.isPending || editBatch.departmentIds.length === 0}
                >
                  {updateBatchMutation.isPending ? 'Applying...' : 'Save Batch Changes'}
                </button>
              </div>
            </div>
          </form>
        </div>
      )}

      {deleteTarget && (
        <div className="modal-backdrop">
          <form
            className="modal-card form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              deleteBatchMutation.mutate({ id: deleteTarget.batchId, confirmName: deleteConfirmName });
            }}
          >
            <h3 style={{ margin: 0, color: '#b91c1c' }}>Delete Batch: {deleteTarget.batchName}</h3>
            <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
              This will archive/remove active batch schedules while ending current batch links:
              <ul style={{ margin: '6px 0', paddingLeft: 18 }}>
                <li>Active students linked: <strong>{deleteTarget.studentsCount}</strong></li>
                <li>College items / Home plans: <strong>{deleteTarget.collegeItemsCount}</strong> / <strong>{deleteTarget.homePlansCount}</strong></li>
                <li>Assessments ({deleteTarget.assessmentAttemptsCount} attempts) / Contests ({deleteTarget.contestSubmissionsCount} subs): <strong>{deleteTarget.assessmentsCount}</strong> / <strong>{deleteTarget.contestsCount}</strong></li>
              </ul>
            </div>
            <div className="form-field">
              <label>Type <code>{deleteTarget.batchName}</code> to confirm deletion</label>
              <input
                value={deleteConfirmName}
                onChange={(e) => setDeleteConfirmName(e.target.value)}
                placeholder={deleteTarget.batchName}
                required
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setDeleteTarget(null)}>
                Cancel
              </button>
              <button
                type="submit"
                className="btn-primary"
                style={{ background: '#b91c1c', borderColor: '#b91c1c' }}
                disabled={
                  deleteBatchMutation.isPending ||
                  deleteConfirmName.trim().toLowerCase() !== deleteTarget.batchName.trim().toLowerCase()
                }
              >
                {deleteBatchMutation.isPending ? 'Deleting...' : 'Confirm Delete Batch'}
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
