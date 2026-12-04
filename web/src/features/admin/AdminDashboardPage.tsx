import { useQuery } from '@tanstack/react-query';
import { Bar, BarChart, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts';
import { Card, StateView } from '../../components/ui/CommonUi';
import { apiClient } from '../../services/api';

export function AdminDashboardPage() {
  const dashQuery = useQuery({
    queryKey: ['admin-dashboard'],
    queryFn: () => apiClient.getAdminDashboard(),
  });

  const batchesQuery = useQuery({
    queryKey: ['admin-batches-summary'],
    queryFn: () => apiClient.listBatches('admin', { page: 1, limit: 10 }),
  });

  const reportsQuery = useQuery({
    queryKey: ['admin-batch-reports'],
    queryFn: () => apiClient.getBatchReports('admin'),
  });

  const stats = (dashQuery.data?.data ?? {}) as Record<string, number>;
  const scoreData = (reportsQuery.data?.data ?? []).map((r) => ({
    batchName: r.batchName,
    averageScore: Number(r.averageScore ?? 0),
  }));

  return (
    <div className="form-grid">
      <StateView loading={dashQuery.isLoading} error={dashQuery.error}>
        <div className="grid-kpi">
          <div className="card">
            <div className="kpi-label">Total Students</div>
            <div className="kpi-value">{stats.totalStudents ?? 0}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Coordinators</div>
            <div className="kpi-value">{stats.totalCoordinators ?? 0}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Active Batches</div>
            <div className="kpi-value">{stats.totalBatches ?? 0}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Pending AI Questions</div>
            <div className="kpi-value">{stats.pendingQuestions ?? 0}</div>
          </div>
          <div className="card">
            <div className="kpi-label">Total Submissions</div>
            <div className="kpi-value">{stats.totalSubmissions ?? 0}</div>
          </div>
        </div>
      </StateView>

      <Card title="Students per Batch">
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <BarChart data={batchesQuery.data?.data ?? []}>
              <XAxis dataKey="name" />
              <YAxis allowDecimals={false} />
              <Tooltip />
              <Bar dataKey="studentCount" fill="#1d4ed8" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>

      <Card title="Batch Average Score">
        <div style={{ width: '100%', height: 260 }}>
          <ResponsiveContainer>
            <BarChart data={scoreData}>
              <XAxis dataKey="batchName" />
              <YAxis domain={[0, 100]} />
              <Tooltip />
              <Bar dataKey="averageScore" fill="#047857" radius={[6, 6, 0, 0]} />
            </BarChart>
          </ResponsiveContainer>
        </div>
      </Card>
    </div>
  );
}
