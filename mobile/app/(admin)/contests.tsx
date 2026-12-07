import React, { useState } from 'react';
import { StyleSheet, Text, TextInput, View } from 'react-native';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  MobileBadge,
  MobileCard,
  MobilePagination,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function AdminContestsScreen() {
  const qc = useQueryClient();
  const [page, setPage] = useState(1);
  const [analysisContestId, setAnalysisContestId] = useState<number | null>(null);
  const [targetScope, setTargetScope] = useState<'BATCH' | 'DEPARTMENT' | 'INDIVIDUAL'>('BATCH');
  const [batchIdStr, setBatchIdStr] = useState('');
  const [deptIdStr, setDeptIdStr] = useState('');
  const [studentIdStr, setStudentIdStr] = useState('');
  const [fbTitle, setFbTitle] = useState('');
  const [fbMessage, setFbMessage] = useState('');
  const [fbNotice, setFbNotice] = useState<string | null>(null);

  const contestsQuery = useQuery({
    queryKey: ['mobile-admin-contests', page],
    queryFn: () => mobileApiClient.listAdminContests({ page, limit: 20 }),
  });

  const analysisQuery = useQuery({
    queryKey: ['mobile-admin-contest-analysis', analysisContestId],
    enabled: analysisContestId !== null,
    queryFn: () => mobileApiClient.getAdminContestAnalysis(analysisContestId!),
  });

  const leaderboardQuery = useQuery({
    queryKey: ['mobile-admin-contest-leaderboard', batchIdStr],
    queryFn: () =>
      mobileApiClient.getAdminContestLeaderboard({
        batchId: batchIdStr ? Number(batchIdStr) : undefined,
      }),
  });

  const reviewContest = useMutation({
    mutationFn: (vars: { id: number; decision: 'APPROVED' | 'REJECTED'; version: number }) =>
      mobileApiClient.approveContest(vars.id, vars.decision, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-contests'] }),
  });

  const publishContest = useMutation({
    mutationFn: (vars: { id: number; version: number }) =>
      mobileApiClient.publishContest(vars.id, vars.version),
    onSuccess: () => void qc.invalidateQueries({ queryKey: ['mobile-admin-contests'] }),
  });

  const sendFeedbackMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.sendAdminFeedback({
        targetScope,
        batchId: batchIdStr ? Number(batchIdStr) : null,
        departmentId: deptIdStr ? Number(deptIdStr) : null,
        studentId: studentIdStr ? Number(studentIdStr) : null,
        contestId: analysisContestId,
        title: fbTitle,
        message: fbMessage,
      }),
    onSuccess: (res) => {
      setFbNotice(`Sent to ${res.data.recipientCount} student(s).`);
      setFbTitle('');
      setFbMessage('');
    },
  });

  return (
    <ScreenScroll
      refreshing={contestsQuery.isRefetching}
      onRefresh={() => void contestsQuery.refetch()}
    >
      <MobileStateView
        loading={contestsQuery.isLoading}
        error={contestsQuery.error}
        empty={contestsQuery.data?.data.length === 0}
      >
        {contestsQuery.data?.data.map((c) => (
          <MobileCard
            key={c.id}
            title={c.title}
            subtitle={`${c.batchName} • ${(c.easyCount ?? 0) > 0 ? `${c.easyCount}E+${c.mediumCount}M+${c.hardCount}H+${c.mcqCount ?? 0}Q` : `${c.mediumCount}M + ${c.hardCount}H`}`}
          >
            <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
              <MobileBadge value={c.status} />
              <MobileBadge value={c.validationStatus ?? 'VALID'} />
            </View>
            <Text style={{ fontSize: 12, color: '#64748b' }}>
              {new Date(c.startTime).toLocaleDateString()} – {new Date(c.endTime).toLocaleDateString()}
            </Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {c.status === 'PENDING_APPROVAL' && (
                <>
                  <PrimaryButton
                    label="Approve"
                    onPress={() =>
                      reviewContest.mutate({ id: c.id, decision: 'APPROVED', version: c.version })
                    }
                  />
                  <PrimaryButton
                    label="Reject"
                    variant="danger"
                    onPress={() =>
                      reviewContest.mutate({ id: c.id, decision: 'REJECTED', version: c.version })
                    }
                  />
                </>
              )}
              {c.status === 'APPROVED' && (
                <PrimaryButton
                  label="Publish"
                  onPress={() => publishContest.mutate({ id: c.id, version: c.version })}
                />
              )}
              <PrimaryButton
                label="Analyze Results"
                variant="secondary"
                onPress={() => {
                  setAnalysisContestId(c.id);
                  setBatchIdStr(String(c.batchId));
                }}
              />
            </View>
          </MobileCard>
        ))}
        <MobilePagination pagination={contestsQuery.data?.pagination} onPageChange={setPage} />
      </MobileStateView>

      {analysisContestId !== null && analysisQuery.data?.data && (
        <MobileCard
          title={`Result Analysis: ${analysisQuery.data.data.contest.title}`}
          subtitle={`Avg Total: ${analysisQuery.data.data.summary.avgTotalScore} • Needs Support: ${analysisQuery.data.data.summary.needsSupportCount}`}
        >
          {analysisQuery.data.data.departmentStats.map((d) => (
            <Text key={d.departmentId} style={{ fontSize: 12 }}>
              {d.departmentCode}: {d.participants} students • Avg {d.avgTotalScore}
            </Text>
          ))}
          {analysisQuery.data.data.students.slice(0, 10).map((s) => (
            <Text key={s.studentId} style={{ fontSize: 12, color: s.needsSupport ? '#b91c1c' : '#334155' }}>
              #{s.studentId} {s.fullName} ({s.departmentCode}): {s.totalScore} pts
            </Text>
          ))}
        </MobileCard>
      )}

      <MobileCard title="Send Admin Feedback (Notification)">
        <View style={{ flexDirection: 'row', gap: 6, flexWrap: 'wrap' }}>
          {(['BATCH', 'DEPARTMENT', 'INDIVIDUAL'] as const).map((sc) => (
            <PrimaryButton
              key={sc}
              label={sc}
              variant={targetScope === sc ? 'primary' : 'secondary'}
              onPress={() => setTargetScope(sc)}
            />
          ))}
        </View>
        {targetScope === 'BATCH' && (
          <TextInput
            style={styles.input}
            placeholder="Batch ID (e.g. 1)"
            value={batchIdStr}
            onChangeText={setBatchIdStr}
            keyboardType="number-pad"
          />
        )}
        {targetScope === 'DEPARTMENT' && (
          <TextInput
            style={styles.input}
            placeholder="Department ID"
            value={deptIdStr}
            onChangeText={setDeptIdStr}
            keyboardType="number-pad"
          />
        )}
        {targetScope === 'INDIVIDUAL' && (
          <TextInput
            style={styles.input}
            placeholder="Student ID"
            value={studentIdStr}
            onChangeText={setStudentIdStr}
            keyboardType="number-pad"
          />
        )}
        <TextInput
          style={styles.input}
          placeholder="Feedback Title"
          value={fbTitle}
          onChangeText={setFbTitle}
        />
        <TextInput
          style={styles.input}
          placeholder="Feedback Message"
          value={fbMessage}
          onChangeText={setFbMessage}
          multiline
        />
        {fbNotice && <Text style={{ color: '#047857', fontSize: 12 }}>{fbNotice}</Text>}
        <PrimaryButton
          label={sendFeedbackMutation.isPending ? 'Sending...' : 'Send Feedback Notification'}
          onPress={() => sendFeedbackMutation.mutate()}
          disabled={sendFeedbackMutation.isPending || !fbTitle.trim() || !fbMessage.trim()}
        />
      </MobileCard>

      <MobileCard title="Ranked Weekly Contest Leaderboard">
        {(leaderboardQuery.data?.data.entries ?? []).length === 0 ? (
          <Text style={{ fontSize: 12, color: '#64748b' }}>No contest scores recorded yet.</Text>
        ) : (
          (leaderboardQuery.data?.data.entries ?? []).slice(0, 25).map((e) => (
            <View
              key={`${e.contestId}-${e.studentId}`}
              style={{ borderTopWidth: 1, borderTopColor: '#e2e8f0', paddingTop: 6, gap: 2 }}
            >
              <Text style={{ fontWeight: '700', fontSize: 12 }}>
                #{e.rank} {e.fullName} ({e.rollNumber}) • {e.departmentCode}
              </Text>
              <Text style={{ fontSize: 12, color: '#334155' }}>
                {e.contestTitle} • Total: {e.totalScore} (Code: {e.codingScore}, MCQ: {e.mcqScore})
                {e.scoreDeltaFromPreviousWeek !== null
                  ? ` • Prev Δ: ${e.scoreDeltaFromPreviousWeek >= 0 ? '+' : ''}${e.scoreDeltaFromPreviousWeek}`
                  : ''}
              </Text>
            </View>
          ))
        )}
      </MobileCard>
    </ScreenScroll>
  );
}

const styles = StyleSheet.create({
  input: {
    borderWidth: 1,
    borderColor: '#cbd5e1',
    borderRadius: 8,
    paddingHorizontal: 12,
    paddingVertical: 10,
    backgroundColor: '#fff',
  },
});
