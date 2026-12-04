import React, { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Card, PaginationControls, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function TimetableCalendarPage({
  rolePrefix,
}: {
  rolePrefix: 'admin' | 'coordinator';
}) {
  const qc = useQueryClient();
  const [selectedBatchId, setSelectedBatchId] = useState<number | ''>('');
  const [historyPage, setHistoryPage] = useState(1);

  const [newDay, setNewDay] = useState({
    academicDayNumber: '1',
    scheduledDate: new Date().toISOString().slice(0, 10),
    title: '',
    isLocked: false,
  });

  const [editEntry, setEditEntry] = useState<{
    id: number;
    title: string;
    scheduledDate: string;
    isLocked: boolean;
    version: number;
    reason: string;
  } | null>(null);

  const [holidayForm, setHolidayForm] = useState({
    calendarDate: new Date().toISOString().slice(0, 10),
    isHoliday: true,
    label: '',
  });

  const batchesQuery = useQuery({
    queryKey: ['batches', rolePrefix],
    queryFn: () => apiClient.listBatches(rolePrefix, { page: 1, limit: 100 }),
  });

  const activeBatchId =
    selectedBatchId !== '' ? selectedBatchId : batchesQuery.data?.data[0]?.id ?? '';

  const timetableQuery = useQuery({
    queryKey: ['timetable', rolePrefix, activeBatchId],
    enabled: Boolean(activeBatchId),
    queryFn: () => apiClient.listTimetable(rolePrefix, Number(activeBatchId)),
  });

  const holidaysQuery = useQuery({
    queryKey: ['holidays', rolePrefix, activeBatchId],
    enabled: Boolean(activeBatchId),
    queryFn: () => apiClient.listHolidays(rolePrefix, Number(activeBatchId)),
  });

  const historyQuery = useQuery({
    queryKey: ['schedule-history', rolePrefix, activeBatchId, historyPage],
    enabled: Boolean(activeBatchId),
    queryFn: () =>
      apiClient.listScheduleHistory(rolePrefix, {
        batchId: Number(activeBatchId),
        page: historyPage,
        limit: 10,
      }),
  });

  const createDayMutation = useMutation({
    mutationFn: () =>
      apiClient.createTimetableEntry(rolePrefix, {
        batchId: Number(activeBatchId),
        academicDayNumber: Number(newDay.academicDayNumber),
        scheduledDate: newDay.scheduledDate,
        title: newDay.title,
        isLocked: newDay.isLocked,
      }),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['timetable'] });
      setNewDay({ ...newDay, title: '' });
    },
  });

  const updateDayMutation = useMutation({
    mutationFn: () =>
      apiClient.updateTimetableEntry(rolePrefix, editEntry!.id, {
        title: editEntry!.title,
        scheduledDate: editEntry!.scheduledDate,
        isLocked: editEntry!.isLocked,
        reason: editEntry!.reason,
        version: editEntry!.version,
      }),
    onSuccess: () => {
      setEditEntry(null);
      void qc.invalidateQueries({ queryKey: ['timetable'] });
      void qc.invalidateQueries({ queryKey: ['schedule-history'] });
    },
  });

  const holidayMutation = useMutation({
    mutationFn: () =>
      apiClient.upsertHoliday(rolePrefix, Number(activeBatchId), holidayForm),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['holidays'] });
      setHolidayForm({ ...holidayForm, label: '' });
    },
  });

  return (
    <div className="form-grid">
      <Card title="Select Batch">
        <select
          value={activeBatchId}
          onChange={(e) => setSelectedBatchId(e.target.value ? Number(e.target.value) : '')}
        >
          {batchesQuery.data?.data.map((b) => (
            <option key={b.id} value={b.id}>
              {b.name} ({b.departmentCode})
            </option>
          ))}
        </select>
      </Card>

      {activeBatchId && (
        <>
          <Card title="Academic Day Timetable">
            <form
              className="filter-group"
              style={{ marginBottom: 14 }}
              onSubmit={(e) => {
                e.preventDefault();
                createDayMutation.mutate();
              }}
            >
              <input
                type="number"
                min={1}
                placeholder="Day #"
                value={newDay.academicDayNumber}
                onChange={(e) => setNewDay({ ...newDay, academicDayNumber: e.target.value })}
                style={{ width: 90 }}
                required
              />
              <input
                type="date"
                value={newDay.scheduledDate}
                onChange={(e) => setNewDay({ ...newDay, scheduledDate: e.target.value })}
                required
              />
              <input
                placeholder="Session title..."
                value={newDay.title}
                onChange={(e) => setNewDay({ ...newDay, title: e.target.value })}
                required
              />
              <label style={{ fontSize: 13 }}>
                <input
                  type="checkbox"
                  checked={newDay.isLocked}
                  onChange={(e) => setNewDay({ ...newDay, isLocked: e.target.checked })}
                />{' '}
                Locked
              </label>
              <button type="submit" className="btn-primary">
                Add Academic Day
              </button>
            </form>

            <StateView
              loading={timetableQuery.isLoading}
              error={timetableQuery.error}
              empty={timetableQuery.data?.data.length === 0}
            >
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Academic Day</th>
                      <th>Date</th>
                      <th>Title</th>
                      <th>Lock State</th>
                      <th>Version</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {timetableQuery.data?.data.map((entry) => (
                      <tr key={entry.id}>
                        <td>Day {entry.academicDayNumber}</td>
                        <td>{entry.scheduledDate}</td>
                        <td>{entry.title}</td>
                        <td>
                          <StatusBadge value={entry.isLocked ? 'LOCKED' : 'ACTIVE'} />
                        </td>
                        <td>v{entry.version}</td>
                        <td>
                          <button
                            type="button"
                            className="btn-secondary btn-sm"
                            onClick={() =>
                              setEditEntry({
                                id: entry.id,
                                title: entry.title,
                                scheduledDate: entry.scheduledDate,
                                isLocked: entry.isLocked,
                                version: entry.version,
                                reason: '',
                              })
                            }
                          >
                            Reschedule
                          </button>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </StateView>
          </Card>

          <Card title="Working Days & Holiday Overrides">
            <form
              className="filter-group"
              style={{ marginBottom: 14 }}
              onSubmit={(e) => {
                e.preventDefault();
                holidayMutation.mutate();
              }}
            >
              <input
                type="date"
                value={holidayForm.calendarDate}
                onChange={(e) => setHolidayForm({ ...holidayForm, calendarDate: e.target.value })}
                required
              />
              <select
                value={holidayForm.isHoliday ? '1' : '0'}
                onChange={(e) =>
                  setHolidayForm({ ...holidayForm, isHoliday: e.target.value === '1' })
                }
              >
                <option value="1">Holiday</option>
                <option value="0">Working Day (e.g. Sunday override)</option>
              </select>
              <input
                placeholder="Label (e.g. Special Bootcamp)"
                value={holidayForm.label}
                onChange={(e) => setHolidayForm({ ...holidayForm, label: e.target.value })}
                required
              />
              <button type="submit" className="btn-secondary">
                Save Override
              </button>
            </form>
            <div className="filter-group">
              {holidaysQuery.data?.data.map((h) => (
                <span key={h.id} className="badge badge-info">
                  {h.calendarDate}: {h.label} ({h.isHoliday ? 'Holiday' : 'Working'})
                </span>
              ))}
            </div>
          </Card>

          <Card title="Schedule Change History">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Day</th>
                    <th>Changed By</th>
                    <th>Reason</th>
                    <th>Timestamp</th>
                  </tr>
                </thead>
                <tbody>
                  {historyQuery.data?.data.map((h) => (
                    <tr key={h.id}>
                      <td>Day {h.academicDayNumber}</td>
                      <td>{h.changedByName}</td>
                      <td>{h.reason}</td>
                      <td>{new Date(h.createdAt).toLocaleString()}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <PaginationControls
              pagination={historyQuery.data?.pagination}
              onPageChange={setHistoryPage}
            />
          </Card>
        </>
      )}

      {editEntry && (
        <div className="modal-backdrop">
          <form
            className="modal-card form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              updateDayMutation.mutate();
            }}
          >
            <h3 style={{ margin: 0 }}>Update Timetable (Mandatory Reason)</h3>
            <div className="form-field">
              <label>Title</label>
              <input
                value={editEntry.title}
                onChange={(e) => setEditEntry({ ...editEntry, title: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Scheduled Date</label>
              <input
                type="date"
                value={editEntry.scheduledDate}
                onChange={(e) => setEditEntry({ ...editEntry, scheduledDate: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Mandatory Change Reason (notifies affected batch students)</label>
              <textarea
                value={editEntry.reason}
                onChange={(e) => setEditEntry({ ...editEntry, reason: e.target.value })}
                minLength={5}
                required
              />
            </div>
            {updateDayMutation.error && (
              <div className="error-text">
                {updateDayMutation.error instanceof Error
                  ? updateDayMutation.error.message
                  : 'Update failed'}
              </div>
            )}
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setEditEntry(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save & Notify Batch
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
