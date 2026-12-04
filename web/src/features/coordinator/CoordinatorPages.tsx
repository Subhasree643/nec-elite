import React, { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, StateView } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function CoordinatorDashboardPage() {
  const dashQuery = useQuery({
    queryKey: ['coordinator-dashboard'],
    queryFn: () => apiClient.getCoordinatorDashboard(),
  });

  const batchesQuery = useQuery({
    queryKey: ['batches', 'coordinator'],
    queryFn: () => apiClient.listBatches('coordinator', { page: 1, limit: 50 }),
  });

  const reportsQuery = useQuery({
    queryKey: ['coordinator-reports'],
    queryFn: () => apiClient.getBatchReports('coordinator'),
  });

  const stats = dashQuery.data?.data ?? {};

  return (
    <div className="form-grid">
      <div className="grid-kpi">
        <div className="card">
          <div className="kpi-label">Assigned Batches</div>
          <div className="kpi-value">{stats.assignedBatches ?? 0}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Students</div>
          <div className="kpi-value">{stats.totalStudents ?? 0}</div>
        </div>
        <div className="card">
          <div className="kpi-label">Total Submissions</div>
          <div className="kpi-value">{stats.totalSubmissions ?? 0}</div>
        </div>
      </div>

      <Card title="Students per Assigned Batch">
        <div style={{ width: '100%', height: 240 }}>
          <ResponsiveContainer>
            <BarChart data={reportsQuery.data?.data ?? []}>
              <XAxis dataKey="batchName" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="studentCount" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Assigned Batches Overview">
        <StateView
          loading={batchesQuery.isLoading}
          error={batchesQuery.error}
          empty={batchesQuery.data?.data.length === 0}
          emptyMessage="No batches assigned to your coordinator account yet."
        >
          <div className="grid-kpi">
            {batchesQuery.data?.data.map((b) => (
              <div key={b.id} className="card" style={{ marginBottom: 0 }}>
                <div className="kpi-label">{b.departmentCode}</div>
                <div style={{ fontWeight: 700, fontSize: 18, marginTop: 4 }}>{b.name}</div>
                <div style={{ color: 'var(--text-muted)', fontSize: 13, marginTop: 6 }}>
                  Students: {b.studentCount} • {b.academicYear}
                </div>
              </div>
            ))}
          </div>
        </StateView>
      </Card>
    </div>
  );
}

export function CoordinatorNotificationsPage() {
  const [batchId, setBatchId] = useState('');
  const [title, setTitle] = useState('');
  const [message, setMessage] = useState('');
  const [sentInfo, setSentInfo] = useState<string | null>(null);

  const batchesQuery = useQuery({
    queryKey: ['batches', 'coordinator'],
    queryFn: () => apiClient.listBatches('coordinator', { page: 1, limit: 50 }),
  });

  const sendMutation = useMutation({
    mutationFn: () =>
      apiClient.sendBatchNotification('coordinator', {
        batchId: Number(batchId),
        title,
        message,
      }),
    onSuccess: (res) => {
      setSentInfo(`Delivered to ${res.data.recipientCount} students in selected batch.`);
      setTitle('');
      setMessage('');
    },
  });

  return (
    <Card title="Send Targeted Batch Notification">
      <form
        className="form-grid"
        style={{ maxWidth: 540 }}
        onSubmit={(e) => {
          e.preventDefault();
          sendMutation.mutate();
        }}
      >
        <div className="form-field">
          <label>Assigned Batch</label>
          <select value={batchId} onChange={(e) => setBatchId(e.target.value)} required>
            <option value="">Select Batch...</option>
            {batchesQuery.data?.data.map((b) => (
              <option key={b.id} value={b.id}>
                {b.name} ({b.studentCount} students)
              </option>
            ))}
          </select>
        </div>
        <div className="form-field">
          <label>Title</label>
          <input value={title} onChange={(e) => setTitle(e.target.value)} required />
        </div>
        <div className="form-field">
          <label>Message</label>
          <textarea value={message} onChange={(e) => setMessage(e.target.value)} rows={4} required />
        </div>
        <button type="submit" className="btn-primary" disabled={sendMutation.isPending}>
          Send Notification
        </button>
        {sentInfo && <p style={{ color: 'var(--success)', margin: 0 }}>{sentInfo}</p>}
      </form>
    </Card>
  );
}
