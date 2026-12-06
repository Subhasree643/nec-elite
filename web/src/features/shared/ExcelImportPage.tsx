import React, { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import type {
  ExcelCommitResponse,
  ExcelPreviewResponse,
  ExcelStageResponse,
  IssuedStudentCredentialDto,
  MasterTimetableCommitResponse,
  MasterTimetablePreviewResponse,
  StudyPlanCommitResponse,
  StudyPlanPreviewResponse,
} from '@nec-elite/shared-types';
import { Card, StatusBadge } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

function downloadRosterSummaryCsv(creds: IssuedStudentCredentialDto[]) {
  const header = 'Student ID,Full Name,Login Email,Credential Status\n';
  const rows = creds
    .map(
      (c) =>
        `"${c.rollNumber.replace(/"/g, '""')}","${c.fullName.replace(/"/g, '""')}","${c.email}","${(c.passwordPolicyNotice ?? 'Default credential set securely').replace(/"/g, '""')}"`,
    )
    .join('\n');
  const blob = new Blob([header + rows], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `nec-elite-student-roster-${Date.now()}.csv`;
  a.click();
  URL.revokeObjectURL(url);
}

export function ExcelImportPage({ rolePrefix }: { rolePrefix: 'admin' | 'coordinator' }) {
  const [mode, setMode] = useState<'students' | 'masterTimetable' | 'studyPlan'>('masterTimetable');

  return (
    <div className="form-grid">
      <Card title="Excel Import Center">
        <div className="filter-group">
          <button
            type="button"
            className={mode === 'masterTimetable' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setMode('masterTimetable')}
          >
            Master Timetable &amp; Automated Schedule Generator
          </button>
          <button
            type="button"
            className={mode === 'students' ? 'btn-primary' : 'btn-secondary'}
            onClick={() => setMode('students')}
          >
            Student Roster Import
          </button>
          {rolePrefix !== 'admin' && (
            <button
              type="button"
              className={mode === 'studyPlan' ? 'btn-primary' : 'btn-secondary'}
              onClick={() => setMode('studyPlan')}
            >
              Custom Study Schedule Sheet
            </button>
          )}
        </div>
      </Card>

      {mode === 'masterTimetable' ? (
        <MasterTimetableExcelSection rolePrefix={rolePrefix} />
      ) : mode === 'students' ? (
        <StudentRosterImportSection rolePrefix={rolePrefix} />
      ) : (
        <StudyPlanExcelSection />
      )}
    </div>
  );
}

function MasterTimetableExcelSection({ rolePrefix }: { rolePrefix: 'admin' | 'coordinator' }) {
  const navigate = useNavigate();
  const [targetBatchId, setTargetBatchId] = useState<number | ''>('');
  const [analysis, setAnalysis] = useState<MasterTimetablePreviewResponse | null>(null);
  const [committed, setCommitted] = useState<MasterTimetableCommitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const batchesQuery = useQuery({
    queryKey: ['batches', rolePrefix],
    queryFn: () => apiClient.listBatches(rolePrefix, { page: 1, limit: 100 }),
  });

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const chosenBatchId = targetBatchId || batchesQuery.data?.data[0]?.id;
    if (!chosenBatchId) {
      setError('Create or select a target batch first');
      return;
    }
    setError(null);
    setAnalysis(null);
    setCommitted(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      fd.append('batchId', String(chosenBatchId));
      const res = await apiClient.uploadAndGenerateMasterTimetable(fd);
      setAnalysis(res.data.preview);
      setCommitted(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Automated workbook generation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-grid">
      <Card title="1. Upload Batch Timetable & Student Workbook (.xlsx / .csv)">
        <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
          Uploading automatically parses every worksheet (Courses, Day-wise Syllabus, Aptitude, and Student List), maps academic days excluding Sundays, generates the full Day 1..N schedule, 5–6h Home Study plans, Course/Saturday/Monthly assessments, and all Sunday Weekly Contests in <strong>PENDING APPROVAL</strong> state.
        </p>
        <div className="filter-group" style={{ marginBottom: 12 }}>
          <div className="form-field" style={{ minWidth: 240 }}>
            <label>Target Batch (e.g. 2025, 2026)</label>
            <select
              value={targetBatchId || batchesQuery.data?.data[0]?.id || ''}
              onChange={(e) => setTargetBatchId(e.target.value ? Number(e.target.value) : '')}
            >
              {batchesQuery.data?.data.map((b) => (
                <option key={b.id} value={b.id}>
                  Batch {b.name} ({b.departmentCode})
                </option>
              ))}
            </select>
          </div>
        </div>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={handleUpload} disabled={busy} />
        {busy && <p style={{ color: 'var(--primary)' }}>Analyzing workbook sheets, calculating academic calendar (excluding Sundays), generating Day 1..N schedules, assessments &amp; Sunday contests...</p>}
        {error && <p className="error-text">{error}</p>}
      </Card>

      {committed && (
        <Card
          title="Automated Batch Schedule & Contests Generated (Pending Review)"
          actions={
            <button
              type="button"
              className="btn-primary btn-sm"
              onClick={() => navigate(`/${rolePrefix}/timetable`)}
            >
              Open Schedule Management &amp; Approve
            </button>
          }
        >
          <p style={{ marginTop: 0 }}>
            Upserted <strong>{committed.coursesUpserted}</strong> courses and{' '}
            <strong>{committed.dayEntriesUpserted}</strong> syllabus day entries. Schedule is ready in{' '}
            <StatusBadge value={committed.scheduleApprovalStatus ?? 'PENDING_APPROVAL'} /> state for Admin &amp; Coordinator review.
            {(committed.studentsImportedPending ?? 0) > 0 && (
              <>
                {' '}Imported <strong>{committed.studentsImportedPending}</strong> student accounts as{' '}
                <strong>PENDING_APPROVAL</strong>.
              </>
            )}
          </p>
          <div className="grid-kpi" style={{ marginBottom: 0 }}>
            <div>
              <div className="kpi-label">Verified Resources</div>
              <div className="kpi-value">{committed.resourcesExtracted ?? 0}</div>
            </div>
            <div>
              <div className="kpi-label">In-College Slots</div>
              <div className="kpi-value">{committed.collegeItemsCreated ?? 0}</div>
            </div>
            <div>
              <div className="kpi-label">Home Study Plans</div>
              <div className="kpi-value">{committed.homeStudyPlansCreated ?? 0}</div>
            </div>
            <div>
              <div className="kpi-label">Assessments</div>
              <div className="kpi-value">{committed.assessmentsScheduled ?? 0}</div>
            </div>
            <div>
              <div className="kpi-label">Sunday Contests</div>
              <div className="kpi-value">{committed.weeklyContestsGenerated ?? 0}</div>
            </div>
            <div>
              <div className="kpi-label">Flagged Validations</div>
              <div className="kpi-value">
                {(committed.flaggedAssessmentsCount ?? 0) + (committed.flaggedContestsCount ?? 0)}
              </div>
            </div>
          </div>
        </Card>
      )}

      {analysis && (
        <>
          <Card
            title={`2. Workbook Analysis: ${analysis.workbookTitle ?? analysis.fileName}`}
            actions={<StatusBadge value={analysis.status} />}
          >
            <div className="grid-kpi">
              <div>
                <div className="kpi-label">Courses Parsed</div>
                <div className="kpi-value">{analysis.coursesCount}</div>
              </div>
              <div>
                <div className="kpi-label">Day Syllabus Rows</div>
                <div className="kpi-value">{analysis.dayEntriesCount}</div>
              </div>
              <div>
                <div className="kpi-label">Eligible Students</div>
                <div className="kpi-value">{analysis.matchedStudentsCount}</div>
              </div>
              <div>
                <div className="kpi-label">Tasks to Allocate</div>
                <div className="kpi-value">{analysis.totalTasksToAllocate}</div>
              </div>
            </div>

            {analysis.validationErrors.length > 0 && (
              <div
                className="card"
                style={{ borderColor: '#fecaca', background: '#fef2f2', marginBottom: 14 }}
              >
                <strong className="error-text">Validation Issues (Commit Blocked):</strong>
                <ul style={{ margin: '6px 0 0', paddingLeft: 20 }}>
                  {analysis.validationErrors.map((errMsg, idx) => (
                    <li key={idx} className="error-text">
                      {errMsg}
                    </li>
                  ))}
                </ul>
              </div>
            )}

            <h3 style={{ marginTop: 0 }}>Department-Wise Allocation Breakdown</h3>
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Department</th>
                    <th>DB Match</th>
                    <th>Eligible Students</th>
                    <th>Applicable Courses</th>
                    <th>Day-Wise Entries</th>
                    <th>Total Tasks</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.departmentBreakdown.map((d) => (
                    <tr key={d.departmentCode}>
                      <td>
                        <strong>{d.departmentCode}</strong>
                      </td>
                      <td>{d.departmentName ?? <span className="error-text">Not Found</span>}</td>
                      <td>{d.eligibleStudentsCount}</td>
                      <td>{d.coursesCount}</td>
                      <td>{d.dayEntriesCount}</td>
                      <td>{d.tasksToAllocateCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>

          <Card title="3. Extracted Courses & Alias Mapping">
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Scope</th>
                    <th>Course</th>
                    <th>Code Aliases</th>
                    <th>Days</th>
                    <th>Duration</th>
                    <th>Allocated Days</th>
                  </tr>
                </thead>
                <tbody>
                  {analysis.courses.map((c, idx) => (
                    <tr key={idx}>
                      <td>
                        <StatusBadge value={c.departmentScope} />
                      </td>
                      <td>{c.courseName}</td>
                      <td>
                        <code>{c.codes.join(' / ') || '—'}</code>
                      </td>
                      <td>{c.daysLabel}</td>
                      <td>{c.durationLabel}</td>
                      <td>{c.dayTopicsCount}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </>
      )}
    </div>
  );
}

function StudentRosterImportSection({ rolePrefix }: { rolePrefix: 'admin' | 'coordinator' }) {
  const [staged, setStaged] = useState<ExcelStageResponse | null>(null);
  const [sheetName, setSheetName] = useState('');
  const [batchId, setBatchId] = useState<number | ''>('');
  const [departmentId, setDepartmentId] = useState<number | ''>('');
  const [mapping, setMapping] = useState({
    rollNumber: '',
    email: '',
    fullName: '',
    departmentCode: '',
    batchLabel: '',
    phone: '',
  });
  const [preview, setPreview] = useState<ExcelPreviewResponse | null>(null);
  const [committed, setCommitted] = useState<ExcelCommitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const batchesQuery = useQuery({
    queryKey: ['batches', rolePrefix],
    queryFn: () => apiClient.listBatches(rolePrefix, { page: 1, limit: 100 }),
  });

  const selectedBatch = batchesQuery.data?.data.find((b) => b.id === Number(batchId));

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setPreview(null);
    setCommitted(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiClient.stageStudentExcel(fd);
      setStaged(res.data);
      setSheetName(res.data.selectedSheet);
      const lowerHeaders = res.data.headers;
      setMapping({
        rollNumber: lowerHeaders.find((h) => /roll|reg/i.test(h)) ?? '',
        email: lowerHeaders.find((h) => /mail/i.test(h)) ?? lowerHeaders[0] ?? '',
        fullName: lowerHeaders.find((h) => /name|student/i.test(h)) ?? '',
        departmentCode: lowerHeaders.find((h) => /dept|department|branch/i.test(h)) ?? '',
        batchLabel: lowerHeaders.find((h) => /batch|year/i.test(h)) ?? '',
        phone: lowerHeaders.find((h) => /phone|mobile/i.test(h)) ?? '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!staged || !batchId || !selectedBatch) {
      setError('Select a target batch and map the email column');
      return;
    }
    if (!departmentId && !mapping.departmentCode && (selectedBatch.departments?.length ?? 0) > 1) {
      setError('Select a department OR map a Department column from Excel');
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.previewStudentExcel(staged.importBatchId, {
        sheetName,
        departmentId: departmentId ? Number(departmentId) : null,
        batchId: selectedBatch.id,
        columnMapping: {
          rollNumber: mapping.rollNumber || undefined,
          email: mapping.email,
          fullName: mapping.fullName || undefined,
          departmentCode: mapping.departmentCode || undefined,
          batchLabel: mapping.batchLabel || undefined,
          phone: mapping.phone || undefined,
        },
      });
      setPreview(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Preview validation failed');
    } finally {
      setBusy(false);
    }
  };

  const handleCommit = async () => {
    if (!staged) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.commitStudentExcel(staged.importBatchId);
      setCommitted(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Commit failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-grid">
      <Card title="1. Upload Student Excel / CSV">
        <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
          Generates login credentials (default password: <code>nec@123</code>) and formats usernames like{' '}
          <code>SUBHASREE G B - CSE 2025</code>. Roll number is auto-extracted from email (e.g.{' '}
          <code>24104003@nec.edu.in</code>) if no Roll No column is present.
        </p>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={handleFileUpload} disabled={busy} />
        {error && <p className="error-text">{error}</p>}
      </Card>

      {staged && (
        <Card title={`2. Map Columns (${staged.fileName} — ${staged.totalRows} rows)`}>
          <div className="grid-kpi">
            <div className="form-field">
              <label>Sheet</label>
              <select value={sheetName} onChange={(e) => setSheetName(e.target.value)}>
                {staged.sheets.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Target Batch *</label>
              <select
                value={batchId}
                onChange={(e) => {
                  setBatchId(e.target.value ? Number(e.target.value) : '');
                  setDepartmentId('');
                }}
              >
                <option value="">Select Batch...</option>
                {batchesQuery.data?.data.map((b) => (
                  <option key={b.id} value={b.id}>
                    Batch {b.name} ({b.departmentCode})
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Default Department (if not in Excel)</label>
              <select
                value={departmentId}
                onChange={(e) => setDepartmentId(e.target.value ? Number(e.target.value) : '')}
              >
                <option value="">Auto-detect from Excel Dept Column</option>
                {(selectedBatch?.departments ?? []).map((d) => (
                  <option key={d.id} value={d.id}>
                    {d.code} — {d.name}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Email Column *</label>
              <select
                value={mapping.email}
                onChange={(e) => setMapping({ ...mapping, email: e.target.value })}
              >
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Student Name Column</label>
              <select
                value={mapping.fullName}
                onChange={(e) => setMapping({ ...mapping, fullName: e.target.value })}
              >
                <option value="">(Derive from Email prefix)</option>
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Department Column</label>
              <select
                value={mapping.departmentCode}
                onChange={(e) => setMapping({ ...mapping, departmentCode: e.target.value })}
              >
                <option value="">(Use Default Department)</option>
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Roll / Reg No Column</label>
              <select
                value={mapping.rollNumber}
                onChange={(e) => setMapping({ ...mapping, rollNumber: e.target.value })}
              >
                <option value="">(Auto-derive from Email prefix)</option>
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Batch / Admitted Year Column</label>
              <select
                value={mapping.batchLabel}
                onChange={(e) => setMapping({ ...mapping, batchLabel: e.target.value })}
              >
                <option value="">(Use Target Batch name)</option>
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button type="button" className="btn-primary" onClick={handlePreview} disabled={busy}>
            Validate &amp; Preview Import
          </button>
        </Card>
      )}

      {preview && (
        <Card
          title="3. Validation Summary & Preview"
          actions={
            <button
              type="button"
              className="btn-primary"
              disabled={busy || preview.summary.validCount === 0 || Boolean(committed)}
              onClick={handleCommit}
            >
              Commit {preview.summary.validCount} Valid Students
            </button>
          }
        >
          <div className="grid-kpi">
            <div>
              <div className="kpi-label">Valid</div>
              <div className="kpi-value">{preview.summary.validCount}</div>
            </div>
            <div>
              <div className="kpi-label">Duplicates in File</div>
              <div className="kpi-value">{preview.summary.duplicateInFileCount}</div>
            </div>
            <div>
              <div className="kpi-label">Already in DB</div>
              <div className="kpi-value">{preview.summary.alreadyExistsCount}</div>
            </div>
            <div>
              <div className="kpi-label">Invalid</div>
              <div className="kpi-value">{preview.summary.invalidCount}</div>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Row #</th>
                  <th>Roll Number</th>
                  <th>Generated Username</th>
                  <th>Dept</th>
                  <th>Email</th>
                  <th>Status</th>
                  <th>Errors</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.id}>
                    <td>{r.rowNumber}</td>
                    <td>
                      <code>{r.rollNumber}</code>
                    </td>
                    <td>{r.displayUsername ?? r.fullName}</td>
                    <td>{r.departmentCode ?? '—'}</td>
                    <td>{r.email}</td>
                    <td>
                      <StatusBadge value={r.rowStatus} />
                    </td>
                    <td>{r.errors.join('; ') || '—'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {committed && (
        <Card
          title="Import Committed & Student Login Credentials Generated"
          actions={
            committed.issuedCredentials && committed.issuedCredentials.length > 0 ? (
              <button
                type="button"
                className="btn-primary"
                onClick={() => downloadRosterSummaryCsv(committed.issuedCredentials!)}
              >
                Download Roster Summary CSV
              </button>
            ) : undefined
          }
        >
          <p>
            Successfully imported <strong>{committed.importedCount}</strong> students (skipped{' '}
            {committed.skippedCount} duplicate/invalid records safely).
          </p>
          {committed.issuedCredentials && committed.issuedCredentials.length > 0 && (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Student ID</th>
                    <th>Student</th>
                    <th>Login Email</th>
                    <th>Credential Policy</th>
                  </tr>
                </thead>
                <tbody>
                  {committed.issuedCredentials.map((c) => (
                    <tr key={c.studentId}>
                      <td>
                        <code>{c.rollNumber}</code>
                      </td>
                      <td>{c.fullName}</td>
                      <td>{c.email}</td>
                      <td style={{ fontSize: 12, color: 'var(--text-muted)' }}>
                        {c.passwordPolicyNotice ?? 'Encrypted default credential set (must change on first login)'}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </Card>
      )}
    </div>
  );
}

function StudyPlanExcelSection() {
  const [staged, setStaged] = useState<ExcelStageResponse | null>(null);
  const [sheetName, setSheetName] = useState('');
  const [mapping, setMapping] = useState({
    rollNumber: '',
    email: '',
    batchName: '',
    departmentCode: '',
    academicDay: '',
    scheduledDate: '',
    subjectName: '',
    topicName: '',
    taskTitle: '',
    durationMinutes: '',
  });
  const [preview, setPreview] = useState<StudyPlanPreviewResponse | null>(null);
  const [committed, setCommitted] = useState<StudyPlanCommitResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const handleUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setError(null);
    setPreview(null);
    setCommitted(null);
    setBusy(true);
    try {
      const fd = new FormData();
      fd.append('file', file);
      const res = await apiClient.stageStudyPlanExcel(fd);
      setStaged(res.data);
      setSheetName(res.data.selectedSheet);
      const h = res.data.headers;
      setMapping({
        rollNumber: h.find((x) => /roll/i.test(x)) ?? '',
        email: h.find((x) => /mail/i.test(x)) ?? '',
        batchName: h.find((x) => /batch/i.test(x)) ?? '',
        departmentCode: h.find((x) => /dept|department/i.test(x)) ?? '',
        academicDay: h.find((x) => /day/i.test(x)) ?? h[0] ?? '',
        scheduledDate: h.find((x) => /date/i.test(x)) ?? '',
        subjectName: h.find((x) => /subject|course/i.test(x)) ?? h[1] ?? '',
        topicName: h.find((x) => /topic/i.test(x)) ?? h[2] ?? '',
        taskTitle: h.find((x) => /task|title|activity/i.test(x)) ?? '',
        durationMinutes: h.find((x) => /duration|min/i.test(x)) ?? '',
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Upload failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAnalyze = async () => {
    if (!staged) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.previewStudyPlanExcel(staged.importBatchId, {
        sheetName,
        columnMapping: {
          rollNumber: mapping.rollNumber || undefined,
          email: mapping.email || undefined,
          batchName: mapping.batchName || undefined,
          departmentCode: mapping.departmentCode || undefined,
          academicDay: mapping.academicDay,
          scheduledDate: mapping.scheduledDate || undefined,
          subjectName: mapping.subjectName,
          topicName: mapping.topicName,
          taskTitle: mapping.taskTitle || undefined,
          durationMinutes: mapping.durationMinutes || undefined,
        },
      });
      setPreview(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Analysis failed');
    } finally {
      setBusy(false);
    }
  };

  const handleAllocate = async () => {
    if (!staged) return;
    setBusy(true);
    setError(null);
    try {
      const res = await apiClient.commitStudyPlanExcel(staged.importBatchId);
      setCommitted(res.data);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Allocation failed');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="form-grid">
      <Card title="1. Upload Timetable & Study Schedule Excel">
        <p style={{ color: 'var(--text-muted)', marginTop: 0 }}>
          Upload an Excel sheet with columns for Student (`Roll No` / `Email` / `Batch` / `Department`), `Day`, `Subject`, and `Topic`. The analyzer automatically matches each row to individual students and builds their day-wise study plan.
        </p>
        <input type="file" accept=".xlsx,.xls,.csv" onChange={handleUpload} disabled={busy} />
        {error && <p className="error-text">{error}</p>}
      </Card>

      {staged && (
        <Card title={`2. Map Timetable Columns (${staged.fileName})`}>
          <div className="grid-kpi">
            <div className="form-field">
              <label>Sheet</label>
              <select value={sheetName} onChange={(e) => setSheetName(e.target.value)}>
                {staged.sheets.map((s) => (
                  <option key={s} value={s}>
                    {s}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Roll Number Col (optional)</label>
              <select
                value={mapping.rollNumber}
                onChange={(e) => setMapping({ ...mapping, rollNumber: e.target.value })}
              >
                <option value="">None</option>
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Batch Col (optional)</label>
              <select
                value={mapping.batchName}
                onChange={(e) => setMapping({ ...mapping, batchName: e.target.value })}
              >
                <option value="">None</option>
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Academic Day Col *</label>
              <select
                value={mapping.academicDay}
                onChange={(e) => setMapping({ ...mapping, academicDay: e.target.value })}
              >
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Subject Col *</label>
              <select
                value={mapping.subjectName}
                onChange={(e) => setMapping({ ...mapping, subjectName: e.target.value })}
              >
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Topic Col *</label>
              <select
                value={mapping.topicName}
                onChange={(e) => setMapping({ ...mapping, topicName: e.target.value })}
              >
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
            <div className="form-field">
              <label>Date Col (optional)</label>
              <select
                value={mapping.scheduledDate}
                onChange={(e) => setMapping({ ...mapping, scheduledDate: e.target.value })}
              >
                <option value="">None</option>
                {staged.headers.map((h) => (
                  <option key={h} value={h}>
                    {h}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <button type="button" className="btn-primary" onClick={handleAnalyze} disabled={busy}>
            Analyze &amp; Preview Study Plan Allocation
          </button>
        </Card>
      )}

      {preview && (
        <Card
          title="3. Analyzed Allocation Preview"
          actions={
            <button
              type="button"
              className="btn-primary"
              disabled={busy || preview.summary.totalTasksToAllocate === 0 || Boolean(committed)}
              onClick={handleAllocate}
            >
              Allocate {preview.summary.totalTasksToAllocate} Study Tasks
            </button>
          }
        >
          <div className="grid-kpi">
            <div>
              <div className="kpi-label">Students Matched</div>
              <div className="kpi-value">{preview.summary.uniqueStudentsMatched}</div>
            </div>
            <div>
              <div className="kpi-label">Tasks to Allocate</div>
              <div className="kpi-value">{preview.summary.totalTasksToAllocate}</div>
            </div>
            <div>
              <div className="kpi-label">Unmatched Rows</div>
              <div className="kpi-value">{preview.summary.unmatchedRows}</div>
            </div>
            <div>
              <div className="kpi-label">Invalid Rows</div>
              <div className="kpi-value">{preview.summary.invalidRows}</div>
            </div>
          </div>

          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Day</th>
                  <th>Target</th>
                  <th>Match Scope</th>
                  <th>Subject</th>
                  <th>Topic</th>
                  <th>Students</th>
                  <th>Notes</th>
                </tr>
              </thead>
              <tbody>
                {preview.rows.map((r) => (
                  <tr key={r.id}>
                    <td>Day {r.academicDayNumber}</td>
                    <td>{r.targetIdentifier}</td>
                    <td>
                      <StatusBadge value={r.matchScope} />
                    </td>
                    <td>{r.subjectName}</td>
                    <td>{r.topicName}</td>
                    <td>{r.matchedStudentCount}</td>
                    <td>{r.errors.join('; ') || 'Ready'}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </Card>
      )}

      {committed && (
        <Card title="Personalized Study Plans Allocated">
          <p style={{ margin: 0 }}>
            Allocated <strong>{committed.allocatedTasksCount}</strong> day-wise study tasks across{' '}
            <strong>{committed.matchedStudentsCount}</strong> students (notified{' '}
            {committed.notifiedStudentsCount} students).
          </p>
        </Card>
      )}
    </div>
  );
}
