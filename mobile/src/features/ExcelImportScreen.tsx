import React, { useState } from 'react';
import * as DocumentPicker from 'expo-document-picker';
import { Platform, Text, View } from 'react-native';
import { useQuery } from '@tanstack/react-query';
import type {
  ExcelCommitResponse,
  ExcelPreviewResponse,
  ExcelStageResponse,
  MasterTimetableCommitResponse,
  MasterTimetablePreviewResponse,
  StudyPlanCommitResponse,
  StudyPlanPreviewResponse,
} from '@nec-elite/shared-types';
import { MobileBadge, MobileCard, PrimaryButton, ScreenScroll } from '../components/MobileUi';
import { mobileApiClient } from '../services/api';

async function buildExcelFormData(asset: DocumentPicker.DocumentPickerAsset): Promise<FormData> {
  const fd = new FormData();
  if (Platform.OS === 'web' && asset.file) {
    fd.append('file', asset.file, asset.name);
  } else {
    fd.append('file', {
      uri: asset.uri,
      name: asset.name,
      type: asset.mimeType ?? 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
    } as unknown as Blob);
  }
  return fd;
}

export function ExcelImportScreen({ rolePrefix }: { rolePrefix: 'admin' | 'coordinator' }) {
  const [mode, setMode] = useState<'students' | 'masterTimetable' | 'studyPlan'>('masterTimetable');
  const [staged, setStaged] = useState<ExcelStageResponse | null>(null);
  const [preview, setPreview] = useState<ExcelPreviewResponse | null>(null);
  const [committed, setCommitted] = useState<ExcelCommitResponse | null>(null);

  const [planPreview, setPlanPreview] = useState<StudyPlanPreviewResponse | null>(null);
  const [planCommitted, setPlanCommitted] = useState<StudyPlanCommitResponse | null>(null);

  const [masterAnalysis, setMasterAnalysis] = useState<MasterTimetablePreviewResponse | null>(null);
  const [masterCommitted, setMasterCommitted] = useState<MasterTimetableCommitResponse | null>(null);

  const [selectedBatchId, setSelectedBatchId] = useState<number | null>(null);
  const [selectedDeptId, setSelectedDeptId] = useState<number | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const batchesQuery = useQuery({
    queryKey: ['mobile-batches', rolePrefix],
    queryFn: () => mobileApiClient.listBatches(rolePrefix, { page: 1, limit: 50 }),
  });

  const resetAll = () => {
    setError(null);
    setStaged(null);
    setPreview(null);
    setCommitted(null);
    setPlanPreview(null);
    setPlanCommitted(null);
    setMasterAnalysis(null);
    setMasterCommitted(null);
  };

  const handlePickExcel = async () => {
    resetAll();
    const result = await DocumentPicker.getDocumentAsync({
      type: [
        'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'application/vnd.ms-excel',
        'text/csv',
      ],
      copyToCacheDirectory: true,
    });
    if (result.canceled || !result.assets[0]) return;

    setBusy(true);
    try {
      const fd = await buildExcelFormData(result.assets[0]);
      if (mode === 'masterTimetable') {
        const chosenBatchId = selectedBatchId ?? batchesQuery.data?.data[0]?.id;
        if (chosenBatchId) {
          fd.append('batchId', String(chosenBatchId));
        }
        const res = await mobileApiClient.uploadAndGenerateMasterTimetable(fd);
        setMasterAnalysis(res.data.preview);
        setMasterCommitted(res.data);
      } else {
        const res =
          mode === 'students'
            ? await mobileApiClient.stageStudentExcel(fd)
            : await mobileApiClient.stageStudyPlanExcel(fd);
        setStaged(res.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Excel upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!staged) return;
    const headers = staged.headers;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'students') {
        const batch =
          batchesQuery.data?.data.find((b) => b.id === selectedBatchId) ??
          batchesQuery.data?.data[0];
        if (!batch) {
          setError('Select a target batch');
          setBusy(false);
          return;
        }
        const res = await mobileApiClient.previewStudentExcel(staged.importBatchId, {
          sheetName: staged.selectedSheet,
          departmentId: selectedDeptId ?? null,
          batchId: batch.id,
          columnMapping: {
            rollNumber: headers.find((h) => /roll|reg/i.test(h)),
            email: headers.find((h) => /mail/i.test(h)) ?? headers[0] ?? 'email',
            fullName: headers.find((h) => /name|student/i.test(h)),
            departmentCode: headers.find((h) => /dept|department|branch/i.test(h)),
            batchLabel: headers.find((h) => /batch|year/i.test(h)),
          },
        });
        setPreview(res.data);
      } else {
        const res = await mobileApiClient.previewStudyPlanExcel(staged.importBatchId, {
          sheetName: staged.selectedSheet,
          columnMapping: {
            rollNumber: headers.find((h) => /roll/i.test(h)),
            email: headers.find((h) => /mail/i.test(h)),
            batchName: headers.find((h) => /batch/i.test(h)),
            departmentCode: headers.find((h) => /dept|department/i.test(h)),
            academicDay: headers.find((h) => /day/i.test(h)) ?? headers[0] ?? 'day',
            scheduledDate: headers.find((h) => /date/i.test(h)),
            subjectName: headers.find((h) => /subject|course/i.test(h)) ?? headers[1] ?? 'subject',
            topicName: headers.find((h) => /topic/i.test(h)) ?? headers[2] ?? 'topic',
            taskTitle: headers.find((h) => /task|title/i.test(h)),
            durationMinutes: headers.find((h) => /duration|min/i.test(h)),
          },
        });
        setPlanPreview(res.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!staged) return;
    setBusy(true);
    setError(null);
    try {
      if (mode === 'students') {
        const res = await mobileApiClient.commitStudentExcel(staged.importBatchId);
        setCommitted(res.data);
      } else {
        const res = await mobileApiClient.commitStudyPlanExcel(staged.importBatchId);
        setPlanCommitted(res.data);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Commit failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <ScreenScroll>
      <MobileCard title="Excel Import Mode">
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          <PrimaryButton
            label="Master Timetable"
            variant={mode === 'masterTimetable' ? 'primary' : 'secondary'}
            onPress={() => {
              setMode('masterTimetable');
              resetAll();
            }}
          />
          <PrimaryButton
            label="Students"
            variant={mode === 'students' ? 'primary' : 'secondary'}
            onPress={() => {
              setMode('students');
              resetAll();
            }}
          />
          {rolePrefix !== 'admin' && (
            <PrimaryButton
              label="Custom Plan"
              variant={mode === 'studyPlan' ? 'primary' : 'secondary'}
              onPress={() => {
                setMode('studyPlan');
                resetAll();
              }}
            />
          )}
        </View>
      </MobileCard>

      <MobileCard
        title={
          mode === 'masterTimetable'
            ? 'Master Timetable Workbook'
            : mode === 'students'
              ? 'Student Roster & Credentials Import'
              : 'Timetable & Study Plan Excel'
        }
        subtitle={
          mode === 'masterTimetable'
            ? 'Analyzes Common + track courses per Batch and allocates dept-wise tasks.'
            : mode === 'students'
              ? 'Default password nec@123 & username format SUBHASREE G B - CSE 2025.'
              : 'Analyzes timetable rows and allocates day-wise tasks to each student.'
        }
      >
        {mode === 'masterTimetable' && (batchesQuery.data?.data.length ?? 0) > 0 && (
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6, marginBottom: 6 }}>
            {batchesQuery.data?.data.map((b) => (
              <PrimaryButton
                key={b.id}
                label={`Batch ${b.name}`}
                variant={
                  (selectedBatchId ?? batchesQuery.data?.data[0]?.id) === b.id
                    ? 'primary'
                    : 'secondary'
                }
                onPress={() => setSelectedBatchId(b.id)}
              />
            ))}
          </View>
        )}
        <PrimaryButton
          label={busy ? 'Processing...' : 'Pick Excel / CSV File'}
          onPress={() => void handlePickExcel()}
          disabled={busy}
        />
        {error && <Text style={{ color: '#b91c1c' }}>{error}</Text>}
      </MobileCard>

      {masterAnalysis && (
        <MobileCard
          title={masterAnalysis.workbookTitle ?? masterAnalysis.fileName}
          subtitle={`${masterAnalysis.coursesCount} courses • ${masterAnalysis.dayEntriesCount} day entries • ${masterAnalysis.totalTasksToAllocate} tasks`}
        >
          {masterAnalysis.validationErrors.map((errMsg, i) => (
            <Text key={i} style={{ color: '#b91c1c', fontSize: 12 }}>
              • {errMsg}
            </Text>
          ))}
          {masterAnalysis.departmentBreakdown.map((d) => (
            <Text key={d.departmentCode} style={{ fontSize: 13 }}>
              {d.departmentCode}: {d.eligibleStudentsCount} students × {d.dayEntriesCount} days ={' '}
              {d.tasksToAllocateCount} tasks
            </Text>
          ))}
          {!masterCommitted && masterAnalysis.validationErrors.length === 0 && (
            <PrimaryButton
              label="Allocate Dept-Wise Tasks (ACID)"
              disabled={busy}
              onPress={() => {
                setBusy(true);
                setError(null);
                void mobileApiClient
                  .commitMasterTimetable(masterAnalysis.importId)
                  .then((res) => setMasterCommitted(res.data))
                  .catch((err) => setError(err instanceof Error ? err.message : 'Commit failed'))
                  .finally(() => setBusy(false));
              }}
            />
          )}
        </MobileCard>
      )}

      {masterCommitted && (
        <MobileCard title="Automated Batch Schedule Generated">
          <Text>
            Allocated {masterCommitted.allocatedTasksCount} tasks across{' '}
            {masterCommitted.matchedStudentsCount} students •{' '}
            {masterCommitted.resourcesExtracted ?? 0} verified links •{' '}
            {masterCommitted.collegeItemsCreated ?? 0} college slots •{' '}
            {masterCommitted.homeStudyPlansCreated ?? 0} home plans •{' '}
            {masterCommitted.assessmentsScheduled ?? 0} assessments •{' '}
            {masterCommitted.weeklyContestsGenerated ?? 0} Sunday contests • Status:{' '}
            {masterCommitted.scheduleApprovalStatus ?? 'PENDING_APPROVAL'}
            {(masterCommitted.studentsImportedPending ?? 0) > 0
              ? ` • ${masterCommitted.studentsImportedPending} pending students imported`
              : ''}.
          </Text>
        </MobileCard>
      )}

      {staged && (
        <MobileCard title={`Staged: ${staged.fileName}`} subtitle={`${staged.totalRows} rows detected`}>
          {mode === 'students' && (
            <>
              <Text style={{ fontWeight: '600' }}>Target Batch:</Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                {batchesQuery.data?.data.map((b) => (
                  <PrimaryButton
                    key={b.id}
                    label={`${b.name} (${b.departmentCode})`}
                    variant={
                      (selectedBatchId ?? batchesQuery.data?.data[0]?.id) === b.id
                        ? 'primary'
                        : 'secondary'
                    }
                    onPress={() => {
                      setSelectedBatchId(b.id);
                      setSelectedDeptId(null);
                    }}
                  />
                ))}
              </View>
              <Text style={{ fontWeight: '600', marginTop: 6 }}>
                Department Fallback (optional if Excel has Dept column):
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 6 }}>
                <PrimaryButton
                  label="Auto from Excel"
                  variant={selectedDeptId === null ? 'primary' : 'secondary'}
                  onPress={() => setSelectedDeptId(null)}
                />
                {(
                  (
                    batchesQuery.data?.data.find(
                      (b) => b.id === (selectedBatchId ?? batchesQuery.data?.data[0]?.id),
                    )?.departments ?? []
                  )
                ).map((d) => (
                  <PrimaryButton
                    key={d.id}
                    label={d.code}
                    variant={selectedDeptId === d.id ? 'primary' : 'secondary'}
                    onPress={() => setSelectedDeptId(d.id)}
                  />
                ))}
              </View>
            </>
          )}
          <PrimaryButton
            label={mode === 'students' ? 'Validate & Preview' : 'Analyze Timetable'}
            onPress={() => void handlePreview()}
            disabled={busy}
          />
        </MobileCard>
      )}

      {preview && (
        <MobileCard title="Student Import Preview">
          <Text>
            Valid: {preview.summary.validCount} • Duplicate: {preview.summary.duplicateInFileCount} • Exists:{' '}
            {preview.summary.alreadyExistsCount} • Invalid: {preview.summary.invalidCount}
          </Text>
          {preview.rows.slice(0, 10).map((r) => (
            <View
              key={r.id}
              style={{
                paddingVertical: 6,
                borderTopWidth: 1,
                borderTopColor: '#e2e8f0',
                flexDirection: 'row',
                justifyContent: 'space-between',
                alignItems: 'center',
              }}
            >
              <View style={{ flex: 1 }}>
                <Text style={{ fontWeight: '600' }}>
                  {r.displayUsername ?? r.fullName}
                </Text>
                <Text style={{ fontSize: 12, color: '#64748b' }}>
                  {r.rollNumber} • {r.departmentCode ?? '—'} • {r.email}
                </Text>
              </View>
              <MobileBadge value={r.rowStatus} />
            </View>
          ))}
          {!committed && preview.summary.validCount > 0 && (
            <PrimaryButton
              label={`Commit ${preview.summary.validCount} Students`}
              onPress={() => void handleCommit()}
              disabled={busy}
            />
          )}
        </MobileCard>
      )}

      {committed && (
        <MobileCard title="Imported & Credentials Generated">
          <Text>
            Imported {committed.importedCount} students ({committed.skippedCount} skipped).
          </Text>
          {committed.issuedCredentials?.slice(0, 8).map((c) => (
            <Text key={c.studentId} style={{ fontSize: 12 }}>
              {c.rollNumber}: {c.email} — {c.passwordPolicyNotice ?? 'Default credential set securely'}
            </Text>
          ))}
        </MobileCard>
      )}

      {planPreview && (
        <MobileCard title="Study Plan Analysis Summary">
          <Text>
            Matched Students: {planPreview.summary.uniqueStudentsMatched} • Tasks:{' '}
            {planPreview.summary.totalTasksToAllocate} • Unmatched: {planPreview.summary.unmatchedRows}
          </Text>
          {planPreview.rows.slice(0, 10).map((r) => (
            <View
              key={r.id}
              style={{
                paddingVertical: 6,
                borderTopWidth: 1,
                borderTopColor: '#e2e8f0',
                gap: 4,
              }}
            >
              <Text style={{ fontWeight: '600' }}>
                Day {r.academicDayNumber} • {r.subjectName}: {r.topicName}
              </Text>
              <Text style={{ fontSize: 12, color: '#64748b' }}>
                Target: {r.targetIdentifier} ({r.matchedStudentCount} students)
              </Text>
              <MobileBadge value={r.matchScope} />
            </View>
          ))}
          {!planCommitted && planPreview.summary.totalTasksToAllocate > 0 && (
            <PrimaryButton
              label={`Allocate ${planPreview.summary.totalTasksToAllocate} Study Tasks`}
              onPress={() => void handleCommit()}
              disabled={busy}
            />
          )}
        </MobileCard>
      )}

      {planCommitted && (
        <MobileCard title="Study Plan Allocated">
          <Text>
            Allocated {planCommitted.allocatedTasksCount} tasks to{' '}
            {planCommitted.matchedStudentsCount} students.
          </Text>
        </MobileCard>
      )}
    </ScreenScroll>
  );
}
