import React, { useMemo, useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { BatchScheduleOverviewResponse } from '@nec-elite/shared-types';
import { Card, StateView, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

type ScheduleViewMode =
  | 'complete'
  | 'dayWise'
  | 'weekWise'
  | 'courseWise'
  | 'deptWise'
  | 'assessments'
  | 'contests'
  | 'aptitude'
  | 'homeStudy';

export function TimetableCalendarPage({
  rolePrefix,
}: {
  rolePrefix: 'admin' | 'coordinator';
}) {
  const qc = useQueryClient();
  const [selectedBatchId, setSelectedBatchId] = useState<number | ''>('');
  const [selectedDeptId, setSelectedDeptId] = useState<number | ''>('');
  const [viewMode, setViewMode] = useState<ScheduleViewMode>('dayWise');
  const [selectedDay, setSelectedDay] = useState<number>(1);
  const [actionMsg, setActionMsg] = useState<string | null>(null);

  const [holidayForm, setHolidayForm] = useState({
    calendarDate: new Date().toISOString().slice(0, 10),
    isHoliday: true,
    label: '',
  });

  const [swapForm, setSwapForm] = useState({
    dayA: '1',
    dayB: '2',
    reason: '',
  });

  const [editItem, setEditItem] = useState<{
    id: number;
    title: string;
    description: string;
    startTime: string;
    endTime: string;
    durationMinutes: number;
    targetDayNumber: number;
    reason: string;
  } | null>(null);

  const [editHomeTask, setEditHomeTask] = useState<{
    id: number;
    title: string;
    description: string;
    durationMinutes: number;
    reason: string;
  } | null>(null);

  const [reschedAssessment, setReschedAssessment] = useState<{
    id: number;
    title: string;
    academicDayNumber: number;
    durationMinutes: number;
    reason: string;
  } | null>(null);

  const [addForm, setAddForm] = useState({
    startTime: '15:20',
    endTime: '16:20',
    durationMinutes: '60',
    itemType: 'CODING_PRACTICE',
    title: '',
    description: '',
    reason: '',
  });

  const batchesQuery = useQuery({
    queryKey: ['batches', rolePrefix],
    queryFn: () => apiClient.listBatches(rolePrefix, { page: 1, limit: 100 }),
  });

  const activeBatchId =
    selectedBatchId !== '' ? Number(selectedBatchId) : batchesQuery.data?.data[0]?.id ?? '';

  const scheduleQuery = useQuery({
    queryKey: ['schedule-overview', rolePrefix, activeBatchId],
    enabled: Boolean(activeBatchId),
    queryFn: async () => {
      const res = await apiClient.getBatchScheduleOverview(rolePrefix, Number(activeBatchId));
      return res.data as unknown as BatchScheduleOverviewResponse;
    },
  });

  const holidaysQuery = useQuery({
    queryKey: ['holidays', rolePrefix, activeBatchId],
    enabled: Boolean(activeBatchId),
    queryFn: () => apiClient.listHolidays(rolePrefix, Number(activeBatchId)),
  });

  const overview = scheduleQuery.data;
  const depts = overview?.batch.departments ?? [];
  const activeDeptId = selectedDeptId !== '' ? Number(selectedDeptId) : depts[0]?.id ?? undefined;

  const workingCalendarDays = useMemo(
    () => (overview?.calendar ?? []).filter((c) => c.dayType === 'WORKING' && c.academicDayNumber),
    [overview],
  );
  const maxDayNum = workingCalendarDays.reduce(
    (m, d) => Math.max(m, d.academicDayNumber ?? 1),
    1,
  );

  const dayCollegeItems = useMemo(
    () =>
      (overview?.collegeItems ?? []).filter(
        (i) =>
          i.academicDayNumber === selectedDay &&
          (!activeDeptId || i.departmentId === activeDeptId),
      ),
    [overview, selectedDay, activeDeptId],
  );

  const dayHomePlan = useMemo(
    () =>
      (overview?.homePlans ?? []).find(
        (p) =>
          p.academicDayNumber === selectedDay &&
          (!activeDeptId || p.departmentId === activeDeptId),
      ) ?? null,
    [overview, selectedDay, activeDeptId],
  );

  const dayAssessments = useMemo(
    () =>
      (overview?.assessments ?? []).filter(
        (a) =>
          a.academicDayNumber === selectedDay &&
          (!a.departmentId || !activeDeptId || a.departmentId === activeDeptId),
      ),
    [overview, selectedDay, activeDeptId],
  );

  const dayCalendarMeta = useMemo(
    () =>
      (overview?.calendar ?? []).find((c) => c.academicDayNumber === selectedDay) ?? null,
    [overview, selectedDay],
  );

  const invalidateAll = () => {
    void qc.invalidateQueries({ queryKey: ['schedule-overview', rolePrefix, activeBatchId] });
    void qc.invalidateQueries({ queryKey: ['batches', rolePrefix] });
  };

  const approvePublishMutation = useMutation({
    mutationFn: () =>
      apiClient.approveAndPublishBatchSchedule(rolePrefix, Number(activeBatchId), {
        approveContestsToo: true,
        activatePendingStudentsToo: true,
      }),
    onSuccess: (res) => {
      setActionMsg(
        `Batch schedule published! Published ${res.data.publishedContestsCount} Sunday contest(s) and activated ${res.data.activatedStudentsCount} pending student(s). Flagged assessments skipped: ${res.data.flaggedAssessmentsCount}.`,
      );
      invalidateAll();
    },
  });

  const swapMutation = useMutation({
    mutationFn: () =>
      apiClient.swapScheduleDays(rolePrefix, Number(activeBatchId), {
        departmentId: activeDeptId!,
        dayA: Number(swapForm.dayA),
        dayB: Number(swapForm.dayB),
        reason: swapForm.reason,
      }),
    onSuccess: () => {
      setActionMsg(`Swapped Academic Day ${swapForm.dayA} ↔ Day ${swapForm.dayB}.`);
      setSwapForm({ ...swapForm, reason: '' });
      invalidateAll();
    },
  });

  const saveEditItemMutation = useMutation({
    mutationFn: async () => {
      if (!editItem) return;
      const orig = overview?.collegeItems.find((i) => i.id === editItem.id);
      if (orig && editItem.targetDayNumber !== orig.academicDayNumber) {
        await apiClient.moveCollegeScheduleItem(
          rolePrefix,
          editItem.id,
          editItem.targetDayNumber,
          editItem.reason,
        );
      }
      await apiClient.editCollegeScheduleItem(rolePrefix, editItem.id, {
        title: editItem.title,
        description: editItem.description,
        startTime: editItem.startTime || null,
        endTime: editItem.endTime || null,
        durationMinutes: editItem.durationMinutes,
        reason: editItem.reason,
      });
    },
    onSuccess: () => {
      setEditItem(null);
      setActionMsg('Updated schedule activity and logged history.');
      invalidateAll();
    },
  });

  const deleteItemMutation = useMutation({
    mutationFn: (vars: { id: number; reason: string }) =>
      apiClient.deleteCollegeScheduleItem(rolePrefix, vars.id, vars.reason),
    onSuccess: () => {
      setActionMsg('Removed activity and logged change history.');
      invalidateAll();
    },
  });

  const addItemMutation = useMutation({
    mutationFn: () =>
      apiClient.addCollegeScheduleItem(rolePrefix, Number(activeBatchId), {
        departmentId: activeDeptId!,
        academicDayNumber: selectedDay,
        startTime: addForm.startTime,
        endTime: addForm.endTime,
        durationMinutes: Number(addForm.durationMinutes),
        itemType: addForm.itemType,
        title: addForm.title,
        description: addForm.description || null,
        reason: addForm.reason,
      }),
    onSuccess: () => {
      setAddForm({ ...addForm, title: '', description: '', reason: '' });
      setActionMsg(`Added new activity to Day ${selectedDay}.`);
      invalidateAll();
    },
  });

  const saveHomeTaskMutation = useMutation({
    mutationFn: () =>
      apiClient.editHomeStudyTask(rolePrefix, editHomeTask!.id, {
        title: editHomeTask!.title,
        description: editHomeTask!.description,
        durationMinutes: editHomeTask!.durationMinutes,
        reason: editHomeTask!.reason,
      }),
    onSuccess: () => {
      setEditHomeTask(null);
      setActionMsg('Updated home study task and logged history.');
      invalidateAll();
    },
  });

  const reschedAssessmentMutation = useMutation({
    mutationFn: () =>
      apiClient.rescheduleAssessment(rolePrefix, reschedAssessment!.id, {
        academicDayNumber: reschedAssessment!.academicDayNumber,
        durationMinutes: reschedAssessment!.durationMinutes,
        reason: reschedAssessment!.reason,
      }),
    onSuccess: () => {
      setReschedAssessment(null);
      setActionMsg('Rescheduled assessment and updated calendar.');
      invalidateAll();
    },
  });

  const holidayMutation = useMutation({
    mutationFn: () => apiClient.upsertHoliday(rolePrefix, Number(activeBatchId), holidayForm),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['holidays'] });
      setHolidayForm({ ...holidayForm, label: '' });
    },
  });

  const weekGroups = useMemo(() => {
    const map = new Map<
      number,
      { weekNumber: number; days: number[]; dates: string[]; sundayDate: string | null }
    >();
    for (const c of overview?.calendar ?? []) {
      const entry = map.get(c.weekNumber) ?? {
        weekNumber: c.weekNumber,
        days: [],
        dates: [],
        sundayDate: null,
      };
      if (c.dayType === 'SUNDAY') {
        entry.sundayDate = c.calendarDate;
      } else if (c.dayType === 'WORKING' && c.academicDayNumber) {
        entry.days.push(c.academicDayNumber);
        entry.dates.push(c.calendarDate);
      }
      map.set(c.weekNumber, entry);
    }
    return Array.from(map.values()).sort((a, b) => a.weekNumber - b.weekNumber);
  }, [overview]);

  return (
    <div className="form-grid">
      <Card
        title="Schedule Management Dashboard"
        actions={
          overview && (
            <div className="filter-group" style={{ gap: 8 }}>
              <StatusBadge value={overview.batch.scheduleApprovalStatus ?? 'NONE'} />
              <button
                type="button"
                className="btn-primary btn-sm"
                disabled={approvePublishMutation.isPending}
                onClick={() => approvePublishMutation.mutate()}
              >
                {approvePublishMutation.isPending
                  ? 'Publishing...'
                  : 'Approve & Publish Batch Schedule'}
              </button>
            </div>
          )
        }
      >
        <div className="filter-group" style={{ gap: 10 }}>
          <div className="form-field" style={{ minWidth: 220 }}>
            <label>Batch</label>
            <select
              value={activeBatchId}
              onChange={(e) => {
                setSelectedBatchId(e.target.value ? Number(e.target.value) : '');
                setSelectedDeptId('');
                setSelectedDay(1);
              }}
            >
              {batchesQuery.data?.data.map((b) => (
                <option key={b.id} value={b.id}>
                  Batch {b.name} ({b.startDate} → {b.endDate ?? 'Auto'})
                </option>
              ))}
            </select>
          </div>
          {depts.length > 0 && (
            <div className="form-field" style={{ minWidth: 160 }}>
              <label>Department View</label>
              <select
                value={activeDeptId ?? ''}
                onChange={(e) => setSelectedDeptId(e.target.value ? Number(e.target.value) : '')}
              >
                {depts.map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        {actionMsg && (
          <div
            className="card"
            style={{ marginTop: 12, background: '#ecfdf5', borderColor: '#6ee7b7', fontSize: 13 }}
          >
            {actionMsg}
          </div>
        )}

        <div className="filter-group" style={{ marginTop: 12, gap: 6, flexWrap: 'wrap' }}>
          {(
            [
              ['dayWise', 'Day-Wise Viewer (Day 1..N)'],
              ['complete', 'Complete Batch Calendar'],
              ['weekWise', 'Week-Wise Schedule'],
              ['courseWise', 'Course-Wise Schedule'],
              ['deptWise', 'Department-Wise Summary'],
              ['assessments', 'Assessment Calendar'],
              ['contests', 'Sunday Contest Calendar'],
              ['aptitude', 'Aptitude Calendar'],
              ['homeStudy', 'Home-Study Schedule'],
            ] as Array<[ScheduleViewMode, string]>
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={viewMode === key ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
              onClick={() => setViewMode(key)}
            >
              {label}
            </button>
          ))}
        </div>
      </Card>

      {overview && (
        <StateView loading={scheduleQuery.isLoading} error={scheduleQuery.error} empty={false}>
          {viewMode === 'dayWise' && (
            <>
              <Card
                title={`Day ${selectedDay} Inspector ${dayCalendarMeta ? `(${dayCalendarMeta.calendarDate})` : ''}`}
                actions={
                  <div className="filter-group" style={{ gap: 6 }}>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={selectedDay <= 1}
                      onClick={() => setSelectedDay((d) => Math.max(1, d - 1))}
                    >
                      Prev Day
                    </button>
                    <select
                      value={selectedDay}
                      onChange={(e) => setSelectedDay(Number(e.target.value))}
                    >
                      {Array.from({ length: maxDayNum }, (_, idx) => idx + 1).map((d) => (
                        <option key={d} value={d}>
                          Day {d}
                        </option>
                      ))}
                    </select>
                    <button
                      type="button"
                      className="btn-secondary btn-sm"
                      disabled={selectedDay >= maxDayNum}
                      onClick={() => setSelectedDay((d) => Math.min(maxDayNum, d + 1))}
                    >
                      Next Day
                    </button>
                  </div>
                }
              >
                <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: 13 }}>
                  Flexible duration-based schedule derived from uploaded batch workbook (no fixed clock/lunch restrictions). Inspecting all resources, practice problems, assessments &amp; 5–6h Home Study for Day {selectedDay}.
                </p>

                <div className="table-wrap">
                  <table>
                    <thead>
                      <tr>
                        <th>Duration / Window</th>
                        <th>Type</th>
                        <th>Activity &amp; Resources</th>
                        <th>Status</th>
                        <th>Manage</th>
                      </tr>
                    </thead>
                    <tbody>
                      {dayCollegeItems.map((item) => (
                        <tr key={item.id}>
                          <td style={{ whiteSpace: 'nowrap' }}>
                            {item.startTime && item.endTime
                              ? `${item.startTime}–${item.endTime} (${item.durationMinutes}m)`
                              : `${item.durationMinutes} min`}
                          </td>
                          <td>
                            <StatusBadge value={item.itemType} />
                          </td>
                          <td>
                            <strong>{item.title}</strong>
                            {item.description && (
                              <div style={{ fontSize: 12, color: 'var(--text-muted)', whiteSpace: 'pre-line' }}>
                                {item.description}
                              </div>
                            )}
                            {item.details && (
                              <details style={{ marginTop: 6, fontSize: 12 }}>
                                <summary style={{ cursor: 'pointer', color: '#1d4ed8', fontWeight: 600 }}>
                                  View Learning Objectives &amp; Outcome
                                </summary>
                                <div style={{ marginTop: 6, padding: 8, background: '#f8fafc', borderRadius: 6, border: '1px solid var(--border)' }}>
                                  {item.details.learningObjectives?.length > 0 && (
                                    <div>
                                      <strong>Objectives:</strong> {item.details.learningObjectives.join(' • ')}
                                    </div>
                                  )}
                                  {item.details.syllabusContext && (
                                    <div style={{ marginTop: 4 }}>
                                      <strong>Syllabus Context:</strong> {item.details.syllabusContext}
                                    </div>
                                  )}
                                  {item.details.expectedOutcome && (
                                    <div style={{ marginTop: 4 }}>
                                      <strong>Expected Outcome:</strong> {item.details.expectedOutcome}
                                    </div>
                                  )}
                                </div>
                              </details>
                            )}
                            {item.resources.length > 0 && (
                              <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap', marginTop: 4 }}>
                                {item.resources.map((r, rIdx) =>
                                  r.linkAvailable && r.url ? (
                                    <a
                                      key={rIdx}
                                      href={r.url}
                                      target="_blank"
                                      rel="noreferrer"
                                      className="badge badge-info"
                                      style={{ textDecoration: 'underline' }}
                                    >
                                      {r.title}
                                    </a>
                                  ) : (
                                    <span key={rIdx} className="badge badge-warning">
                                      {r.title} (Link unavailable)
                                    </span>
                                  ),
                                )}
                              </div>
                            )}
                          </td>
                          <td>
                            <StatusBadge value={(item as unknown as { approvalStatus?: string }).approvalStatus ?? 'PENDING_APPROVAL'} />
                          </td>
                          <td style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() =>
                                setEditItem({
                                  id: item.id,
                                  title: item.title,
                                  description: item.description ?? '',
                                  startTime: item.startTime ?? '',
                                  endTime: item.endTime ?? '',
                                  durationMinutes: item.durationMinutes,
                                  targetDayNumber: item.academicDayNumber,
                                  reason: '',
                                })
                              }
                            >
                              Edit / Move
                            </button>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() =>
                                deleteItemMutation.mutate({
                                  id: item.id,
                                  reason: `Removed slot from Day ${selectedDay} by ${rolePrefix}`,
                                })
                              }
                            >
                              Remove
                            </button>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>

                {dayAssessments.length > 0 && (
                  <div style={{ marginTop: 14 }}>
                    <h4 style={{ marginBottom: 6 }}>Assessments Scheduled on Day {selectedDay}</h4>
                    {dayAssessments.map((a) => (
                      <div key={a.id} className="card" style={{ marginBottom: 6 }}>
                        <strong>{a.title}</strong> • {a.durationMinutes}m •{' '}
                        <StatusBadge value={a.status} />{' '}
                        <StatusBadge value={a.validationStatus ?? 'VALID'} />
                      </div>
                    ))}
                  </div>
                )}

                {dayHomePlan && (
                  <div style={{ marginTop: 16 }}>
                    <h4 style={{ marginBottom: 8 }}>
                      5–6 Hour Home Study Plan (Day {dayHomePlan.academicDayNumber} •{' '}
                      {dayHomePlan.totalMinutes} min)
                    </h4>
                    <div className="table-wrap">
                      <table>
                        <thead>
                          <tr>
                            <th>Type</th>
                            <th>Home Task &amp; Resources</th>
                            <th>Duration</th>
                            <th>Action</th>
                          </tr>
                        </thead>
                        <tbody>
                          {dayHomePlan.tasks.map((t) => (
                            <tr key={t.id}>
                              <td>
                                <StatusBadge value={t.sourceTag} />
                              </td>
                              <td>
                                <strong>{t.title}</strong>
                                {t.description && (
                                  <div style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                                    {t.description}
                                  </div>
                                )}
                              </td>
                              <td>{t.durationMinutes}m</td>
                              <td>
                                <button
                                  type="button"
                                  className="btn-secondary btn-sm"
                                  onClick={() =>
                                    setEditHomeTask({
                                      id: t.id,
                                      title: t.title,
                                      description: t.description ?? '',
                                      durationMinutes: t.durationMinutes,
                                      reason: '',
                                    })
                                  }
                                >
                                  Edit Task
                                </button>
                              </td>
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  </div>
                )}
              </Card>

              <div className="two-col-grid">
                <Card title={`Swap Two Academic Days (${depts.find((d) => d.id === activeDeptId)?.code ?? 'Dept'})`}>
                  <form
                    className="form-grid"
                    onSubmit={(e) => {
                      e.preventDefault();
                      swapMutation.mutate();
                    }}
                  >
                    <div className="filter-group">
                      <input
                        type="number"
                        min={1}
                        max={maxDayNum}
                        placeholder="Day A"
                        value={swapForm.dayA}
                        onChange={(e) => setSwapForm({ ...swapForm, dayA: e.target.value })}
                        required
                      />
                      <span>↔</span>
                      <input
                        type="number"
                        min={1}
                        max={maxDayNum}
                        placeholder="Day B"
                        value={swapForm.dayB}
                        onChange={(e) => setSwapForm({ ...swapForm, dayB: e.target.value })}
                        required
                      />
                    </div>
                    <input
                      placeholder="Mandatory reason for swapping days..."
                      value={swapForm.reason}
                      onChange={(e) => setSwapForm({ ...swapForm, reason: e.target.value })}
                      minLength={3}
                      required
                    />
                    <button
                      type="submit"
                      className="btn-primary btn-sm"
                      disabled={!activeDeptId || swapMutation.isPending}
                    >
                      Swap Day A ↔ Day B
                    </button>
                  </form>
                </Card>

              {rolePrefix !== 'admin' && (
                <Card title={`Add Custom Activity to Day ${selectedDay}`}>
                  <form
                    className="form-grid"
                    onSubmit={(e) => {
                      e.preventDefault();
                      addItemMutation.mutate();
                    }}
                  >
                    <div className="filter-group">
                      <input
                        type="time"
                        value={addForm.startTime}
                        onChange={(e) => setAddForm({ ...addForm, startTime: e.target.value })}
                      />
                      <input
                        type="time"
                        value={addForm.endTime}
                        onChange={(e) => setAddForm({ ...addForm, endTime: e.target.value })}
                      />
                      <select
                        value={addForm.itemType}
                        onChange={(e) => setAddForm({ ...addForm, itemType: e.target.value })}
                      >
                        <option value="CODING_PRACTICE">CODING_PRACTICE</option>
                        <option value="TOPIC_LEARNING">TOPIC_LEARNING</option>
                        <option value="COMPANY_PROBLEM">COMPANY_PROBLEM</option>
                        <option value="PRACTICAL">PRACTICAL</option>
                        <option value="APTITUDE">APTITUDE</option>
                      </select>
                    </div>
                    <input
                      placeholder="Activity title..."
                      value={addForm.title}
                      onChange={(e) => setAddForm({ ...addForm, title: e.target.value })}
                      required
                    />
                    <input
                      placeholder="Reason for adding activity..."
                      value={addForm.reason}
                      onChange={(e) => setAddForm({ ...addForm, reason: e.target.value })}
                      required
                    />
                    <button
                      type="submit"
                      className="btn-secondary btn-sm"
                      disabled={!activeDeptId || addItemMutation.isPending}
                    >
                      Add Activity
                    </button>
                  </form>
                </Card>
              )}
              </div>
            </>
          )}

          {viewMode === 'complete' && (
            <Card title="Complete Academic Calendar (Sundays Excluded from Day Numbering)">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Calendar Date</th>
                      <th>Type</th>
                      <th>Academic Day</th>
                      <th>Week</th>
                      <th>Label</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.calendar.map((c) => (
                      <tr key={c.id}>
                        <td>{c.calendarDate}</td>
                        <td>
                          <StatusBadge value={c.dayType} />
                        </td>
                        <td>{c.academicDayNumber ? `Day ${c.academicDayNumber}` : '— (Non-Academic)'}</td>
                        <td>Week {c.weekNumber}</td>
                        <td>{c.label}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {viewMode === 'weekWise' && (
            <Card title="Week-Wise Training & Sunday Contest Mapping">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Week</th>
                      <th>Working Days Covered</th>
                      <th>Date Span</th>
                      <th>Sunday Contest Date</th>
                      <th>Contest Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {weekGroups.map((w) => {
                      const contest = overview.contests.find((c) => c.weekNumber === w.weekNumber);
                      return (
                        <tr key={w.weekNumber}>
                          <td>Week {w.weekNumber}</td>
                          <td>
                            {w.days.length > 0
                              ? `Days ${w.days[0]}–${w.days[w.days.length - 1]}`
                              : '—'}
                          </td>
                          <td>
                            {w.dates[0] ?? '—'} → {w.dates[w.dates.length - 1] ?? '—'}
                          </td>
                          <td>{w.sundayDate ?? '—'}</td>
                          <td>{contest ? <StatusBadge value={contest.status} /> : 'None'}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {viewMode === 'courseWise' && (
            <Card title="Course-Wise Curriculum & Assessment Specs">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Scope</th>
                      <th>Course</th>
                      <th>Days</th>
                      <th>Duration</th>
                      <th>Assessment Rule</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.courses.map((c) => (
                      <tr key={c.id}>
                        <td>
                          <StatusBadge value={c.departmentScope} />
                        </td>
                        <td>{c.courseName}</td>
                        <td>{c.daysLabel}</td>
                        <td>{c.durationLabel}</td>
                        <td style={{ fontSize: 12 }}>{c.assessmentDetails ?? '—'}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {viewMode === 'deptWise' && (
            <Card title="Department-Wise Schedule Coverage">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Department</th>
                      <th>In-College Items</th>
                      <th>Home Study Plans</th>
                      <th>Assessments</th>
                    </tr>
                  </thead>
                  <tbody>
                    {depts.map((d) => (
                      <tr key={d.id}>
                        <td>
                          <strong>{d.code}</strong> ({d.name})
                        </td>
                        <td>{overview.collegeItems.filter((i) => i.departmentId === d.id).length}</td>
                        <td>{overview.homePlans.filter((p) => p.departmentId === d.id).length}</td>
                        <td>
                          {
                            overview.assessments.filter(
                              (a) => a.departmentId === d.id || a.departmentId === null,
                            ).length
                          }
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {(viewMode === 'assessments' || viewMode === 'aptitude') && (
            <Card
              title={
                viewMode === 'aptitude'
                  ? 'Aptitude Assessment Calendar (Saturday 30Q + Monthly 60Q)'
                  : 'All Course & Aptitude Assessments'
              }
            >
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Kind</th>
                      <th>Title</th>
                      <th>Day / Date</th>
                      <th>Pattern</th>
                      <th>Validation</th>
                      <th>Status</th>
                      <th>Action</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.assessments
                      .filter((a) =>
                        viewMode === 'aptitude'
                          ? a.assessmentKind !== 'COURSE_ASSESSMENT'
                          : true,
                      )
                      .map((a) => (
                        <tr key={a.id}>
                          <td>
                            <StatusBadge value={a.assessmentKind} />
                          </td>
                          <td>
                            {a.title}
                            {a.validationIssues && a.validationIssues.length > 0 && (
                              <div className="error-text" style={{ fontSize: 11 }}>
                                Flagged: {a.validationIssues.join('; ')}
                              </div>
                            )}
                          </td>
                          <td>
                            Day {a.academicDayNumber} ({a.scheduledDate})
                          </td>
                          <td>
                            {a.durationMinutes}m • {a.codingQuestionCount}C + {a.mcqQuestionCount}Q
                          </td>
                          <td>
                            <StatusBadge value={a.validationStatus ?? 'VALID'} />
                          </td>
                          <td>
                            <StatusBadge value={a.status} />
                          </td>
                          <td>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() =>
                                setReschedAssessment({
                                  id: a.id,
                                  title: a.title,
                                  academicDayNumber: a.academicDayNumber,
                                  durationMinutes: a.durationMinutes,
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
            </Card>
          )}

          {viewMode === 'contests' && (
            <Card title="Auto-Generated Sunday Contest Calendar (2E + 2M + 2H + 15 MCQs)">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Week</th>
                      <th>Title</th>
                      <th>Sunday Date</th>
                      <th>Composition</th>
                      <th>Validation</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.contests.map((c) => (
                      <tr key={c.id}>
                        <td>Week {c.weekNumber ?? '—'}</td>
                        <td>{c.title}</td>
                        <td>{new Date(c.startTime).toISOString().slice(0, 10)}</td>
                        <td>
                          {c.easyCount ?? 0}E + {c.mediumCount}M + {c.hardCount}H + {c.mcqCount ?? 0} MCQ
                        </td>
                        <td>
                          <StatusBadge value={c.validationStatus ?? 'VALID'} />
                        </td>
                        <td>
                          <StatusBadge value={c.status} />
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

          {viewMode === 'homeStudy' && (
            <Card title="5–6 Hour Home Study Plans">
              <div className="table-wrap">
                <table>
                  <thead>
                    <tr>
                      <th>Day / Date</th>
                      <th>Dept</th>
                      <th>Total Duration</th>
                      <th>Tasks</th>
                      <th>Status</th>
                    </tr>
                  </thead>
                  <tbody>
                    {overview.homePlans
                      .filter((p) => !activeDeptId || p.departmentId === activeDeptId)
                      .map((p) => (
                        <tr key={p.id}>
                          <td>
                            Day {p.academicDayNumber} ({p.scheduledDate})
                          </td>
                          <td>{(p as unknown as { departmentCode?: string }).departmentCode ?? '—'}</td>
                          <td>{p.totalMinutes} min</td>
                          <td>{p.tasks.length} tasks</td>
                          <td>
                            <button
                              type="button"
                              className="btn-secondary btn-sm"
                              onClick={() => {
                                setSelectedDay(p.academicDayNumber);
                                setViewMode('dayWise');
                              }}
                            >
                              Inspect / Edit Day {p.academicDayNumber}
                            </button>
                          </td>
                        </tr>
                      ))}
                  </tbody>
                </table>
              </div>
            </Card>
          )}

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
                <option value="0">Working Day Override</option>
              </select>
              <input
                placeholder="Label (e.g. Festival Holiday)"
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

          <Card title="Schedule Change History (Previous vs New Value + Reason)">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>When</th>
                    <th>Action</th>
                    <th>Day</th>
                    <th>Changed By</th>
                    <th>Reason</th>
                  </tr>
                </thead>
                <tbody>
                  {overview.changeHistory.map((h) => (
                    <tr key={h.id}>
                      <td>{new Date(h.createdAt).toLocaleString()}</td>
                      <td>
                        <code>{h.actionType}</code>
                      </td>
                      <td>{h.academicDayNumber ? `Day ${h.academicDayNumber}` : 'Batch'}</td>
                      <td>{h.changedByName}</td>
                      <td>{h.reason}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </StateView>
      )}

      {editItem && (
        <div className="modal-backdrop">
          <form
            className="modal-card form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              saveEditItemMutation.mutate();
            }}
          >
            <h3 style={{ margin: 0 }}>Edit / Move College Activity</h3>
            <div className="form-field">
              <label>Title</label>
              <input
                value={editItem.title}
                onChange={(e) => setEditItem({ ...editItem, title: e.target.value })}
                required
              />
            </div>
            <div className="filter-group">
              <div className="form-field">
                <label>Start (optional)</label>
                <input
                  type="time"
                  value={editItem.startTime}
                  onChange={(e) => setEditItem({ ...editItem, startTime: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>End (optional)</label>
                <input
                  type="time"
                  value={editItem.endTime}
                  onChange={(e) => setEditItem({ ...editItem, endTime: e.target.value })}
                />
              </div>
              <div className="form-field">
                <label>Duration (min)</label>
                <input
                  type="number"
                  min={5}
                  max={600}
                  value={editItem.durationMinutes}
                  onChange={(e) =>
                    setEditItem({ ...editItem, durationMinutes: Number(e.target.value) })
                  }
                  required
                />
              </div>
              <div className="form-field">
                <label>Move to Academic Day</label>
                <input
                  type="number"
                  min={1}
                  max={maxDayNum}
                  value={editItem.targetDayNumber}
                  onChange={(e) =>
                    setEditItem({ ...editItem, targetDayNumber: Number(e.target.value) })
                  }
                  required
                />
              </div>
            </div>
            <div className="form-field">
              <label>Reason (logged to audit history)</label>
              <textarea
                value={editItem.reason}
                onChange={(e) => setEditItem({ ...editItem, reason: e.target.value })}
                minLength={3}
                required
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setEditItem(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Changes
              </button>
            </div>
          </form>
        </div>
      )}

      {editHomeTask && (
        <div className="modal-backdrop">
          <form
            className="modal-card form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              saveHomeTaskMutation.mutate();
            }}
          >
            <h3 style={{ margin: 0 }}>Edit Home Study Task</h3>
            <div className="form-field">
              <label>Title</label>
              <input
                value={editHomeTask.title}
                onChange={(e) => setEditHomeTask({ ...editHomeTask, title: e.target.value })}
                required
              />
            </div>
            <div className="form-field">
              <label>Duration (minutes)</label>
              <input
                type="number"
                min={5}
                max={360}
                value={editHomeTask.durationMinutes}
                onChange={(e) =>
                  setEditHomeTask({ ...editHomeTask, durationMinutes: Number(e.target.value) })
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Reason</label>
              <textarea
                value={editHomeTask.reason}
                onChange={(e) => setEditHomeTask({ ...editHomeTask, reason: e.target.value })}
                minLength={3}
                required
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button type="button" className="btn-secondary" onClick={() => setEditHomeTask(null)}>
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Save Home Task
              </button>
            </div>
          </form>
        </div>
      )}

      {reschedAssessment && (
        <div className="modal-backdrop">
          <form
            className="modal-card form-grid"
            onSubmit={(e) => {
              e.preventDefault();
              reschedAssessmentMutation.mutate();
            }}
          >
            <h3 style={{ margin: 0 }}>Reschedule Assessment: {reschedAssessment.title}</h3>
            <div className="form-field">
              <label>Academic Day Number</label>
              <input
                type="number"
                min={1}
                max={maxDayNum}
                value={reschedAssessment.academicDayNumber}
                onChange={(e) =>
                  setReschedAssessment({
                    ...reschedAssessment,
                    academicDayNumber: Number(e.target.value),
                  })
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Duration (minutes)</label>
              <input
                type="number"
                min={10}
                max={300}
                value={reschedAssessment.durationMinutes}
                onChange={(e) =>
                  setReschedAssessment({
                    ...reschedAssessment,
                    durationMinutes: Number(e.target.value),
                  })
                }
                required
              />
            </div>
            <div className="form-field">
              <label>Reason</label>
              <textarea
                value={reschedAssessment.reason}
                onChange={(e) =>
                  setReschedAssessment({ ...reschedAssessment, reason: e.target.value })
                }
                minLength={3}
                required
              />
            </div>
            <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
              <button
                type="button"
                className="btn-secondary"
                onClick={() => setReschedAssessment(null)}
              >
                Cancel
              </button>
              <button type="submit" className="btn-primary">
                Reschedule Assessment
              </button>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
