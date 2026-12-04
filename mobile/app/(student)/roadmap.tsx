import React, { useState } from 'react';
import { Text, View } from 'react-native';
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
  const [page, setPage] = useState(1);
  const [statusFilter, setStatusFilter] = useState<string>('');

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
        title="My Personalized Day-Wise Study Plan"
        subtitle={
          roadmapMeta
            ? roadmapMeta.allowFutureTasks
              ? `Current: Day ${roadmapMeta.currentAcademicDay} • Future tasks unlocked by Admin`
              : `Current: Day ${roadmapMeta.currentAcademicDay} • Showing Past & Current (${roadmapMeta.hiddenFutureTasksCount} future tasks locked)`
            : undefined
        }
      >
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
    </ScreenScroll>
  );
}
