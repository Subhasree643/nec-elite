import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StudyTaskStatus } from '@nec-elite/constants';
import {
  Card,
  PaginationControls,
  StateView,
  StatusBadge,
} from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function StudentRoadmapPage() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [search, setSearch] = useState('');

  const studyPlanQuery = useQuery({
    queryKey: ['student-study-plan', page, statusFilter, search],
    queryFn: () =>
      apiClient.listStudentStudyPlan({
        page,
        limit: 20,
        status: statusFilter || undefined,
        search: search || undefined,
      }),
  });

  const roadmapQuery = useQuery({
    queryKey: ['student-roadmap'],
    queryFn: () => apiClient.getStudentRoadmap(),
  });

  const toggleTaskMutation = useMutation({
    mutationFn: (vars: { taskId: number; status: StudyTaskStatus; version: number }) =>
      apiClient.updateStudyTaskStatus(vars.taskId, vars.status, vars.version),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['student-study-plan'] });
      void qc.invalidateQueries({ queryKey: ['student-dashboard'] });
    },
  });

  const completeMutation = useMutation({
    mutationFn: (activityId: number) => apiClient.completeActivity(activityId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['student-roadmap'] });
      void qc.invalidateQueries({ queryKey: ['student-dashboard'] });
    },
  });

  const roadmapMeta = studyPlanQuery.data?.meta;

  return (
    <div className="form-grid">
      <Card
        title="My Personalized Day-Wise Study Plan"
        actions={
          roadmapMeta && (
            <div className="filter-group">
              <span className="badge badge-info">
                Current Day: Day {roadmapMeta.currentAcademicDay}
              </span>
              <StatusBadge
                value={roadmapMeta.allowFutureTasks ? 'FUTURE UNLOCKED' : 'PAST & CURRENT ONLY'}
              />
            </div>
          )
        }
      >
        {roadmapMeta && !roadmapMeta.allowFutureTasks && roadmapMeta.hiddenFutureTasksCount > 0 && (
          <p style={{ marginTop: 0, color: 'var(--text-muted)', fontSize: 13 }}>
            Showing Days 1–{roadmapMeta.currentAcademicDay} (past &amp; current).{' '}
            <strong>{roadmapMeta.hiddenFutureTasksCount}</strong> future tasks are locked until
            unlocked by your Admin or the batch advances.
          </p>
        )}
        <div className="toolbar">
          <div className="filter-group">
            <input
              placeholder="Search subject or topic..."
              value={search}
              onChange={(e) => {
                setSearch(e.target.value);
                setPage(1);
              }}
            />
            <select
              value={statusFilter}
              onChange={(e) => {
                setStatusFilter(e.target.value);
                setPage(1);
              }}
            >
              <option value="">All Tasks</option>
              <option value="PENDING">PENDING</option>
              <option value="COMPLETED">COMPLETED</option>
            </select>
          </div>
        </div>

        <StateView
          loading={studyPlanQuery.isLoading}
          error={studyPlanQuery.error}
          empty={studyPlanQuery.data?.data.length === 0}
          emptyMessage="No personalized study plan tasks allocated yet."
        >
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Date</th>
                  <th>Subject</th>
                  <th>Topic</th>
                  <th>Task</th>
                  <th>Duration</th>
                  <th>Status</th>
                  <th>Action</th>
                </tr>
              </thead>
              <tbody>
                {studyPlanQuery.data?.data.map((task) => {
                  const isDone = task.status === 'COMPLETED';
                  return (
                    <tr key={task.id}>
                      <td>
                        <strong>Day {task.academicDayNumber}</strong>
                      </td>
                      <td>{task.scheduledDate ?? '—'}</td>
                      <td>
                        <div>{task.subjectName}</div>
                        {task.courseCode && (
                          <code style={{ fontSize: 11 }}>{task.courseCode}</code>
                        )}
                      </td>
                      <td>
                        <div>{task.topicName}</div>
                        {(task.onlineCourses ||
                          task.practiceResources ||
                          task.companyProblems ||
                          task.assessmentDetails) && (
                          <details style={{ marginTop: 6, fontSize: 12, color: 'var(--text-muted)' }}>
                            <summary style={{ cursor: 'pointer', color: 'var(--primary)' }}>
                              Resources, Company Problems &amp; Assessment
                            </summary>
                            {task.onlineCourses && (
                              <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>
                                <strong>Online Courses:</strong> {task.onlineCourses}
                              </div>
                            )}
                            {task.practiceResources && (
                              <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>
                                <strong>Practice:</strong> {task.practiceResources}
                              </div>
                            )}
                            {task.companyProblems && (
                              <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>
                                <strong>Company Problems:</strong> {task.companyProblems}
                              </div>
                            )}
                            {task.assessmentDetails && (
                              <div style={{ marginTop: 4, whiteSpace: 'pre-wrap' }}>
                                <strong>Assessment:</strong> {task.assessmentDetails}
                              </div>
                            )}
                          </details>
                        )}
                      </td>
                      <td>{task.taskTitle}</td>
                      <td>{task.durationMinutes} min</td>
                      <td>
                        <StatusBadge value={task.status} />
                      </td>
                      <td>
                        <button
                          type="button"
                          className={isDone ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}
                          disabled={toggleTaskMutation.isPending}
                          onClick={() =>
                            toggleTaskMutation.mutate({
                              taskId: task.id,
                              status: isDone ? 'PENDING' : 'COMPLETED',
                              version: task.version,
                            })
                          }
                        >
                          {isDone ? 'Mark Pending' : 'Mark Completed'}
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
          <PaginationControls pagination={studyPlanQuery.data?.pagination} onPageChange={setPage} />
        </StateView>
      </Card>

      <Card title="Batch Academic Timetable">
        <StateView
          loading={roadmapQuery.isLoading}
          error={roadmapQuery.error}
          empty={roadmapQuery.data?.data.length === 0}
          emptyMessage="No batch roadmap entries scheduled yet."
        >
          <div className="form-grid">
            {roadmapQuery.data?.data.map((day) => (
              <div key={day.id} className="card" style={{ marginBottom: 0 }}>
                <div className="toolbar">
                  <div>
                    <strong>
                      Academic Day {day.academicDayNumber}: {day.title}
                    </strong>{' '}
                    <span style={{ color: 'var(--text-muted)', fontSize: 13 }}>
                      ({day.scheduledDate})
                    </span>
                  </div>
                  <StatusBadge value={day.isLocked ? 'LOCKED' : 'ACTIVE'} />
                </div>

                {day.isLocked ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
                    Future roadmap day is locked until its scheduled academic day opens.
                  </p>
                ) : day.activities.length === 0 ? (
                  <p style={{ margin: 0, color: 'var(--text-muted)', fontSize: 13 }}>
                    No activities attached to this day.
                  </p>
                ) : (
                  <div className="form-grid">
                    {day.activities.map((act) => (
                      <div
                        key={act.id}
                        style={{
                          display: 'flex',
                          justifyContent: 'space-between',
                          alignItems: 'center',
                          padding: 10,
                          border: '1px solid var(--border)',
                          borderRadius: 8,
                        }}
                      >
                        <div>
                          <strong>{act.title}</strong>{' '}
                          <span className="badge badge-info">{act.activityType}</span>
                          <div style={{ fontSize: 13, color: 'var(--text-muted)' }}>
                            {act.description} ({act.durationMinutes} min)
                          </div>
                        </div>
                        <button
                          type="button"
                          className={act.completedByMe ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}
                          disabled={act.completedByMe || completeMutation.isPending}
                          onClick={() => completeMutation.mutate(act.id)}
                        >
                          {act.completedByMe ? 'Completed' : 'Mark Complete'}
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        </StateView>
      </Card>
    </div>
  );
}
