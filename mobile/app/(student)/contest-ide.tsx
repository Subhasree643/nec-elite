import React, { useEffect, useState } from 'react';
import { Text, View } from 'react-native';
import { useLocalSearchParams } from 'expo-router';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  LANGUAGE_STARTER_CODE,
  PROGRAMMING_LANGUAGES,
  type ProgrammingLanguage,
} from '@nec-elite/constants';
import type { SubmissionDto } from '@nec-elite/shared-types';
import { MobileCodeEditor } from '../../src/components/MobileCodeEditor';
import {
  MobileBadge,
  MobileCard,
  MobileStateView,
  PrimaryButton,
  ScreenScroll,
} from '../../src/components/MobileUi';
import { mobileApiClient } from '../../src/services/api';

export default function StudentContestIdeScreen() {
  const { contestId } = useLocalSearchParams<{ contestId: string }>();
  const id = Number(contestId);
  const qc = useQueryClient();

  const [selectedIdx, setSelectedIdx] = useState(0);
  const [language, setLanguage] = useState<ProgrammingLanguage>(PROGRAMMING_LANGUAGES.PYTHON);
  const [code, setCode] = useState(LANGUAGE_STARTER_CODE.PYTHON);
  const [result, setResult] = useState<SubmissionDto | null>(null);

  const detailQuery = useQuery({
    queryKey: ['mobile-contest-detail', id],
    enabled: Number.isInteger(id) && id > 0,
    queryFn: () => mobileApiClient.getStudentContestDetail(id),
  });

  const leaderboardQuery = useQuery({
    queryKey: ['mobile-contest-leaderboard', id],
    enabled: Number.isInteger(id) && id > 0,
    queryFn: () => mobileApiClient.getLeaderboard(id, { page: 1, limit: 20 }),
  });

  const activeQuestion = detailQuery.data?.data.questions[selectedIdx];

  useEffect(() => {
    setCode(LANGUAGE_STARTER_CODE[language]);
  }, [language, activeQuestion?.id]);

  const submitMutation = useMutation({
    mutationFn: () =>
      mobileApiClient.submitCode({
        contestId: id,
        questionId: activeQuestion!.id,
        language,
        sourceCode: code,
      }),
    onSuccess: (res) => {
      setResult(res.data);
      void qc.invalidateQueries({ queryKey: ['mobile-contest-leaderboard', id] });
      void qc.invalidateQueries({ queryKey: ['mobile-student-submissions'] });
    },
  });

  return (
    <ScreenScroll>
      <MobileStateView loading={detailQuery.isLoading} error={detailQuery.error}>
        {detailQuery.data && (
          <>
            <MobileCard title={detailQuery.data.data.title}>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {detailQuery.data.data.questions.map((q, idx) => (
                  <PrimaryButton
                    key={q.id}
                    label={`Q${q.slotOrder} (${q.difficulty[0]})`}
                    variant={idx === selectedIdx ? 'primary' : 'secondary'}
                    onPress={() => {
                      setSelectedIdx(idx);
                      setResult(null);
                    }}
                  />
                ))}
              </View>
            </MobileCard>

            {activeQuestion && (
              <MobileCard title={activeQuestion.title} subtitle={activeQuestion.constraintsText}>
                <Text>{activeQuestion.description}</Text>
                {activeQuestion.sampleTestCases.map((tc, i) => (
                  <View
                    key={tc.id}
                    style={{ backgroundColor: '#f1f5f9', padding: 8, borderRadius: 8 }}
                  >
                    <Text style={{ fontWeight: '600', fontSize: 12 }}>Sample {i + 1} Input:</Text>
                    <Text style={{ fontSize: 12 }}>{tc.inputData}</Text>
                    <Text style={{ fontWeight: '600', fontSize: 12 }}>Expected:</Text>
                    <Text style={{ fontSize: 12 }}>{tc.expectedOutput}</Text>
                  </View>
                ))}
              </MobileCard>
            )}

            <MobileCard title="Mobile Code Editor">
              <MobileCodeEditor
                language={language}
                onChangeLanguage={setLanguage}
                value={code}
                onChangeValue={setCode}
              />
              <PrimaryButton
                label={submitMutation.isPending ? 'Evaluating...' : 'Submit Solution'}
                disabled={submitMutation.isPending || !activeQuestion}
                onPress={() => submitMutation.mutate()}
              />
              {submitMutation.error && (
                <Text style={{ color: '#b91c1c' }}>
                  {submitMutation.error instanceof Error
                    ? submitMutation.error.message
                    : 'Submission failed'}
                </Text>
              )}
              {result && (
                <View style={{ gap: 4, paddingTop: 6 }}>
                  <MobileBadge value={result.verdict} />
                  <Text>
                    Score: {result.score} • Passed {result.passedTestCases}/{result.totalTestCases}
                  </Text>
                </View>
              )}
            </MobileCard>

            <MobileCard title="Leaderboard">
              {leaderboardQuery.data?.data.map((row) => (
                <Text key={row.studentId}>
                  #{row.rank} {row.fullName} ({row.rollNumber}) — {row.totalScore} pts
                </Text>
              ))}
            </MobileCard>
          </>
        )}
      </MobileStateView>
    </ScreenScroll>
  );
}
