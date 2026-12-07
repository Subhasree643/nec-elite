import React, { useState } from 'react';
import { Linking, Text, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import type { StudyTaskStatus } from '@nec-elite/constants';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function StudentRoadmapScreen() {
  const qc = useQueryClient();
  const [tab, setTab] = useState<'college' | 'home' | 'syllabus'>('college');
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');

  const collegeQuery = useQuery({
    queryKey: ['mobile-student-college-schedule', statusFilter],
    queryFn: () =>
      mobileApiClient.getStudentCollegeSchedule({ status: statusFilter || undefined }),
  });

  const homeQuery = useQuery({
    queryKey: ['mobile-student-home-study-plan'],
    queryFn: () => mobileApiClient.getStudentHomeStudyPlan({}),
  });

  const studyPlanQuery = useQuery({
    queryKey: ['mobile-student-study-plan', page, statusFilter],
    queryFn: () =>
      mobileApiClient.listStudentStudyPlan({
        page,
        limit: 20,
        status: statusFilter || undefined,
      }),
  });

  const roadmapQuery = useQuery({
    queryKey: ['mobile-student-roadmap'],
    queryFn: () => mobileApiClient.getStudentRoadmap(),
  });

  const electivesQuery = useQuery({
    queryKey: ['mobile-student-electives'],
    queryFn: () => mobileApiClient.getMyElectives(),
  });

  const updateElectivesMutation = useMutation({
    mutationFn: (codes: string[]) => mobileApiClient.updateMyElectives(codes),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mobile-student-electives'] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-college-schedule'] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-home-study-plan'] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-study-plan'] });
    },
  });

  const toggleCollegeMutation = useMutation({
    mutationFn: (vars: { itemId: number; status: 'PENDING' | 'COMPLETED' }) =>
      mobileApiClient.toggleCollegeScheduleStatus(vars.itemId, vars.status),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mobile-student-college-schedule'] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-college-dash'] });
    },
  });

  const toggleHomeMutation = useMutation({
    mutationFn: (vars: { taskId: number; status: 'PENDING' | 'COMPLETED' }) =>
      mobileApiClient.toggleHomeStudyTaskStatus(vars.taskId, vars.status),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mobile-student-home-study-plan'] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-home-dash'] });
    },
  });

  const toggleTaskMutation = useMutation({
    mutationFn: (vars: { taskId: number; status: StudyTaskStatus; version: number }) =>
      mobileApiClient.updateStudyTaskStatus(vars.taskId, vars.status, vars.version),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mobile-student-study-plan'] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-dashboard'] });
    },
  });

  const completeMutation = useMutation({
    mutationFn: (activityId: number) => mobileApiClient.completeActivity(activityId),
    onSuccess: () => {
      void qc.invalidateQueries({ queryKey: ['mobile-student-roadmap'] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-dashboard'] });
    },
  });

  const roadmapMeta = studyPlanQuery.data?.meta;

  return (
    <ScreenScroll
      refreshing={studyPlanQuery.isRefetching || roadmapQuery.isRefetching}
      onRefresh={() => {
        void studyPlanQuery.refetch();
        void roadmapQuery.refetch();
      }}
    >
      <MobileCard
        title="Schedule & 5–6h Home Study Plan"
        subtitle={
          roadmapMeta
            ? roadmapMeta.allowFutureTasks
              ? `Current: Day ${roadmapMeta.currentAcademicDay} • Future tasks unlocked`
              : `Current: Day ${roadmapMeta.currentAcademicDay} • Past & Current Only`
            : undefined
        }
      >
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 8 }}>
          <PrimaryButton
            label="Daily Modules"
            variant={tab === 'college' ? 'primary' : 'secondary'}
            onPress={() => setTab('college')}
          />
          <PrimaryButton
            label="Home Study (5–6h)"
            variant={tab === 'home' ? 'primary' : 'secondary'}
            onPress={() => setTab('home')}
          />
          <PrimaryButton
            label="Syllabus"
            variant={tab === 'syllabus' ? 'primary' : 'secondary'}
            onPress={() => setTab('syllabus')}
          />
        </View>
        <View style={{ flexDirection: 'row', gap: 6 }}>
          {['', 'PENDING', 'COMPLETED'].map((st) => (
            <PrimaryButton
              key={st || 'ALL'}
              label={st || 'ALL'}
              variant={statusFilter === st ? 'primary' : 'secondary'}
              onPress={() => {
                setStatusFilter(st);
                setPage(1);
              }}
            />
          ))}
        </View>
      </MobileCard>

      {electivesQuery.data?.data && (
        <MobileCard title="Electives (Days 54–66)" subtitle="Unregistered blocks show Contest Practice">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
            {electivesQuery.data.data.availableCodes.map((el) => {
              const registered = electivesQuery.data.data.registrations.some(
                (r) => r.courseCode === el.code,
              );
              return (
                <PrimaryButton
                  key={el.code}
                  label={`${registered ? '✓ ' : '+ '}${el.code}`}
                  variant={registered ? 'primary' : 'secondary'}
                  disabled={updateElectivesMutation.isPending}
                  onPress={() => {
                    const current = electivesQuery.data.data.registrations.map((r) => r.courseCode);
                    const next = registered
                      ? current.filter((c) => c !== el.code)
                      : [...current, el.code];
                    updateElectivesMutation.mutate(next);
                  }}
                />
              );
            })}
          </View>
        </MobileCard>
      )}

      {tab === 'college' && (
        <MobileStateView
          loading={collegeQuery.isLoading}
          error={collegeQuery.error}
          empty={(collegeQuery.data?.data.items ?? []).length === 0}
          emptyMessage="No In-College schedule items generated yet."
        >
          {(collegeQuery.data?.data.items ?? []).map((item) => {
            const isDone = item.status === 'COMPLETED';
            return (
              <MobileCard
                key={item.id}
                title={`Day ${item.academicDayNumber} • ${item.startTime && item.endTime ? `${item.startTime}–${item.endTime}` : `${item.durationMinutes} min`}`}
                subtitle={`${item.itemType} • ${item.scheduledDate}`}
              >
                <Text style={{ fontWeight: '700' }}>{item.title}</Text>
                {item.description && <Text style={{ fontSize: 12, color: '#475569' }}>{item.description}</Text>}
                {item.details && (
                  <View style={{ backgroundColor: '#f8fafc', padding: 8, borderRadius: 6, gap: 4 }}>
                    {item.details.learningObjectives?.length > 0 && (
                      <Text style={{ fontSize: 11, color: '#1e3a8a' }}>
                        Objectives: {item.details.learningObjectives.join(' • ')}
                      </Text>
                    )}
                    {item.details.syllabusContext ? (
                      <Text style={{ fontSize: 11, color: '#334155' }}>
                        Context: {item.details.syllabusContext}
                      </Text>
                    ) : null}
                    {item.details.expectedOutcome ? (
                      <Text style={{ fontSize: 11, color: '#047857' }}>
                        Outcome: {item.details.expectedOutcome}
                      </Text>
                    ) : null}
                  </View>
                )}
                {item.resources.length > 0 && (
                  <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                    {item.resources.slice(0, 6).map((r, rIdx) =>
                      r.url && r.linkAvailable ? (
                        <PrimaryButton
                          key={rIdx}
                          label={`${r.title.slice(0, 26)} ↗`}
                          variant="secondary"
                          onPress={() => void Linking.openURL(r.url!)}
                        />
                      ) : (
                        <Text key={rIdx} style={{ fontSize: 11, color: '#64748b' }}>
                          • {r.title} (Link unavailable)
                        </Text>
                      ),
                    )}
                  </View>
                )}
                <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                  <MobileBadge value={item.status} />
                  <PrimaryButton
                    label={isDone ? 'Undo' : 'Mark Done'}
                    variant={isDone ? 'secondary' : 'primary'}
                    onPress={() =>
                      toggleCollegeMutation.mutate({
                        itemId: item.id,
                        status: isDone ? 'PENDING' : 'COMPLETED',
                      })
                    }
                  />
                </View>
              </MobileCard>
            );
          })}
        </MobileStateView>
      )}

      {tab === 'home' && (
        <MobileStateView
          loading={homeQuery.isLoading}
          error={homeQuery.error}
          empty={(homeQuery.data?.data.plans ?? []).length === 0}
          emptyMessage="No Home Study Plan generated yet."
        >
          {(homeQuery.data?.data.plans ?? []).map((plan) => (
            <MobileCard
              key={plan.id}
              title={`Day ${plan.academicDayNumber} Home Study (${plan.totalMinutes} min)`}
              subtitle={`${plan.scheduledDate} • ${plan.syllabusTopics[0] ?? ''}`}
            >
              {plan.tasks.map((task) => {
                const isDone = task.status === 'COMPLETED';
                return (
                  <View
                    key={task.id}
                    style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, gap: 4 }}
                  >
                    <Text style={{ fontWeight: '700' }}>
                      [{task.taskType}] {task.title} ({task.durationMinutes}m)
                    </Text>
                    {task.description ? (
                      <Text style={{ fontSize: 12, color: '#334155' }}>{task.description}</Text>
                    ) : null}
                    <Text style={{ fontSize: 11, color: '#475569' }}>
                      {task.sourceTag === 'WORKBOOK_RESOURCE' ? 'Workbook Resource' : 'Topic Practice'}
                    </Text>
                    {task.resources.map((r, idx) =>
                      r.url && r.linkAvailable ? (
                        <PrimaryButton
                          key={idx}
                          label={`${r.title.slice(0, 28)} ↗`}
                          variant="secondary"
                          onPress={() => void Linking.openURL(r.url!)}
                        />
                      ) : (
                        <Text key={idx} style={{ fontSize: 11, color: '#64748b' }}>
                          • {r.title} (Link unavailable)
                        </Text>
                      ),
                    )}
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                      <MobileBadge value={task.status} />
                      <PrimaryButton
                        label={isDone ? 'Undo' : 'Complete'}
                        variant={isDone ? 'secondary' : 'primary'}
                        onPress={() =>
                          toggleHomeMutation.mutate({
                            taskId: task.id,
                            status: isDone ? 'PENDING' : 'COMPLETED',
                          })
                        }
                      />
                    </View>
                  </View>
                );
              })}
            </MobileCard>
          ))}
        </MobileStateView>
      )}

      {tab === 'syllabus' && (
      <>
      <MobileStateView
        loading={studyPlanQuery.isLoading}
        error={studyPlanQuery.error}
        empty={studyPlanQuery.data?.data.length === 0}
        emptyMessage="No personalized study tasks allocated yet."
      >
        {studyPlanQuery.data?.data.map((task) => {
          const isDone = task.status === 'COMPLETED';
          return (
            <MobileCard
              key={task.id}
              title={`Day ${task.academicDayNumber}: ${task.topicName}`}
              subtitle={`${task.subjectName}${task.courseCode ? ` (${task.courseCode})` : ''} • ${task.durationMinutes}m${
                task.scheduledDate ? ` • ${task.scheduledDate}` : ''
              }`}
            >
              <Text>{task.taskTitle}</Text>
              {task.onlineCourses && (
                <Text style={{ fontSize: 12, color: '#475569' }}>
                  Courses: {task.onlineCourses}
                </Text>
              )}
              {task.practiceResources && (
                <Text style={{ fontSize: 12, color: '#475569' }}>
                  Practice: {task.practiceResources}
                </Text>
              )}
              {task.assessmentDetails && (
                <Text style={{ fontSize: 12, color: '#0f172a' }}>
                  Assessment: {task.assessmentDetails}
                </Text>
              )}
              <View style={{ flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center' }}>
                <MobileBadge value={task.status} />
                <PrimaryButton
                  label={isDone ? 'Mark Pending' : 'Mark Completed'}
                  variant={isDone ? 'secondary' : 'primary'}
                  onPress={() =>
                    toggleTaskMutation.mutate({
                      taskId: task.id,
                      status: isDone ? 'PENDING' : 'COMPLETED',
                      version: task.version,
                    })
                  }
                />
              </View>
            </MobileCard>
          );
        })}
        <MobilePagination pagination={studyPlanQuery.data?.pagination} onPageChange={setPage} />
      </MobileStateView>

      <MobileCard title="Batch Academic Roadmap">
        <MobileStateView
          loading={roadmapQuery.isLoading}
          error={roadmapQuery.error}
          empty={roadmapQuery.data?.data.length === 0}
        >
          {roadmapQuery.data?.data.map((day) => (
            <View
              key={day.id}
              style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 8, gap: 6 }}
            >
              <Text style={{ fontWeight: '700' }}>
                Academic Day {day.academicDayNumber}: {day.title} ({day.scheduledDate})
              </Text>
              <MobileBadge value={day.isLocked ? 'LOCKED' : 'ACTIVE'} />
              {!day.isLocked &&
                day.activities.map((act) => (
                  <View key={act.id} style={{ gap: 4 }}>
                    <Text style={{ fontWeight: '600' }}>
                      {act.title} ({act.durationMinutes}m)
                    </Text>
                    <PrimaryButton
                      label={act.completedByMe ? 'Completed' : 'Mark Complete'}
                      variant={act.completedByMe ? 'secondary' : 'primary'}
                      disabled={act.completedByMe}
                      onPress={() => completeMutation.mutate(act.id)}
                    />
                  </View>
                ))}
            </View>
          ))}
        </MobileStateView>
      </MobileCard>
      </>
      )}
    </ScreenScroll>
  );
}
