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
  const [activeTab, setActiveTab] = useState<'college' | 'home' | 'syllabus'>('college');
  const [selectedDay, setSelectedDay] = useState<number | ''>('');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');
  const [search, setSearch] = useState('');
  const [aptQuizDay, setAptQuizDay] = useState<number | null>(null);
  const [aptAnswers, setAptAnswers] = useState<Record<string, number>>({});

  const electivesQuery = useQuery({
    queryKey: ['student-my-electives'],
    queryFn: () => apiClient.getMyElectives(),
  });

  const updateElectivesMutation = useMutation({
    mutationFn: (codes: string[]) => apiClient.updateMyElectives(codes),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['student-my-electives'] });
      void qc.invalidateQueries({ queryKey: ['student-college-schedule'] });
      void qc.invalidateQueries({ queryKey: ['student-home-study-plan'] });
      void qc.invalidateQueries({ queryKey: ['student-study-plan'] });
      void qc.invalidateQueries({ queryKey: ['student-assessments'] });
    },
  });

  const aptQuizQuery = useQuery({
    queryKey: ['daily-aptitude-quiz', aptQuizDay],
    enabled: aptQuizDay !== null,
    queryFn: () => apiClient.getDailyAptitudeQuiz(aptQuizDay!),
  });

  const submitAptQuizMutation = useMutation({
    mutationFn: () => apiClient.submitDailyAptitudeQuiz(aptQuizDay!, aptAnswers),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['daily-aptitude-quiz', aptQuizDay] });
      void qc.invalidateQueries({ queryKey: ['student-dashboard'] });
    },
  });

  const collegeQuery = useQuery({
    queryKey: ['student-college-schedule', selectedDay, statusFilter],
    queryFn: () =>
      apiClient.getStudentCollegeSchedule({
        academicDay: selectedDay || undefined,
        status: statusFilter || undefined,
      }),
  });

  const homeQuery = useQuery({
    queryKey: ['student-home-study-plan', selectedDay],
    queryFn: () =>
      apiClient.getStudentHomeStudyPlan({
        academicDay: selectedDay || undefined,
      }),
  });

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

  const toggleCollegeMutation = useMutation({
    mutationFn: (vars: { itemId: number; status: 'PENDING' | 'COMPLETED' }) =>
      apiClient.toggleCollegeScheduleStatus(vars.itemId, vars.status),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['student-college-schedule'] });
      void qc.invalidateQueries({ queryKey: ['student-dashboard'] });
    },
  });

  const toggleHomeMutation = useMutation({
    mutationFn: (vars: { taskId: number; status: 'PENDING' | 'COMPLETED' }) =>
      apiClient.toggleHomeStudyTaskStatus(vars.taskId, vars.status),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['student-home-study-plan'] });
      void qc.invalidateQueries({ queryKey: ['student-dashboard'] });
    },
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
  const collegeMeta = collegeQuery.data?.data.meta;

  const renderResourceLinks = (
    resources: Array<{
      resourceType: string;
      title: string;
      url: string | null;
      linkAvailable: boolean;
      companyTags?: string | null;
    }>,
  ) => {
    if (!resources || resources.length === 0) return null;
    return (
      <div style={{ display: 'flex', flexWrap: 'wrap', gap: 6, marginTop: 6 }}>
        {resources.map((r, idx) =>
          r.url && r.linkAvailable ? (
            <a
              key={idx}
              href={r.url}
              target="_blank"
              rel="noreferrer"
              className="badge badge-info"
              style={{ textDecoration: 'none' }}
            >
              {r.title} ↗
            </a>
          ) : (
            <span
              key={idx}
              className="badge badge-warning"
              title="Direct URL unavailable — open platform manually"
            >
              {r.title} (Link unavailable)
            </span>
          ),
        )}
      </div>
    );
  };

  return (
    <div className="form-grid">
      <Card
        title="Automated Learning Schedule & Home Study Plan"
        actions={
          <div className="filter-group">
            <span className="badge badge-info">
              Current Day: Day {collegeMeta?.currentAcademicDay ?? roadmapMeta?.currentAcademicDay ?? 1}
            </span>
            <StatusBadge
              value={
                (collegeMeta?.allowFutureTasks ?? roadmapMeta?.allowFutureTasks)
                  ? 'FUTURE UNLOCKED'
                  : 'PAST & CURRENT ONLY'
              }
            />
          </div>
        }
      >
        <div className="toolbar" style={{ marginBottom: 0 }}>
          <div className="filter-group">
            <button
              type="button"
              className={activeTab === 'college' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveTab('college')}
            >
              Daily Learning Schedule
            </button>
            <button
              type="button"
              className={activeTab === 'home' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveTab('home')}
            >
              Home Study Plan (5–6 Hours)
            </button>
            <button
              type="button"
              className={activeTab === 'syllabus' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setActiveTab('syllabus')}
            >
              Day-Wise Syllabus Tasks
            </button>
          </div>
          <div className="filter-group">
            <input
              type="number"
              min={1}
              max={120}
              placeholder="Filter Day #"
              value={selectedDay}
              onChange={(e) => setSelectedDay(e.target.value ? Number(e.target.value) : '')}
              style={{ width: 120 }}
            />
          </div>
        </div>
      </Card>

      {electivesQuery.data?.data && (
        <Card title="Registered Mathematics Electives (Days 54–66)">
          <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 8 }}>
            Select your registered elective courses. Unselected elective blocks automatically display Contest Practice instead.
          </div>
          <div style={{ display: 'flex', flexWrap: 'wrap', gap: 8 }}>
            {electivesQuery.data.data.availableCodes.map((el) => {
              const registered = electivesQuery.data.data.registrations.some(
                (r) => r.courseCode === el.code,
              );
              return (
                <button
                  key={el.code}
                  type="button"
                  className={registered ? 'btn-primary btn-sm' : 'btn-secondary btn-sm'}
                  disabled={updateElectivesMutation.isPending}
                  onClick={() => {
                    const current = electivesQuery.data.data.registrations.map((r) => r.courseCode);
                    const next = registered
                      ? current.filter((c) => c !== el.code)
                      : [...current, el.code];
                    updateElectivesMutation.mutate(next);
                  }}
                >
                  {registered ? '✓ Registered: ' : '+ Register: '}
                  {el.code} ({el.daysLabel})
                </button>
              );
            })}
          </div>
        </Card>
      )}

      {activeTab === 'college' && (
        <Card title="1. Daily Learning Schedule (Workbook-Driven Flexible Durations)">
          <StateView
            loading={collegeQuery.isLoading}
            error={collegeQuery.error}
            empty={(collegeQuery.data?.data.items ?? []).length === 0}
            emptyMessage="No In-College schedule items generated yet."
          >
            <div className="form-grid">
              {(collegeQuery.data?.data.items ?? []).map((item) => {
                const isDone = item.status === 'COMPLETED';
                return (
                  <div
                    key={item.id}
                    style={{
                      padding: 12,
                      border: '1px solid var(--border)',
                      borderRadius: 8,
                      display: 'flex',
                      justifyContent: 'space-between',
                      gap: 12,
                      alignItems: 'flex-start',
                    }}
                  >
                    <div style={{ flex: 1 }}>
                      <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                        <strong>Day {item.academicDayNumber}</strong> ({item.scheduledDate}) •{' '}
                        <code>
                          {item.startTime && item.endTime
                            ? `${item.startTime} – ${item.endTime} (${item.durationMinutes}m)`
                            : `${item.durationMinutes} min`}
                        </code>{' '}
                        • <StatusBadge value={item.itemType} />
                      </div>
                      <div style={{ fontWeight: 700 }}>{item.title}</div>
                      {item.description && (
                        <div
                          style={{
                            fontSize: 13,
                            color: 'var(--text-muted)',
                            marginTop: 4,
                            whiteSpace: 'pre-line',
                          }}
                        >
                          {item.description}
                        </div>
                      )}
                      {item.details && (
                        <details style={{ marginTop: 8, fontSize: 12, color: '#334155' }}>
                          <summary style={{ cursor: 'pointer', fontWeight: 600, color: '#1d4ed8' }}>
                            View Full Learning Objectives, Syllabus Context &amp; Expected Outcome
                          </summary>
                          <div style={{ marginTop: 8, padding: 10, background: '#f8fafc', borderRadius: 6, border: '1px solid var(--border)' }}>
                            {item.details.learningObjectives?.length > 0 && (
                              <div style={{ marginBottom: 6 }}>
                                <strong>Learning Objectives:</strong>
                                <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                                  {item.details.learningObjectives.map((obj, idx) => (
                                    <li key={idx}>{obj}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                            {item.details.syllabusContext && (
                              <div style={{ marginBottom: 6 }}>
                                <strong>Syllabus Context:</strong> {item.details.syllabusContext}
                              </div>
                            )}
                            {item.details.expectedOutcome && (
                              <div style={{ marginBottom: 6 }}>
                                <strong>Expected Outcome:</strong> {item.details.expectedOutcome}
                              </div>
                            )}
                            {item.details.practiceBreakdown?.length > 0 && (
                              <div>
                                <strong>Practice Breakdown:</strong>
                                <ul style={{ margin: '4px 0', paddingLeft: 18 }}>
                                  {item.details.practiceBreakdown.map((p, idx) => (
                                    <li key={idx}>{p}</li>
                                  ))}
                                </ul>
                              </div>
                            )}
                          </div>
                        </details>
                      )}
                      {renderResourceLinks(item.resources)}
                    </div>
                    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
                      <StatusBadge value={item.status} />
                      {item.itemType === 'APTITUDE' && (
                        <button
                          type="button"
                          className="btn-primary btn-sm"
                          onClick={() => {
                            setAptAnswers({});
                            setAptQuizDay(item.academicDayNumber);
                          }}
                        >
                          Practice 10 Qs
                        </button>
                      )}
                      <button
                        type="button"
                        className={isDone ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}
                        onClick={() =>
                          toggleCollegeMutation.mutate({
                            itemId: item.id,
                            status: isDone ? 'PENDING' : 'COMPLETED',
                          })
                        }
                      >
                        {isDone ? 'Undo' : 'Mark Done'}
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>
          </StateView>
        </Card>
      )}

      {activeTab === 'home' && (
        <Card title="2. Home Study Plan (5–6 Hours Daily — Reinforcing College Topics)">
          <StateView
            loading={homeQuery.isLoading}
            error={homeQuery.error}
            empty={(homeQuery.data?.data.plans ?? []).length === 0}
            emptyMessage="No Home Study Plan generated yet."
          >
            <div className="form-grid">
              {(homeQuery.data?.data.plans ?? []).map((plan) => (
                <div
                  key={plan.id}
                  className="card"
                  style={{ marginBottom: 0, borderColor: '#bfdbfe' }}
                >
                  <div className="toolbar" style={{ marginBottom: 10 }}>
                    <div>
                      <strong>
                        Day {plan.academicDayNumber} ({plan.scheduledDate})
                      </strong>{' '}
                      • Total: <strong>{Math.round((plan.totalMinutes / 60) * 10) / 10} hrs</strong> (
                      {plan.totalMinutes} min)
                    </div>
                    <span className="badge badge-info">
                      Topics: {plan.syllabusTopics.slice(0, 2).join(', ')}
                    </span>
                  </div>
                  <div className="form-grid">
                    {plan.tasks.map((task) => {
                      const isDone = task.status === 'COMPLETED';
                      return (
                        <div
                          key={task.id}
                          style={{
                            padding: 10,
                            border: '1px solid var(--border)',
                            borderRadius: 8,
                            display: 'flex',
                            justifyContent: 'space-between',
                            gap: 12,
                          }}
                        >
                          <div style={{ flex: 1 }}>
                            <div style={{ fontSize: 12, color: 'var(--text-muted)', marginBottom: 4 }}>
                              <StatusBadge value={task.taskType} /> • {task.durationMinutes} min •{' '}
                              <span className="badge badge-info">
                                {task.sourceTag === 'WORKBOOK_RESOURCE' ? 'Workbook Resource' : 'Topic Practice'}
                              </span>
                            </div>
                            <div style={{ fontWeight: 700 }}>{task.title}</div>
                            {task.description && (
                              <div
                                style={{
                                  fontSize: 13,
                                  color: 'var(--text-muted)',
                                  marginTop: 4,
                                  whiteSpace: 'pre-line',
                                }}
                              >
                                {task.description}
                              </div>
                            )}
                            {renderResourceLinks(task.resources)}
                          </div>
                          <div style={{ display: 'flex', flexDirection: 'column', gap: 6, alignItems: 'flex-end' }}>
                            <StatusBadge value={task.status} />
                            <button
                              type="button"
                              className={isDone ? 'btn-secondary btn-sm' : 'btn-primary btn-sm'}
                              onClick={() =>
                                toggleHomeMutation.mutate({
                                  taskId: task.id,
                                  status: isDone ? 'PENDING' : 'COMPLETED',
                                })
                              }
                            >
                              {isDone ? 'Undo' : 'Complete'}
                            </button>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                </div>
              ))}
            </div>
          </StateView>
        </Card>
      )}

      {activeTab === 'syllabus' && (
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
      )}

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

      {aptQuizDay !== null && (
        <div className="modal-backdrop">
          <div className="modal-card form-grid" style={{ maxWidth: 680, maxHeight: '90vh', overflowY: 'auto' }}>
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3 style={{ margin: 0 }}>
                Daily Aptitude Practice (Day {aptQuizDay} — {aptQuizQuery.data?.data.topicName ?? '10 Questions'})
              </h3>
              <button type="button" className="btn-secondary btn-sm" onClick={() => setAptQuizDay(null)}>
                Close
              </button>
            </div>

            <StateView loading={aptQuizQuery.isLoading} error={aptQuizQuery.error}>
              {aptQuizQuery.data?.data && (
                <div className="form-grid">
                  {aptQuizQuery.data.data.attempt && (
                    <div className="card" style={{ background: '#ecfdf5', borderColor: '#a7f3d0', marginBottom: 0 }}>
                      <strong>Completed:</strong> {aptQuizQuery.data.data.attempt.correctCount} /{' '}
                      {aptQuizQuery.data.data.attempt.totalQuestions} ({aptQuizQuery.data.data.attempt.scorePercent}%)
                    </div>
                  )}

                  {aptQuizQuery.data.data.mcqs.map((m, idx) => {
                    const rev = aptQuizQuery.data.data.review?.find((r) => r.mcqId === m.id);
                    return (
                      <div key={m.id} style={{ padding: 10, border: '1px solid var(--border)', borderRadius: 8 }}>
                        <div style={{ fontSize: 13, marginBottom: 6 }}>
                          <strong>Q{idx + 1}:</strong> {m.questionText}
                        </div>
                        <div className="form-grid" style={{ gap: 4 }}>
                          {m.options.map((opt, oIdx) => (
                            <label key={oIdx} style={{ display: 'flex', gap: 8, alignItems: 'center', fontSize: 13 }}>
                              <input
                                type="radio"
                                name={`daily-apt-${m.id}`}
                                checked={(rev ? rev.selectedOption : aptAnswers[String(m.id)]) === oIdx}
                                disabled={Boolean(aptQuizQuery.data.data.attempt)}
                                onChange={() => setAptAnswers((p) => ({ ...p, [String(m.id)]: oIdx }))}
                              />
                              <span>{opt}</span>
                            </label>
                          ))}
                        </div>
                        {rev && (
                          <div style={{ fontSize: 12, marginTop: 6, color: rev.isCorrect ? '#047857' : '#b91c1c' }}>
                            {rev.isCorrect ? 'Correct' : `Incorrect (Correct option #${rev.correctOptionIndex + 1})`} —{' '}
                            {rev.explanation}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {!aptQuizQuery.data.data.attempt && (
                    <button
                      type="button"
                      className="btn-primary"
                      disabled={submitAptQuizMutation.isPending}
                      onClick={() => submitAptQuizMutation.mutate()}
                    >
                      {submitAptQuizMutation.isPending ? 'Grading Practice...' : 'Submit Daily Practice'}
                    </button>
                  )}
                </div>
              )}
            </StateView>
          </div>
        </div>
      )}
    </div>
  );
}
